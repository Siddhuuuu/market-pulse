"""
Public / guest-accessible Market Intelligence API (/markets/*).
Powers ChartRow-inspired views: Overview, Treemap Heatmap, Movers, Breadth,
Multi-Filter Screener, ETFs, Compare, MTF Leverage Book, and Guest Watchlist.
"""
from datetime import datetime, time as dt_time, timedelta, timezone
import json
import math
from statistics import median
from typing import Any, Optional
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import and_, case, desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
import structlog

from app.db.redis import get_redis
from app.db.session import get_db
from app.models.india import Instrument, MarketSnapshot, MTFDailySummary, MTFStockDaily
from app.models.market import PriceBar

logger = structlog.get_logger()
router = APIRouter(prefix="/markets", tags=["markets"])
IST = ZoneInfo("Asia/Kolkata")

HERO_SYMBOLS = ["NIFTY50", "SENSEX", "BANKNIFTY", "NIFTYMID50"]
SECTOR_INDEX_SYMBOLS = [
    "NIFTYIT", "BANKNIFTY", "NIFTYPHARMA", "NIFTYAUTO", "NIFTYFMCG",
    "NIFTYMETAL", "NIFTYENERGY", "NIFTYREALTY", "NIFTYMEDIA",
    "NIFTYPSUBANK", "NIFTYFIN",
]
MACRO_SYMBOLS = ["INDIAVIX", "USDINR", "GOLD", "SILVER", "CRUDE", "SP500", "NASDAQ100", "BTC", "ETH"]

TIMEFRAME_COL_MAP = {
    "1d": MarketSnapshot.change_1d_pct,
    "5d": MarketSnapshot.change_5d_pct,
    "1m": MarketSnapshot.change_1m_pct,
    "3m": MarketSnapshot.change_3m_pct,
    "ytd": MarketSnapshot.change_ytd_pct,
    "1y": MarketSnapshot.change_1y_pct,
    "5y": MarketSnapshot.change_5y_pct,
}

SCREENER_PRESETS = [
    {"id": "liquid_large_caps", "label": "Liquid Large Caps", "description": "Nifty 50 / Large Cap equities with active turnover"},
    {"id": "high_momentum", "label": "High Momentum", "description": "Positive 1M and 3M trend with strong 52W positioning"},
    {"id": "oversold_rsi", "label": "Oversold RSI (< 35)", "description": "RSI-14 below 35 potential mean-reversion candidates"},
    {"id": "overbought_rsi", "label": "Overbought RSI (> 70)", "description": "RSI-14 above 70 stretched momentum"},
    {"id": "volume_surge", "label": "Volume Surge (≥ 1.8x)", "description": "Relative volume >= 1.8x 30D average"},
    {"id": "near_52w_high", "label": "Near 52W High (≥ 90%)", "description": "Trading in top decile of 52-week range"},
    {"id": "near_52w_low", "label": "Near 52W Low (≤ 15%)", "description": "Trading near 52-week lows"},
    {"id": "high_dividend", "label": "High Dividend (≥ 2%)", "description": "Dividend yield at or above 2%"},
    {"id": "low_pe_value", "label": "Low P/E Value (≤ 18x)", "description": "Positive P/E ratio up to 18x"},
    {"id": "mtf_crowded", "label": "MTF Crowded (≥ 75)", "description": "High Margin Trade Funding crowding score"},
]


def _clean(val: Any, decimals: Optional[int] = None) -> Optional[float]:
    if val is None:
        return None
    try:
        f = float(val)
        if math.isnan(f) or math.isinf(f):
            return None
        return round(f, decimals) if decimals is not None else f
    except (ValueError, TypeError):
        return None


async def _cache_get(key: str) -> Optional[Any]:
    try:
        redis = await get_redis()
        raw = await redis.get(key)
        if raw:
            return json.loads(raw)
    except Exception:
        pass
    return None


async def _cache_set(key: str, data: Any, ttl: int) -> None:
    try:
        redis = await get_redis()
        await redis.set(key, json.dumps(data, default=str), ex=ttl)
    except Exception:
        pass


def _compute_market_status(data_as_of: Optional[datetime]) -> dict[str, Any]:
    now_ist = datetime.now(IST)
    wd = now_ist.weekday()
    t = now_ist.time()
    open_t = dt_time(9, 15)
    close_t = dt_time(15, 30)

    is_open = wd < 5 and open_t <= t <= close_t
    if is_open:
        session_label = "NSE Market Open"
        next_event_label = "Closes 3:30 PM IST"
    elif wd < 5 and t < open_t:
        session_label = "Pre-Open / Closed"
        next_event_label = "Opens today 9:15 AM IST"
    else:
        session_label = "NSE Market Closed"
        days_ahead = 1
        while (wd + days_ahead) % 7 >= 5:
            days_ahead += 1
        next_dt = now_ist + timedelta(days=days_ahead)
        day_label = "tomorrow" if days_ahead == 1 else next_dt.strftime("%a")
        next_event_label = f"Opens {day_label} 9:15 AM IST"

    return {
        "is_open": is_open,
        "session_label": session_label,
        "current_time_ist": now_ist.strftime("%d %b %Y · %I:%M %p IST"),
        "next_event_label": next_event_label,
        "data_as_of": data_as_of.astimezone(IST).strftime("%d %b %Y · %I:%M %p IST") if data_as_of else None,
        "data_as_of_iso": data_as_of.isoformat() if data_as_of else None,
    }


def _tf_val(snap: MarketSnapshot, timeframe: str) -> Optional[float]:
    attr = {
        "1d": "change_1d_pct",
        "5d": "change_5d_pct",
        "1m": "change_1m_pct",
        "3m": "change_3m_pct",
        "ytd": "change_ytd_pct",
        "1y": "change_1y_pct",
        "5y": "change_5y_pct",
    }.get(timeframe, "change_1d_pct")
    return _clean(getattr(snap, attr, None), 2)


def _format_mover(inst: Instrument, snap: MarketSnapshot, timeframe: str = "1d") -> dict[str, Any]:
    return {
        "symbol": inst.symbol,
        "name": inst.name,
        "sector": inst.sector,
        "price": _clean(snap.price, 2),
        "market_cap_cr": _clean(snap.market_cap_cr, 2),
        "change_pct": _tf_val(snap, timeframe),
        "change_1d_pct": _clean(snap.change_1d_pct, 2),
        "rel_volume": _clean(snap.rel_volume, 2),
        "turnover_cr": _clean(snap.turnover_cr, 2),
        "sparkline_30d": snap.sparkline_30d,
    }


@router.get("/overview")
async def get_markets_overview(db: AsyncSession = Depends(get_db)):
    cache_key = "cache:markets:overview"
    cached = await _cache_get(cache_key)
    if cached is not None:
        return cached

    rows = (
        await db.execute(
            select(Instrument, MarketSnapshot)
            .join(MarketSnapshot, MarketSnapshot.symbol == Instrument.symbol)
            .where(Instrument.active == True)
        )
    ).all()

    by_sym: dict[str, tuple[Instrument, MarketSnapshot]] = {inst.symbol: (inst, snap) for inst, snap in rows}
    latest_ts = max((snap.data_as_of for _, snap in rows if snap.data_as_of), default=None)

    hero_indices = []
    for sym in HERO_SYMBOLS:
        pair = by_sym.get(sym)
        if not pair:
            continue
        inst, snap = pair
        hero_indices.append({
            "symbol": inst.symbol,
            "name": inst.name,
            "price": _clean(snap.price, 2),
            "change_1d_pct": _clean(snap.change_1d_pct, 2),
            "open": _clean(snap.open, 2),
            "high": _clean(snap.high, 2),
            "low": _clean(snap.low, 2),
            "prev_close": _clean(snap.prev_close, 2),
            "sparkline_30d": snap.sparkline_30d,
            "data_as_of": snap.data_as_of.isoformat() if snap.data_as_of else None,
        })

    # Nifty 500 equity breadth summary
    n500 = [
        (inst, snap)
        for inst, snap in rows
        if inst.asset_type == "EQUITY" and inst.is_nifty500 and snap.price is not None and snap.change_1d_pct is not None
    ]
    changes = [float(snap.change_1d_pct) for _, snap in n500]
    adv = sum(1 for c in changes if c > 0)
    dec = sum(1 for c in changes if c < 0)
    unch = sum(1 for c in changes if c == 0)
    near_hi = sum(1 for _, snap in n500 if snap.range_52w_pos is not None and snap.range_52w_pos >= 95)
    near_lo = sum(1 for _, snap in n500 if snap.range_52w_pos is not None and snap.range_52w_pos <= 5)

    mcap_weighted_num = sum(
        float(snap.change_1d_pct) * float(snap.market_cap_cr)
        for _, snap in n500
        if snap.market_cap_cr and snap.market_cap_cr > 0
    )
    mcap_weighted_den = sum(
        float(snap.market_cap_cr)
        for _, snap in n500
        if snap.market_cap_cr and snap.market_cap_cr > 0
    )

    sorted_by_1d = sorted(n500, key=lambda pair: float(pair[1].change_1d_pct or 0.0), reverse=True)
    best_stock = (
        {"symbol": sorted_by_1d[0][0].symbol, "name": sorted_by_1d[0][0].name, "change_1d_pct": _clean(sorted_by_1d[0][1].change_1d_pct, 2)}
        if sorted_by_1d else None
    )
    worst_stock = (
        {"symbol": sorted_by_1d[-1][0].symbol, "name": sorted_by_1d[-1][0].name, "change_1d_pct": _clean(sorted_by_1d[-1][1].change_1d_pct, 2)}
        if sorted_by_1d else None
    )

    dist_bins = [
        ("<-5%", lambda c: c < -5.0),
        ("-5% to -2.5%", lambda c: -5.0 <= c < -2.5),
        ("-2.5% to -1%", lambda c: -2.5 <= c < -1.0),
        ("-1% to 0%", lambda c: -1.0 <= c < 0.0),
        ("0% to 1%", lambda c: 0.0 <= c <= 1.0),
        ("1% to 2.5%", lambda c: 1.0 < c <= 2.5),
        ("2.5% to 5%", lambda c: 2.5 < c <= 5.0),
        (">5%", lambda c: c > 5.0),
    ]
    return_distribution = [
        {"bucket": label, "count": sum(1 for c in changes if pred(c))}
        for label, pred in dist_bins
    ]

    breadth_summary = {
        "total": len(n500),
        "advancers": adv,
        "decliners": dec,
        "unchanged": unch,
        "near_52w_high": near_hi,
        "near_52w_low": near_lo,
        "avg_change_1d": round(sum(changes) / len(changes), 2) if changes else None,
        "median_change_1d": round(median(changes), 2) if changes else None,
        "cap_weighted_1d": round(mcap_weighted_num / mcap_weighted_den, 2) if mcap_weighted_den > 0 else None,
        "dispersion_std": round(float(np.std(changes)), 2) if len(changes) > 1 else None,
        "best_stock": best_stock,
        "worst_stock": worst_stock,
        "return_distribution": return_distribution,
    }

    sector_indices = []
    for sym in SECTOR_INDEX_SYMBOLS:
        pair = by_sym.get(sym)
        if not pair:
            continue
        inst, snap = pair
        sector_indices.append({
            "symbol": inst.symbol,
            "name": inst.name,
            "price": _clean(snap.price, 2),
            "change_1d_pct": _clean(snap.change_1d_pct, 2),
            "change_5d_pct": _clean(snap.change_5d_pct, 2),
            "change_1m_pct": _clean(snap.change_1m_pct, 2),
            "change_ytd_pct": _clean(snap.change_ytd_pct, 2),
            "change_1y_pct": _clean(snap.change_1y_pct, 2),
            "sparkline_30d": snap.sparkline_30d,
        })

    liquid_eq = [
        (inst, snap)
        for inst, snap in n500
        if snap.turnover_cr is None or snap.turnover_cr >= 5.0
    ]
    vol_leaders = sorted(
        [(inst, snap) for inst, snap in n500 if snap.turnover_cr is not None and snap.turnover_cr >= 5.0 and snap.rel_volume is not None],
        key=lambda p: float(p[1].rel_volume or 0.0),
        reverse=True,
    )[:12]
    gainers = sorted(liquid_eq, key=lambda p: float(p[1].change_1d_pct or 0.0), reverse=True)[:12]
    losers = sorted(liquid_eq, key=lambda p: float(p[1].change_1d_pct or 0.0))[:12]

    macro_strip = []
    for sym in MACRO_SYMBOLS:
        pair = by_sym.get(sym)
        if not pair:
            continue
        inst, snap = pair
        macro_strip.append({
            "symbol": inst.symbol,
            "name": inst.name,
            "asset_type": inst.asset_type,
            "price": _clean(snap.price, 2),
            "change_1d_pct": _clean(snap.change_1d_pct, 2),
            "change_5d_pct": _clean(snap.change_5d_pct, 2),
            "change_1m_pct": _clean(snap.change_1m_pct, 2),
            "change_ytd_pct": _clean(snap.change_ytd_pct, 2),
            "change_1y_pct": _clean(snap.change_1y_pct, 2),
            "sparkline_30d": snap.sparkline_30d,
        })

    top_10_equities = sorted(
        [(inst, snap) for inst, snap in rows if inst.asset_type == "EQUITY" and snap.market_cap_cr is not None],
        key=lambda p: float(p[1].market_cap_cr or 0.0),
        reverse=True,
    )[:10]
    top_10_vs_nifty = [
        {
            "symbol": inst.symbol,
            "name": inst.name,
            "sector": inst.sector,
            "price": _clean(snap.price, 2),
            "change_1d_pct": _clean(snap.change_1d_pct, 2),
            "change_ytd_pct": _clean(snap.change_ytd_pct, 2),
            "change_1y_pct": _clean(snap.change_1y_pct, 2),
            "market_cap_cr": _clean(snap.market_cap_cr, 2),
            "is_benchmark": False,
        }
        for inst, snap in top_10_equities
    ]
    if "NIFTY50" in by_sym:
        n_inst, n_snap = by_sym["NIFTY50"]
        top_10_vs_nifty.append({
            "symbol": n_inst.symbol,
            "name": n_inst.name,
            "sector": "Benchmark",
            "price": _clean(n_snap.price, 2),
            "change_1d_pct": _clean(n_snap.change_1d_pct, 2),
            "change_ytd_pct": _clean(n_snap.change_ytd_pct, 2),
            "change_1y_pct": _clean(n_snap.change_1y_pct, 2),
            "market_cap_cr": None,
            "is_benchmark": True,
        })

    # MTF Highlight
    mtf_summaries = (
        await db.execute(select(MTFDailySummary).order_by(desc(MTFDailySummary.trade_date)).limit(2))
    ).scalars().all()
    mtf_highlight = None
    if mtf_summaries:
        latest_m = mtf_summaries[0]
        prev_m = mtf_summaries[1] if len(mtf_summaries) > 1 else None
        book_chg_cr = round(latest_m.total_book_cr - prev_m.total_book_cr, 2) if prev_m else None
        book_chg_pct = (
            round(book_chg_cr / prev_m.total_book_cr * 100.0, 2)
            if prev_m and prev_m.total_book_cr > 0 and book_chg_cr is not None
            else None
        )
        unusual_rows = (
            await db.execute(
                select(MTFStockDaily)
                .where(
                    MTFStockDaily.trade_date == latest_m.trade_date,
                    MTFStockDaily.zscore_20d.is_not(None),
                )
                .order_by(desc(func.abs(MTFStockDaily.zscore_20d)))
                .limit(5)
            )
        ).scalars().all()
        mtf_highlight = {
            "trade_date": latest_m.trade_date.isoformat(),
            "total_book_cr": _clean(latest_m.total_book_cr, 2),
            "fresh_buy_cr": _clean(latest_m.fresh_buy_cr, 2),
            "liquidated_cr": _clean(latest_m.liquidated_cr, 2),
            "net_flow_cr": _clean(latest_m.net_flow_cr, 2),
            "securities_count": latest_m.securities_count,
            "book_change_cr": book_chg_cr,
            "book_change_pct": book_chg_pct,
            "unusual_movers": [
                {
                    "symbol": u.symbol,
                    "mtf_book_cr": _clean(u.mtf_book_cr, 2),
                    "change_1d_cr": _clean(u.change_1d_cr, 2),
                    "change_1d_pct": _clean(u.change_1d_pct, 2),
                    "zscore_20d": _clean(u.zscore_20d, 2),
                    "crowding_score": _clean(u.crowding_score, 1),
                    "direction": "building" if (u.zscore_20d or 0) >= 0 else "unwinding",
                }
                for u in unusual_rows
            ],
        }

    payload = {
        "market_status": _compute_market_status(latest_ts),
        "hero_indices": hero_indices,
        "breadth_summary": breadth_summary,
        "sector_indices": sector_indices,
        "movers": {
            "gainers": [_format_mover(i, s) for i, s in gainers],
            "losers": [_format_mover(i, s) for i, s in losers],
            "volume_leaders": [_format_mover(i, s) for i, s in vol_leaders],
        },
        "macro_strip": macro_strip,
        "top_10_vs_nifty": top_10_vs_nifty,
        "mtf_highlight": mtf_highlight,
    }
    await _cache_set(cache_key, payload, ttl=60)
    return payload


@router.get("/heatmap")
async def get_markets_heatmap(
    universe: str = Query("nifty500", pattern="^(nifty500|nifty50|etfs)$"),
    timeframe: str = Query("1d", pattern="^(1d|5d|1m|3m|ytd|1y)$"),
    size_by: str = Query("market_cap", pattern="^(market_cap|turnover)$"),
    db: AsyncSession = Depends(get_db),
):
    cache_key = f"cache:markets:heatmap:{universe}:{timeframe}:{size_by}"
    cached = await _cache_get(cache_key)
    if cached is not None:
        return cached

    stmt = (
        select(Instrument, MarketSnapshot)
        .join(MarketSnapshot, MarketSnapshot.symbol == Instrument.symbol)
        .where(Instrument.active == True)
    )
    if universe == "nifty50":
        stmt = stmt.where(Instrument.asset_type == "EQUITY", Instrument.is_nifty50 == True)
    elif universe == "etfs":
        stmt = stmt.where(Instrument.asset_type == "ETF")
    else:
        stmt = stmt.where(Instrument.asset_type == "EQUITY", Instrument.is_nifty500 == True)

    rows = (await db.execute(stmt)).all()
    latest_ts = max((snap.data_as_of for _, snap in rows if snap.data_as_of), default=None)

    sectors_map: dict[str, list[dict[str, Any]]] = {}
    for inst, snap in rows:
        chg = _tf_val(snap, timeframe)
        if snap.price is None:
            continue
        if size_by == "turnover":
            sz = _clean(snap.turnover_cr, 2) or 1.0
        else:
            sz = _clean(snap.market_cap_cr, 2) or _clean(inst.aum_cr, 2) or _clean(snap.turnover_cr, 2) or 1.0
        sector_name = inst.sector or inst.etf_category or "Other"
        sectors_map.setdefault(sector_name, []).append({
            "symbol": inst.symbol,
            "name": inst.name,
            "size_value": round(float(sz), 2),
            "change_pct": chg,
            "price": _clean(snap.price, 2),
            "market_cap_cr": _clean(snap.market_cap_cr, 2),
            "turnover_cr": _clean(snap.turnover_cr, 2),
            "pe_ratio": _clean(snap.pe_ratio, 2),
            "range_52w_pos": _clean(snap.range_52w_pos, 1),
        })

    sectors_list = []
    for sec, items in sectors_map.items():
        items.sort(key=lambda x: x["size_value"], reverse=True)
        total_size = round(sum(x["size_value"] for x in items), 2)
        valid_changes = [(x["change_pct"], x["size_value"]) for x in items if x["change_pct"] is not None]
        if valid_changes:
            w_sum = sum(w for _, w in valid_changes)
            avg_chg = round(sum(c * w for c, w in valid_changes) / w_sum, 2) if w_sum > 0 else round(sum(c for c, _ in valid_changes) / len(valid_changes), 2)
        else:
            avg_chg = None
        sectors_list.append({
            "sector": sec,
            "total_size": total_size,
            "avg_change_pct": avg_chg,
            "items": items,
        })

    sectors_list.sort(key=lambda s: s["total_size"], reverse=True)
    payload = {
        "universe": universe,
        "timeframe": timeframe,
        "size_by": size_by,
        "total_count": sum(len(s["items"]) for s in sectors_list),
        "data_as_of": latest_ts.isoformat() if latest_ts else None,
        "sectors": sectors_list,
    }
    await _cache_set(cache_key, payload, ttl=60)
    return payload


@router.get("/movers")
async def get_markets_movers(
    timeframe: str = Query("1d", pattern="^(1d|5d|1m|ytd|1y)$"),
    limit: int = Query(25, ge=1, le=100),
    min_turnover_cr: float = Query(5.0, ge=0.0),
    db: AsyncSession = Depends(get_db),
):
    cache_key = f"cache:markets:movers:{timeframe}:{limit}:{min_turnover_cr}"
    cached = await _cache_get(cache_key)
    if cached is not None:
        return cached

    rows = (
        await db.execute(
            select(Instrument, MarketSnapshot)
            .join(MarketSnapshot, MarketSnapshot.symbol == Instrument.symbol)
            .where(
                Instrument.active == True,
                Instrument.asset_type == "EQUITY",
                Instrument.is_nifty500 == True,
                MarketSnapshot.price.is_not(None),
                or_(MarketSnapshot.turnover_cr.is_(None), MarketSnapshot.turnover_cr >= min_turnover_cr),
            )
        )
    ).all()

    latest_ts = max((snap.data_as_of for _, snap in rows if snap.data_as_of), default=None)
    with_chg = [(i, s, _tf_val(s, timeframe)) for i, s in rows]
    with_chg = [(i, s, c) for i, s, c in with_chg if c is not None]

    gainers = sorted(with_chg, key=lambda x: x[2], reverse=True)[:limit]
    losers = sorted(with_chg, key=lambda x: x[2])[:limit]
    vol_leaders = sorted(
        [(i, s) for i, s in rows if s.rel_volume is not None and (s.turnover_cr or 0) >= min_turnover_cr],
        key=lambda p: float(p[1].rel_volume or 0.0),
        reverse=True,
    )[:limit]

    payload = {
        "timeframe": timeframe,
        "data_as_of": latest_ts.isoformat() if latest_ts else None,
        "gainers": [_format_mover(i, s, timeframe) for i, s, _ in gainers],
        "losers": [_format_mover(i, s, timeframe) for i, s, _ in losers],
        "volume_leaders": [_format_mover(i, s, timeframe) for i, s in vol_leaders],
    }
    await _cache_set(cache_key, payload, ttl=60)
    return payload


@router.get("/breadth")
async def get_markets_breadth(db: AsyncSession = Depends(get_db)):
    cache_key = "cache:markets:breadth"
    cached = await _cache_get(cache_key)
    if cached is not None:
        return cached

    rows = (
        await db.execute(
            select(Instrument, MarketSnapshot)
            .join(MarketSnapshot, MarketSnapshot.symbol == Instrument.symbol)
            .where(
                Instrument.active == True,
                Instrument.asset_type == "EQUITY",
                Instrument.is_nifty500 == True,
                MarketSnapshot.price.is_not(None),
            )
        )
    ).all()

    latest_ts = max((snap.data_as_of for _, snap in rows if snap.data_as_of), default=None)
    windows = ["1d", "5d", "1m", "3m", "ytd", "1y"]

    trailing_windows = []
    for w in windows:
        vals = [v for _, s in rows if (v := _tf_val(s, w)) is not None]
        adv = sum(1 for v in vals if v > 0)
        dec = sum(1 for v in vals if v < 0)
        trailing_windows.append({
            "window": w,
            "total": len(vals),
            "advancers": adv,
            "decliners": dec,
            "pct_positive": round(adv / len(vals) * 100.0, 1) if vals else 0.0,
            "median_return": round(median(vals), 2) if vals else None,
        })

    # 52W Range Decile Histogram
    with_pos = [(i, s) for i, s in rows if s.range_52w_pos is not None]
    total_pos = len(with_pos)
    total_mcap = sum(float(s.market_cap_cr or 0.0) for _, s in with_pos)
    range_buckets = []
    for b_idx in range(10):
        lo = b_idx * 10
        hi = (b_idx + 1) * 10
        if b_idx == 9:
            in_bin = [(i, s) for i, s in with_pos if lo <= float(s.range_52w_pos) <= hi]
        else:
            in_bin = [(i, s) for i, s in with_pos if lo <= float(s.range_52w_pos) < hi]
        bin_mcap = round(sum(float(s.market_cap_cr or 0.0) for _, s in in_bin), 2)
        range_buckets.append({
            "bucket": f"{lo}-{hi}%",
            "low": lo,
            "high": hi,
            "stock_count": len(in_bin),
            "pct_of_stocks": round(len(in_bin) / total_pos * 100.0, 1) if total_pos > 0 else 0.0,
            "mcap_cr": bin_mcap,
            "pct_of_mcap": round(bin_mcap / total_mcap * 100.0, 1) if total_mcap > 0 else 0.0,
        })

    pos_values = [float(s.range_52w_pos) for _, s in with_pos]
    near_high_list = sorted(
        [(i, s) for i, s in with_pos if float(s.range_52w_pos) >= 95],
        key=lambda p: float(p[1].market_cap_cr or 0.0),
        reverse=True,
    )[:3]
    near_low_list = sorted(
        [(i, s) for i, s in with_pos if float(s.range_52w_pos) <= 5],
        key=lambda p: float(p[1].market_cap_cr or 0.0),
        reverse=True,
    )[:3]

    # Sector Breadth Matrix
    by_sector: dict[str, list[tuple[Instrument, MarketSnapshot]]] = {}
    for inst, snap in rows:
        by_sector.setdefault(inst.sector or "Other", []).append((inst, snap))

    sector_breadth_matrix = []
    for sec, sec_rows in by_sector.items():
        entry: dict[str, Any] = {"sector": sec, "stock_count": len(sec_rows)}
        for w in windows:
            vals = [v for _, s in sec_rows if (v := _tf_val(s, w)) is not None]
            entry[f"pct_pos_{w}"] = round(sum(1 for v in vals if v > 0) / len(vals) * 100.0, 1) if vals else None
        sector_breadth_matrix.append(entry)
    sector_breadth_matrix.sort(key=lambda x: x["stock_count"], reverse=True)

    payload = {
        "data_as_of": latest_ts.isoformat() if latest_ts else None,
        "trailing_windows": trailing_windows,
        "range_52w_histogram": {
            "median_pos": round(median(pos_values), 1) if pos_values else None,
            "buckets": range_buckets,
            "top_near_high": [
                {"symbol": i.symbol, "name": i.name, "price": _clean(s.price, 2), "range_52w_pos": _clean(s.range_52w_pos, 1), "market_cap_cr": _clean(s.market_cap_cr, 2)}
                for i, s in near_high_list
            ],
            "top_near_low": [
                {"symbol": i.symbol, "name": i.name, "price": _clean(s.price, 2), "range_52w_pos": _clean(s.range_52w_pos, 1), "market_cap_cr": _clean(s.market_cap_cr, 2)}
                for i, s in near_low_list
            ],
        },
        "sector_breadth_matrix": sector_breadth_matrix,
    }
    await _cache_set(cache_key, payload, ttl=300)
    return payload


@router.get("/screener")
async def get_markets_screener(
    universe: str = Query("nifty500", pattern="^(all|nifty50|nifty500|etfs)$"),
    sector: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    preset: Optional[str] = Query(default=None),
    min_mcap: Optional[float] = None,
    max_mcap: Optional[float] = None,
    min_pe: Optional[float] = None,
    max_pe: Optional[float] = None,
    min_div_yield: Optional[float] = None,
    min_1d: Optional[float] = None,
    max_1d: Optional[float] = None,
    min_1m: Optional[float] = None,
    max_1m: Optional[float] = None,
    min_ytd: Optional[float] = None,
    max_ytd: Optional[float] = None,
    min_1y: Optional[float] = None,
    max_1y: Optional[float] = None,
    min_rsi: Optional[float] = None,
    max_rsi: Optional[float] = None,
    min_rel_vol: Optional[float] = None,
    min_52w_pos: Optional[float] = None,
    max_52w_pos: Optional[float] = None,
    sort_by: str = Query("market_cap_cr"),
    sort_dir: str = Query("desc", pattern="^(asc|desc)$"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
):
    latest_mtf_date = (
        await db.execute(select(func.max(MTFStockDaily.trade_date)))
    ).scalar_one_or_none()

    mtf_sub = (
        select(
            MTFStockDaily.symbol,
            MTFStockDaily.mtf_book_cr,
            MTFStockDaily.crowding_score,
            MTFStockDaily.zscore_20d,
        )
        .where(MTFStockDaily.trade_date == latest_mtf_date)
        .subquery()
    )

    base_stmt = (
        select(
            Instrument,
            MarketSnapshot,
            mtf_sub.c.mtf_book_cr,
            mtf_sub.c.crowding_score,
            mtf_sub.c.zscore_20d,
        )
        .join(MarketSnapshot, MarketSnapshot.symbol == Instrument.symbol)
        .outerjoin(mtf_sub, mtf_sub.c.symbol == Instrument.symbol)
        .where(Instrument.active == True, MarketSnapshot.price.is_not(None))
    )

    if universe == "nifty50":
        base_stmt = base_stmt.where(Instrument.asset_type == "EQUITY", Instrument.is_nifty50 == True)
    elif universe == "nifty500":
        base_stmt = base_stmt.where(Instrument.asset_type == "EQUITY", Instrument.is_nifty500 == True)
    elif universe == "etfs":
        base_stmt = base_stmt.where(Instrument.asset_type == "ETF")

    # Compute universe_total and available_sectors for current universe
    univ_rows = (
        await db.execute(
            select(Instrument.sector)
            .join(MarketSnapshot, MarketSnapshot.symbol == Instrument.symbol)
            .where(
                Instrument.active == True,
                MarketSnapshot.price.is_not(None),
                *(
                    [Instrument.asset_type == "EQUITY", Instrument.is_nifty50 == True] if universe == "nifty50"
                    else [Instrument.asset_type == "EQUITY", Instrument.is_nifty500 == True] if universe == "nifty500"
                    else [Instrument.asset_type == "ETF"] if universe == "etfs"
                    else []
                ),
            )
        )
    ).all()
    universe_total = len(univ_rows)
    available_sectors = sorted({r[0] for r in univ_rows if r[0]})

    # Apply preset defaults (only where user didn't pass explicit filter overrides)
    if preset == "liquid_large_caps":
        min_mcap = min_mcap if min_mcap is not None else 20000.0
    elif preset == "high_momentum":
        min_1m = min_1m if min_1m is not None else 3.0
        min_52w_pos = min_52w_pos if min_52w_pos is not None else 70.0
    elif preset == "oversold_rsi":
        max_rsi = max_rsi if max_rsi is not None else 35.0
    elif preset == "overbought_rsi":
        min_rsi = min_rsi if min_rsi is not None else 70.0
    elif preset == "volume_surge":
        min_rel_vol = min_rel_vol if min_rel_vol is not None else 1.8
    elif preset == "near_52w_high":
        min_52w_pos = min_52w_pos if min_52w_pos is not None else 90.0
    elif preset == "near_52w_low":
        max_52w_pos = max_52w_pos if max_52w_pos is not None else 15.0
    elif preset == "high_dividend":
        min_div_yield = min_div_yield if min_div_yield is not None else 2.0
    elif preset == "low_pe_value":
        min_pe = min_pe if min_pe is not None else 1.0
        max_pe = max_pe if max_pe is not None else 18.0
    elif preset == "mtf_crowded":
        base_stmt = base_stmt.where(mtf_sub.c.crowding_score >= 75.0)
        if sort_by == "market_cap_cr":
            sort_by = "crowding_score"

    filters = []
    if sector:
        filters.append(Instrument.sector == sector)
    if q:
        pat = f"%{q.strip()}%"
        filters.append(or_(Instrument.symbol.ilike(pat), Instrument.name.ilike(pat)))
    if min_mcap is not None:
        filters.append(MarketSnapshot.market_cap_cr >= min_mcap)
    if max_mcap is not None:
        filters.append(MarketSnapshot.market_cap_cr <= max_mcap)
    if min_pe is not None:
        filters.append(MarketSnapshot.pe_ratio >= min_pe)
    if max_pe is not None:
        filters.append(MarketSnapshot.pe_ratio <= max_pe)
    if min_div_yield is not None:
        filters.append(MarketSnapshot.div_yield >= min_div_yield)
    if min_1d is not None:
        filters.append(MarketSnapshot.change_1d_pct >= min_1d)
    if max_1d is not None:
        filters.append(MarketSnapshot.change_1d_pct <= max_1d)
    if min_1m is not None:
        filters.append(MarketSnapshot.change_1m_pct >= min_1m)
    if max_1m is not None:
        filters.append(MarketSnapshot.change_1m_pct <= max_1m)
    if min_ytd is not None:
        filters.append(MarketSnapshot.change_ytd_pct >= min_ytd)
    if max_ytd is not None:
        filters.append(MarketSnapshot.change_ytd_pct <= max_ytd)
    if min_1y is not None:
        filters.append(MarketSnapshot.change_1y_pct >= min_1y)
    if max_1y is not None:
        filters.append(MarketSnapshot.change_1y_pct <= max_1y)
    if min_rsi is not None:
        filters.append(MarketSnapshot.rsi_14 >= min_rsi)
    if max_rsi is not None:
        filters.append(MarketSnapshot.rsi_14 <= max_rsi)
    if min_rel_vol is not None:
        filters.append(MarketSnapshot.rel_volume >= min_rel_vol)
    if min_52w_pos is not None:
        filters.append(MarketSnapshot.range_52w_pos >= min_52w_pos)
    if max_52w_pos is not None:
        filters.append(MarketSnapshot.range_52w_pos <= max_52w_pos)

    if filters:
        base_stmt = base_stmt.where(and_(*filters))

    sort_allowlist = {
        "symbol": Instrument.symbol,
        "price": MarketSnapshot.price,
        "market_cap_cr": MarketSnapshot.market_cap_cr,
        "pe_ratio": MarketSnapshot.pe_ratio,
        "pb_ratio": MarketSnapshot.pb_ratio,
        "div_yield": MarketSnapshot.div_yield,
        "change_1d_pct": MarketSnapshot.change_1d_pct,
        "change_5d_pct": MarketSnapshot.change_5d_pct,
        "change_1m_pct": MarketSnapshot.change_1m_pct,
        "change_3m_pct": MarketSnapshot.change_3m_pct,
        "change_ytd_pct": MarketSnapshot.change_ytd_pct,
        "change_1y_pct": MarketSnapshot.change_1y_pct,
        "rel_volume": MarketSnapshot.rel_volume,
        "turnover_cr": MarketSnapshot.turnover_cr,
        "rsi_14": MarketSnapshot.rsi_14,
        "range_52w_pos": MarketSnapshot.range_52w_pos,
        "mtf_book_cr": mtf_sub.c.mtf_book_cr,
        "crowding_score": mtf_sub.c.crowding_score,
    }
    sort_col = sort_allowlist.get(sort_by, MarketSnapshot.market_cap_cr)
    order_clause = sort_col.asc().nulls_last() if sort_dir == "asc" else sort_col.desc().nulls_last()

    total = (await db.execute(select(func.count()).select_from(base_stmt.subquery()))).scalar_one()

    paged_stmt = base_stmt.order_by(order_clause, Instrument.symbol.asc()).offset((page - 1) * page_size).limit(page_size)
    rows = (await db.execute(paged_stmt)).all()

    items = [
        {
            "symbol": inst.symbol,
            "name": inst.name,
            "exchange": inst.exchange,
            "asset_type": inst.asset_type,
            "sector": inst.sector,
            "is_nifty50": inst.is_nifty50,
            "price": _clean(snap.price, 2),
            "market_cap_cr": _clean(snap.market_cap_cr, 2),
            "pe_ratio": _clean(snap.pe_ratio, 2),
            "pb_ratio": _clean(snap.pb_ratio, 2),
            "div_yield": _clean(snap.div_yield, 2),
            "change_1d_pct": _clean(snap.change_1d_pct, 2),
            "change_5d_pct": _clean(snap.change_5d_pct, 2),
            "change_1m_pct": _clean(snap.change_1m_pct, 2),
            "change_3m_pct": _clean(snap.change_3m_pct, 2),
            "change_ytd_pct": _clean(snap.change_ytd_pct, 2),
            "change_1y_pct": _clean(snap.change_1y_pct, 2),
            "rel_volume": _clean(snap.rel_volume, 2),
            "turnover_cr": _clean(snap.turnover_cr, 2),
            "rsi_14": _clean(snap.rsi_14, 2),
            "range_52w_pos": _clean(snap.range_52w_pos, 1),
            "week_52_high": _clean(snap.week_52_high, 2),
            "week_52_low": _clean(snap.week_52_low, 2),
            "sparkline_30d": snap.sparkline_30d,
            "mtf_book_cr": _clean(mtf_book_cr, 2),
            "crowding_score": _clean(crowding_score, 1),
            "zscore_20d": _clean(zscore_20d, 2),
        }
        for inst, snap, mtf_book_cr, crowding_score, zscore_20d in rows
    ]

    return {
        "total": total,
        "universe_total": universe_total,
        "page": page,
        "page_size": page_size,
        "available_sectors": available_sectors,
        "presets": SCREENER_PRESETS,
        "items": items,
    }


@router.get("/etfs")
async def get_markets_etfs(
    category: Optional[str] = Query(default=None),
    sort_by: str = Query("aum_cr", pattern="^(aum_cr|change_1d_pct|change_ytd_pct|change_1y_pct|expense_ratio|rel_volume)$"),
    sort_dir: str = Query("desc", pattern="^(asc|desc)$"),
    db: AsyncSession = Depends(get_db),
):
    cache_key = f"cache:markets:etfs:{category or 'all'}:{sort_by}:{sort_dir}"
    cached = await _cache_get(cache_key)
    if cached is not None:
        return cached

    rows = (
        await db.execute(
            select(Instrument, MarketSnapshot)
            .join(MarketSnapshot, MarketSnapshot.symbol == Instrument.symbol)
            .where(Instrument.active == True, Instrument.asset_type == "ETF")
        )
    ).all()

    cat_groups: dict[str, list[tuple[Instrument, MarketSnapshot]]] = {}
    for inst, snap in rows:
        cat_groups.setdefault(inst.etf_category or "Other", []).append((inst, snap))

    categories = []
    for cat, cat_rows in cat_groups.items():
        ytd_vals = [float(s.change_ytd_pct) for _, s in cat_rows if s.change_ytd_pct is not None]
        categories.append({
            "category": cat,
            "count": len(cat_rows),
            "median_ytd_pct": round(median(ytd_vals), 2) if ytd_vals else None,
        })
    categories.sort(key=lambda c: c["count"], reverse=True)

    unusual_volume = sorted(
        [(i, s) for i, s in rows if s.rel_volume is not None],
        key=lambda p: float(p[1].rel_volume or 0.0),
        reverse=True,
    )[:6]

    filtered = [(i, s) for i, s in rows if not category or i.etf_category == category]
    items = [
        {
            "symbol": inst.symbol,
            "name": inst.name,
            "etf_category": inst.etf_category,
            "expense_ratio": _clean(inst.expense_ratio, 2),
            "aum_cr": _clean(inst.aum_cr, 2),
            "price": _clean(snap.price, 2),
            "change_1d_pct": _clean(snap.change_1d_pct, 2),
            "change_1m_pct": _clean(snap.change_1m_pct, 2),
            "change_3m_pct": _clean(snap.change_3m_pct, 2),
            "change_ytd_pct": _clean(snap.change_ytd_pct, 2),
            "change_1y_pct": _clean(snap.change_1y_pct, 2),
            "change_5y_pct": _clean(snap.change_5y_pct, 2),
            "rel_volume": _clean(snap.rel_volume, 2),
            "turnover_cr": _clean(snap.turnover_cr, 2),
            "sparkline_30d": snap.sparkline_30d,
        }
        for inst, snap in filtered
    ]

    reverse = sort_dir == "desc"
    items.sort(
        key=lambda x: (x[sort_by] is not None, float(x[sort_by]) if x[sort_by] is not None else 0.0),
        reverse=reverse,
    )

    payload = {
        "total": len(items),
        "categories": categories,
        "unusual_volume": [
            {
                "symbol": i.symbol,
                "name": i.name,
                "etf_category": i.etf_category,
                "price": _clean(s.price, 2),
                "change_1d_pct": _clean(s.change_1d_pct, 2),
                "rel_volume": _clean(s.rel_volume, 2),
                "turnover_cr": _clean(s.turnover_cr, 2),
            }
            for i, s in unusual_volume
        ],
        "items": items,
    }
    await _cache_set(cache_key, payload, ttl=300)
    return payload


@router.get("/compare")
async def get_markets_compare(
    symbols: str = Query(..., description="2-4 comma-separated symbols e.g. RELIANCE,TCS,NIFTY50"),
    range: str = Query("1Y", pattern="^(1M|3M|6M|YTD|1Y|2Y|ALL)$"),
    db: AsyncSession = Depends(get_db),
):
    raw_syms = [s.strip().upper() for s in symbols.split(",") if s.strip()]
    sym_list = list(dict.fromkeys(raw_syms))
    if not (2 <= len(sym_list) <= 4):
        raise HTTPException(status_code=400, detail="Provide between 2 and 4 unique symbols")

    cache_key = f"cache:markets:compare:{','.join(sym_list)}:{range}"
    cached = await _cache_get(cache_key)
    if cached is not None:
        return cached

    now_utc = datetime.now(timezone.utc)
    if range == "YTD":
        ist_now = now_utc.astimezone(IST)
        since = datetime(ist_now.year, 1, 1, tzinfo=IST).astimezone(timezone.utc)
    elif range == "ALL":
        since = None
    else:
        days_map = {"1M": 30, "3M": 90, "6M": 180, "1Y": 365, "2Y": 730}
        since = now_utc - timedelta(days=days_map[range])

    stmt = select(PriceBar).where(PriceBar.symbol.in_(sym_list)).order_by(PriceBar.ts.asc())
    if since is not None:
        stmt = stmt.where(PriceBar.ts >= since)
    bars = (await db.execute(stmt)).scalars().all()

    meta_rows = (
        await db.execute(
            select(Instrument, MarketSnapshot)
            .outerjoin(MarketSnapshot, MarketSnapshot.symbol == Instrument.symbol)
            .where(Instrument.symbol.in_(sym_list))
        )
    ).all()
    meta_map = {i.symbol: (i, s) for i, s in meta_rows}

    series_by_sym: dict[str, pd.Series] = {}
    for sym in sym_list:
        sym_bars = [b for b in bars if b.symbol == sym and b.close is not None]
        if sym_bars:
            idx = pd.to_datetime([b.ts.astimezone(IST).strftime("%Y-%m-%d") for b in sym_bars])
            ser = pd.Series([float(b.close) for b in sym_bars], index=idx)
            ser = ser[~ser.index.duplicated(keep="last")]
            series_by_sym[sym] = ser

    missing = [s for s in sym_list if s not in series_by_sym]
    if missing:
        raise HTTPException(status_code=404, detail=f"No price history found for: {', '.join(missing)}")

    df = pd.concat(series_by_sym, axis=1).sort_index()
    # Inner align if dense overlap exists; otherwise forward-fill across holiday differences
    inner_df = df.dropna()
    aligned_df = inner_df if len(inner_df) >= 10 else df.ffill().dropna()

    rebased_series = []
    if not aligned_df.empty:
        base_vals = aligned_df.iloc[0]
        for dt_idx, row in aligned_df.iterrows():
            values = {}
            growth_10k = {}
            for sym in sym_list:
                base = float(base_vals[sym])
                curr = float(row[sym])
                ratio = (curr / base) if base > 0 else 1.0
                values[sym] = round(ratio * 100.0, 2)
                growth_10k[sym] = round(ratio * 10000.0, 2)
            rebased_series.append({
                "date": dt_idx.strftime("%Y-%m-%d"),
                "values": values,
                "growth_10k": growth_10k,
            })

    rf_annual = 0.065  # 6.5% India 10Y / T-bill risk-free benchmark
    metrics = []
    for sym in sym_list:
        ser = aligned_df[sym] if not aligned_df.empty else series_by_sym[sym]
        arr = ser.to_numpy(dtype=float)
        period_ret = round((arr[-1] - arr[0]) / arr[0] * 100.0, 2) if len(arr) >= 2 and arr[0] > 0 else None

        if len(arr) >= 3:
            rets = np.diff(arr) / arr[:-1]
            ann_vol = float(np.std(rets, ddof=1) * np.sqrt(252) * 100.0)
            mean_ann_ret = float(np.mean(rets) * 252.0)
            sharpe = (mean_ann_ret - rf_annual) / (ann_vol / 100.0) if ann_vol > 0 else 0.0
            peaks = np.maximum.accumulate(arr)
            max_dd = float(np.min((arr - peaks) / peaks * 100.0))
        else:
            ann_vol = None
            sharpe = None
            max_dd = None

        inst, snap = meta_map.get(sym, (None, None))
        metrics.append({
            "symbol": sym,
            "name": inst.name if inst else sym,
            "asset_type": inst.asset_type if inst else None,
            "sector": inst.sector if inst else None,
            "price": _clean(snap.price, 2) if snap else round(float(arr[-1]), 2),
            "market_cap_cr": _clean(snap.market_cap_cr, 2) if snap else None,
            "pe_ratio": _clean(snap.pe_ratio, 2) if snap else None,
            "pb_ratio": _clean(snap.pb_ratio, 2) if snap else None,
            "div_yield": _clean(snap.div_yield, 2) if snap else None,
            "expense_ratio": _clean(inst.expense_ratio, 2) if inst else None,
            "period_return_pct": period_ret,
            "change_1d_pct": _clean(snap.change_1d_pct, 2) if snap else None,
            "change_1m_pct": _clean(snap.change_1m_pct, 2) if snap else None,
            "change_3m_pct": _clean(snap.change_3m_pct, 2) if snap else None,
            "change_ytd_pct": _clean(snap.change_ytd_pct, 2) if snap else None,
            "change_1y_pct": _clean(snap.change_1y_pct, 2) if snap else None,
            "change_5y_pct": _clean(snap.change_5y_pct, 2) if snap else None,
            "annualized_vol_pct": round(ann_vol, 2) if ann_vol is not None else None,
            "max_drawdown_pct": round(max_dd, 2) if max_dd is not None else None,
            "sharpe_ratio": round(sharpe, 2) if sharpe is not None else None,
            "rsi_14": _clean(snap.rsi_14, 2) if snap else None,
            "range_52w_pos": _clean(snap.range_52w_pos, 1) if snap else None,
        })

    payload = {
        "symbols": sym_list,
        "range": range,
        "rebased_series": rebased_series,
        "metrics": metrics,
    }
    await _cache_set(cache_key, payload, ttl=60)
    return payload


@router.get("/mtf")
async def get_markets_mtf(db: AsyncSession = Depends(get_db)):
    cache_key = "cache:markets:mtf"
    cached = await _cache_get(cache_key)
    if cached is not None:
        return cached

    summaries = (
        await db.execute(select(MTFDailySummary).order_by(MTFDailySummary.trade_date.asc()))
    ).scalars().all()

    if not summaries:
        return {
            "latest": None,
            "history": [],
            "sector_breakdown": [],
            "most_funded": [],
            "most_leveraged": [],
            "most_crowded": [],
            "unusual_activity": [],
            "biggest_movers_1d": [],
        }

    latest_m = summaries[-1]
    prev_m = summaries[-2] if len(summaries) > 1 else None
    book_chg_cr = round(latest_m.total_book_cr - prev_m.total_book_cr, 2) if prev_m else None
    book_chg_pct = (
        round(book_chg_cr / prev_m.total_book_cr * 100.0, 2)
        if prev_m and prev_m.total_book_cr > 0 and book_chg_cr is not None
        else None
    )
    recent_30_flows = [s.net_flow_cr for s in summaries[-30:] if s.net_flow_cr is not None]
    high_rec = max(summaries, key=lambda s: s.total_book_cr)
    low_rec = min(summaries, key=lambda s: s.total_book_cr)

    latest_payload = {
        "trade_date": latest_m.trade_date.isoformat(),
        "total_book_cr": _clean(latest_m.total_book_cr, 2),
        "nse_book_cr": _clean(latest_m.nse_book_cr, 2),
        "fresh_buy_cr": _clean(latest_m.fresh_buy_cr, 2),
        "liquidated_cr": _clean(latest_m.liquidated_cr, 2),
        "net_flow_cr": _clean(latest_m.net_flow_cr, 2),
        "securities_count": latest_m.securities_count,
        "book_change_cr": book_chg_cr,
        "book_change_pct": book_chg_pct,
        "avg_30d_net_flow_cr": round(sum(recent_30_flows) / len(recent_30_flows), 2) if recent_30_flows else None,
        "high_record": {"trade_date": high_rec.trade_date.isoformat(), "total_book_cr": _clean(high_rec.total_book_cr, 2)},
        "low_record": {"trade_date": low_rec.trade_date.isoformat(), "total_book_cr": _clean(low_rec.total_book_cr, 2)},
        "source": latest_m.source,
    }

    history = [
        {
            "trade_date": s.trade_date.isoformat(),
            "total_book_cr": _clean(s.total_book_cr, 2),
            "fresh_buy_cr": _clean(s.fresh_buy_cr, 2),
            "liquidated_cr": _clean(s.liquidated_cr, 2),
            "net_flow_cr": _clean(s.net_flow_cr, 2),
            "securities_count": s.securities_count,
        }
        for s in summaries
    ]

    stock_rows = (
        await db.execute(
            select(MTFStockDaily, Instrument, MarketSnapshot)
            .outerjoin(Instrument, Instrument.symbol == MTFStockDaily.symbol)
            .outerjoin(MarketSnapshot, MarketSnapshot.symbol == MTFStockDaily.symbol)
            .where(MTFStockDaily.trade_date == latest_m.trade_date)
        )
    ).all()

    sector_agg: dict[str, dict[str, Any]] = {}
    formatted_stocks: list[dict[str, Any]] = []
    for m, inst, snap in stock_rows:
        sec = inst.sector if inst and inst.sector else "Other"
        entry = sector_agg.setdefault(sec, {"sector": sec, "total_book_cr": 0.0, "stock_count": 0})
        entry["total_book_cr"] += float(m.mtf_book_cr)
        entry["stock_count"] += 1

        formatted_stocks.append({
            "symbol": m.symbol,
            "name": inst.name if inst else m.symbol,
            "sector": sec,
            "price": _clean(snap.price, 2) if snap else None,
            "change_1d_price_pct": _clean(snap.change_1d_pct, 2) if snap else None,
            "market_cap_cr": _clean(snap.market_cap_cr, 2) if snap else None,
            "mtf_book_cr": _clean(m.mtf_book_cr, 2),
            "change_1d_cr": _clean(m.change_1d_cr, 2),
            "change_1d_pct": _clean(m.change_1d_pct, 2),
            "zscore_20d": _clean(m.zscore_20d, 2),
            "pct_of_mcap": _clean(m.pct_of_mcap, 3),
            "days_to_cover": _clean(m.days_to_cover, 2),
            "crowding_score": _clean(m.crowding_score, 1),
            "direction": "building" if (m.zscore_20d or 0) >= 0 else "unwinding",
        })

    total_sec_book = sum(v["total_book_cr"] for v in sector_agg.values()) or 1.0
    sector_breakdown = sorted(
        [
            {
                "sector": v["sector"],
                "total_book_cr": round(v["total_book_cr"], 2),
                "pct_share": round(v["total_book_cr"] / total_sec_book * 100.0, 2),
                "stock_count": v["stock_count"],
            }
            for v in sector_agg.values()
        ],
        key=lambda x: x["total_book_cr"],
        reverse=True,
    )

    most_funded = sorted(formatted_stocks, key=lambda x: x["mtf_book_cr"] or 0.0, reverse=True)[:20]
    most_leveraged = sorted(
        [x for x in formatted_stocks if x["pct_of_mcap"] is not None],
        key=lambda x: x["pct_of_mcap"] or 0.0,
        reverse=True,
    )[:20]
    most_crowded = sorted(
        [x for x in formatted_stocks if x["crowding_score"] is not None and x["crowding_score"] > 0],
        key=lambda x: x["crowding_score"] or 0.0,
        reverse=True,
    )[:20]
    unusual_activity = sorted(
        [x for x in formatted_stocks if x["zscore_20d"] is not None],
        key=lambda x: abs(x["zscore_20d"] or 0.0),
        reverse=True,
    )[:20]
    biggest_movers_1d = sorted(
        [x for x in formatted_stocks if x["change_1d_cr"] is not None],
        key=lambda x: abs(x["change_1d_cr"] or 0.0),
        reverse=True,
    )[:20]

    payload = {
        "latest": latest_payload,
        "history": history,
        "sector_breakdown": sector_breakdown,
        "most_funded": most_funded,
        "most_leveraged": most_leveraged,
        "most_crowded": most_crowded,
        "unusual_activity": unusual_activity,
        "biggest_movers_1d": biggest_movers_1d,
    }
    await _cache_set(cache_key, payload, ttl=300)
    return payload


class GuestWatchlistRequest(BaseModel):
    symbols: list[str] = Field(..., max_length=50)


@router.post("/watchlist/quotes")
async def post_guest_watchlist_quotes(
    body: GuestWatchlistRequest,
    db: AsyncSession = Depends(get_db),
):
    clean_syms = list(dict.fromkeys(s.strip().upper() for s in body.symbols if s.strip()))[:50]
    if not clean_syms:
        return {"items": []}

    latest_mtf_date = (await db.execute(select(func.max(MTFStockDaily.trade_date)))).scalar_one_or_none()
    mtf_sub = (
        select(MTFStockDaily.symbol, MTFStockDaily.mtf_book_cr, MTFStockDaily.crowding_score)
        .where(MTFStockDaily.trade_date == latest_mtf_date)
        .subquery()
    )

    rows = (
        await db.execute(
            select(Instrument, MarketSnapshot, mtf_sub.c.mtf_book_cr, mtf_sub.c.crowding_score)
            .outerjoin(MarketSnapshot, MarketSnapshot.symbol == Instrument.symbol)
            .outerjoin(mtf_sub, mtf_sub.c.symbol == Instrument.symbol)
            .where(Instrument.symbol.in_(clean_syms))
        )
    ).all()

    by_sym = {inst.symbol: (inst, snap, m_book, m_crowd) for inst, snap, m_book, m_crowd in rows}
    items = []
    for sym in clean_syms:
        entry = by_sym.get(sym)
        if not entry:
            continue
        inst, snap, m_book, m_crowd = entry
        items.append({
            "symbol": inst.symbol,
            "name": inst.name,
            "exchange": inst.exchange,
            "asset_type": inst.asset_type,
            "sector": inst.sector,
            "price": _clean(snap.price, 2) if snap else None,
            "change_1d_pct": _clean(snap.change_1d_pct, 2) if snap else None,
            "change_1m_pct": _clean(snap.change_1m_pct, 2) if snap else None,
            "change_1y_pct": _clean(snap.change_1y_pct, 2) if snap else None,
            "market_cap_cr": _clean(snap.market_cap_cr, 2) if snap else None,
            "rsi_14": _clean(snap.rsi_14, 2) if snap else None,
            "rel_volume": _clean(snap.rel_volume, 2) if snap else None,
            "range_52w_pos": _clean(snap.range_52w_pos, 1) if snap else None,
            "sparkline_30d": snap.sparkline_30d if snap else None,
            "mtf_book_cr": _clean(m_book, 2),
            "crowding_score": _clean(m_crowd, 1),
            "data_as_of": snap.data_as_of.isoformat() if snap and snap.data_as_of else None,
        })

    return {"items": items}


class ProWaitlistRequest(BaseModel):
    email: EmailStr


@router.post("/pro-waitlist")
async def join_pro_waitlist(body: ProWaitlistRequest):
    email = body.email.strip().lower()
    count: Optional[int] = None
    try:
        redis = await get_redis()
        await redis.sadd("pro:waitlist", email)
        count = int(await redis.scard("pro:waitlist"))
    except Exception:
        pass
    return {"ok": True, "email": email, "count": count}
