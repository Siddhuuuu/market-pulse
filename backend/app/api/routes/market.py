from datetime import datetime, timedelta, timezone
import math
from typing import Any, Optional
from zoneinfo import ZoneInfo

import numpy as np
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import case, delete, desc, func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession
import structlog

from app.api.deps import get_current_user, get_optional_user
from app.core.config import settings
from app.db.redis import get_redis
from app.db.session import get_db
from app.models.india import Instrument, MarketSnapshot, MTFStockDaily
from app.models.market import Indicator, PriceBar, WatchlistItem
from app.models.user import User
from app.providers.chain import build_provider_chain
from app.services.indicators import (
    compute_bollinger_series,
    compute_macd_series,
    compute_rsi_series,
    compute_sma_series,
)
from app.services.scheduler import scheduler

logger = structlog.get_logger()
router = APIRouter(tags=["watchlist"])
IST = ZoneInfo("Asia/Kolkata")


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


def _arr_to_clean_list(arr: np.ndarray, offset: int, decimals: int = 2) -> list[Optional[float]]:
    out: list[Optional[float]] = []
    for v in arr[offset:]:
        f = float(v)
        out.append(None if (math.isnan(f) or math.isinf(f)) else round(f, decimals))
    return out


def _compute_turning_points(bars: list[Any], range_key: str) -> list[dict[str, Any]]:
    """Compute zigzag swing highs and lows scaled to the selected chart range."""
    if len(bars) < 10:
        return []

    base_thresholds = {
        "1M": 0.03,
        "3M": 0.05,
        "6M": 0.065,
        "YTD": 0.07,
        "1Y": 0.08,
        "2Y": 0.11,
        "ALL": 0.12,
    }
    threshold = base_thresholds.get(range_key, 0.07)

    def run_zigzag(pct: float) -> list[dict[str, Any]]:
        pivots: list[dict[str, Any]] = []
        closes = [float(b.close) for b in bars]
        highs = [float(b.high or b.close) for b in bars]
        lows = [float(b.low or b.close) for b in bars]

        trend = 0  # 1 = up, -1 = down
        last_idx = 0
        last_price = closes[0]

        for i in range(1, len(bars)):
            hi = highs[i]
            lo = lows[i]
            if trend == 0:
                if (hi - last_price) / max(last_price, 1e-9) >= pct:
                    pivots.append({"idx": last_idx, "price": lows[last_idx], "type": "low"})
                    trend = 1
                    last_idx = i
                    last_price = hi
                elif (last_price - lo) / max(last_price, 1e-9) >= pct:
                    pivots.append({"idx": last_idx, "price": highs[last_idx], "type": "high"})
                    trend = -1
                    last_idx = i
                    last_price = lo
            elif trend == 1:
                if hi > last_price:
                    last_idx = i
                    last_price = hi
                elif (last_price - lo) / max(last_price, 1e-9) >= pct:
                    pivots.append({"idx": last_idx, "price": last_price, "type": "high"})
                    trend = -1
                    last_idx = i
                    last_price = lo
            else:
                if lo < last_price:
                    last_idx = i
                    last_price = lo
                elif (hi - last_price) / max(last_price, 1e-9) >= pct:
                    pivots.append({"idx": last_idx, "price": last_price, "type": "low"})
                    trend = 1
                    last_idx = i
                    last_price = hi

        if pivots and pivots[-1]["idx"] != last_idx:
            pivots.append({
                "idx": last_idx,
                "price": last_price,
                "type": "high" if trend == 1 else "low",
            })

        result: list[dict[str, Any]] = []
        for k, p in enumerate(pivots):
            b = bars[p["idx"]]
            prev_p = pivots[k - 1]["price"] if k > 0 else closes[0]
            pct_move = round((p["price"] - prev_p) / max(prev_p, 1e-9) * 100.0, 2) if k > 0 else 0.0
            result.append({
                "ts": b.ts.isoformat(),
                "time": int(b.ts.timestamp()),
                "price": round(float(p["price"]), 2),
                "type": p["type"],
                "pct_move": pct_move,
            })
        return result

    pts = run_zigzag(threshold)
    # Adjust once if too crowded or too sparse
    for mult in (1.35, 1.75) if len(pts) > 10 else ((0.7, 0.5) if len(pts) < 4 else ()):
        pts = run_zigzag(threshold * mult)
        if 4 <= len(pts) <= 10:
            break
    return pts[:10]


@router.get("/watchlist")
async def get_watchlist(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(WatchlistItem).where(WatchlistItem.user_id == current_user.id)
    )
    items = result.scalars().all()
    redis = await get_redis()

    response = []
    for item in items:
        symbol = item.symbol
        snap_res = await db.execute(
            select(MarketSnapshot).where(MarketSnapshot.symbol == symbol)
        )
        snap = snap_res.scalar_one_or_none()
        if snap:
            response.append({
                "symbol": symbol,
                "price": snap.price,
                "open": snap.open,
                "high": snap.high,
                "low": snap.low,
                "volume": snap.volume,
                "source": "market_snapshots",
                "ts": snap.data_as_of.isoformat() if snap.data_as_of else None,
                "change_pct": snap.change_1d_pct,
                "indicators": {
                    "rsi_14": snap.rsi_14,
                    "macd": snap.macd,
                    "macd_signal": snap.macd_signal,
                    "bb_upper": snap.bb_upper,
                    "bb_lower": snap.bb_lower,
                    "volume_zscore": snap.volume_zscore,
                    "week_52_high": snap.week_52_high,
                    "week_52_low": snap.week_52_low,
                },
            })
            continue

        bar_result = await db.execute(
            select(PriceBar).where(PriceBar.symbol == symbol)
            .order_by(PriceBar.ts.desc()).limit(1)
        )
        bar = bar_result.scalar_one_or_none()
        prev_result = await db.execute(
            select(PriceBar).where(PriceBar.symbol == symbol)
            .order_by(PriceBar.ts.desc()).offset(1).limit(1)
        )
        prev_bar = prev_result.scalar_one_or_none()
        ind_data = await redis.hgetall(f"indicators:{symbol}")

        response.append({
            "symbol": symbol,
            "price": float(bar.close) if bar else None,
            "open": float(bar.open) if bar else None,
            "high": float(bar.high) if bar else None,
            "low": float(bar.low) if bar else None,
            "volume": int(bar.volume) if bar else None,
            "source": bar.source if bar else None,
            "ts": bar.ts.isoformat() if bar else None,
            "change_pct": _change_pct(bar, prev_bar),
            "indicators": _parse_indicators(ind_data),
        })

    return response


@router.post("/watchlist/{symbol}", status_code=201)
async def add_to_watchlist(
    symbol: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    symbol = symbol.upper().strip()

    existing = await db.execute(
        select(WatchlistItem).where(
            WatchlistItem.user_id == current_user.id,
            WatchlistItem.symbol == symbol,
        )
    )
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=409, detail=f"{symbol} already in watchlist")

    item = WatchlistItem(user_id=current_user.id, symbol=symbol)
    db.add(item)
    await db.commit()

    await scheduler.add_ticker(symbol, watcher_count=1)

    bar_result = await db.execute(
        select(PriceBar).where(PriceBar.symbol == symbol).limit(1)
    )
    if not bar_result.scalar_one_or_none():
        provider = build_provider_chain(settings)
        try:
            bars = await provider.get_bars(symbol, limit=300)
            if bars:
                rows = [
                    {
                        "symbol": b.symbol,
                        "ts": b.ts,
                        "open": b.open,
                        "high": b.high,
                        "low": b.low,
                        "close": b.close,
                        "volume": b.volume,
                        "source": b.source,
                    }
                    for b in bars
                ]
                stmt = pg_insert(PriceBar).values(rows).on_conflict_do_nothing(
                    index_elements=[PriceBar.symbol, PriceBar.ts]
                )
                await db.execute(stmt)
                await db.commit()
        except Exception as e:
            logger.warning("watchlist.seed_failed", symbol=symbol, error=str(e))

    return {"symbol": symbol, "message": "Added to watchlist"}


@router.delete("/watchlist/{symbol}")
async def remove_from_watchlist(
    symbol: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    symbol = symbol.upper()
    await db.execute(
        delete(WatchlistItem).where(
            WatchlistItem.user_id == current_user.id,
            WatchlistItem.symbol == symbol,
        )
    )
    await db.commit()

    remaining = await db.execute(
        select(WatchlistItem).where(WatchlistItem.symbol == symbol)
    )
    if not remaining.scalar_one_or_none():
        await scheduler.remove_ticker(symbol)

    return {"symbol": symbol, "message": "Removed from watchlist"}


@router.get("/tickers/search")
async def search_tickers(
    q: str = Query(..., min_length=1),
    limit: int = Query(15, ge=1, le=50),
    db: AsyncSession = Depends(get_db),
):
    term = q.strip()
    term_upper = term.upper()
    pattern = f"%{term}%"
    prefix_pattern = f"{term_upper}%"

    rank_expr = case(
        (func.upper(Instrument.symbol) == term_upper, 0),
        (func.upper(Instrument.symbol).like(prefix_pattern), 1),
        else_=2,
    )

    stmt = (
        select(Instrument, MarketSnapshot)
        .outerjoin(MarketSnapshot, MarketSnapshot.symbol == Instrument.symbol)
        .where(
            Instrument.active == True,
            or_(
                Instrument.symbol.ilike(pattern),
                Instrument.name.ilike(pattern),
            ),
        )
        .order_by(
            rank_expr.asc(),
            Instrument.is_nifty50.desc(),
            MarketSnapshot.market_cap_cr.desc().nulls_last(),
            Instrument.symbol.asc(),
        )
        .limit(limit)
    )
    rows = (await db.execute(stmt)).all()

    if rows:
        return [
            {
                "symbol": inst.symbol,
                "name": inst.name,
                "exchange": inst.exchange,
                "asset_type": inst.asset_type,
                "sector": inst.sector,
                "price": _clean(snap.price, 2) if snap else None,
                "change_1d_pct": _clean(snap.change_1d_pct, 2) if snap else None,
                "market_cap_cr": _clean(snap.market_cap_cr, 2) if snap else None,
                "sparkline_30d": snap.sparkline_30d if snap else None,
            }
            for inst, snap in rows
        ]

    # Fallback to external provider search if not in local universe
    provider = build_provider_chain(settings)
    results = await provider.search_tickers(term)
    return [
        {
            "symbol": r.symbol,
            "name": r.name,
            "exchange": r.exchange,
            "asset_type": r.type.upper() if r.type else "EQUITY",
            "sector": None,
            "price": None,
            "change_1d_pct": None,
            "market_cap_cr": None,
            "sparkline_30d": None,
        }
        for r in results[:limit]
    ]


@router.get("/tickers/{symbol}/snapshot")
async def get_snapshot(
    symbol: str,
    _user: Optional[User] = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    symbol = symbol.upper().strip()

    row = (
        await db.execute(
            select(Instrument, MarketSnapshot)
            .outerjoin(MarketSnapshot, MarketSnapshot.symbol == Instrument.symbol)
            .where(Instrument.symbol == symbol)
        )
    ).first()

    mtf_row = (
        await db.execute(
            select(MTFStockDaily)
            .where(MTFStockDaily.symbol == symbol)
            .order_by(desc(MTFStockDaily.trade_date))
            .limit(1)
        )
    ).scalar_one_or_none()

    mtf_payload = (
        {
            "trade_date": mtf_row.trade_date.isoformat(),
            "mtf_book_cr": _clean(mtf_row.mtf_book_cr, 2),
            "change_1d_cr": _clean(mtf_row.change_1d_cr, 2),
            "change_1d_pct": _clean(mtf_row.change_1d_pct, 2),
            "zscore_20d": _clean(mtf_row.zscore_20d, 2),
            "pct_of_mcap": _clean(mtf_row.pct_of_mcap, 3),
            "days_to_cover": _clean(mtf_row.days_to_cover, 2),
            "crowding_score": _clean(mtf_row.crowding_score, 1),
        }
        if mtf_row
        else None
    )

    if row and row[1] is not None:
        inst, snap = row
        return {
            "symbol": inst.symbol,
            "name": inst.name,
            "exchange": inst.exchange,
            "asset_type": inst.asset_type,
            "yf_symbol": inst.yf_symbol,
            "isin": inst.isin,
            "sector": inst.sector,
            "industry": inst.industry,
            "etf_category": inst.etf_category,
            "expense_ratio": _clean(inst.expense_ratio, 2),
            "aum_cr": _clean(inst.aum_cr, 2),
            "is_nifty50": inst.is_nifty50,
            "is_nifty500": inst.is_nifty500,
            "is_fno": inst.is_fno,
            "price": _clean(snap.price, 2),
            "prev_close": _clean(snap.prev_close, 2),
            "open": _clean(snap.open, 2),
            "high": _clean(snap.high, 2),
            "low": _clean(snap.low, 2),
            "close": _clean(snap.price, 2),
            "volume": snap.volume,
            "avg_vol_30d": snap.avg_vol_30d,
            "rel_volume": _clean(snap.rel_volume, 2),
            "turnover_cr": _clean(snap.turnover_cr, 2),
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
            "change_5y_pct": _clean(snap.change_5y_pct, 2),
            "week_52_high": _clean(snap.week_52_high, 2),
            "week_52_low": _clean(snap.week_52_low, 2),
            "range_52w_pos": _clean(snap.range_52w_pos, 2),
            "rsi_14": _clean(snap.rsi_14, 2),
            "macd": _clean(snap.macd, 4),
            "macd_signal": _clean(snap.macd_signal, 4),
            "macd_hist": _clean(snap.macd_hist, 4),
            "bb_upper": _clean(snap.bb_upper, 2),
            "bb_middle": _clean(snap.bb_middle, 2),
            "bb_lower": _clean(snap.bb_lower, 2),
            "volume_zscore": _clean(snap.volume_zscore, 2),
            "sparkline_30d": snap.sparkline_30d,
            "data_as_of": snap.data_as_of.isoformat() if snap.data_as_of else None,
            "ts": snap.data_as_of.isoformat() if snap.data_as_of else None,
            "source": "market_snapshots",
            "indicators": {
                "rsi_14": _clean(snap.rsi_14, 2),
                "macd": _clean(snap.macd, 4),
                "macd_signal": _clean(snap.macd_signal, 4),
                "macd_hist": _clean(snap.macd_hist, 4),
                "bb_upper": _clean(snap.bb_upper, 2),
                "bb_middle": _clean(snap.bb_middle, 2),
                "bb_lower": _clean(snap.bb_lower, 2),
                "volume_zscore": _clean(snap.volume_zscore, 2),
                "week_52_high": _clean(snap.week_52_high, 2),
                "week_52_low": _clean(snap.week_52_low, 2),
            },
            "mtf": mtf_payload,
        }

    # Legacy / fallback path: check PriceBar or fetch via provider chain
    bar_result = await db.execute(
        select(PriceBar).where(PriceBar.symbol == symbol).order_by(PriceBar.ts.desc()).limit(1)
    )
    bar = bar_result.scalar_one_or_none()
    if not bar:
        provider = build_provider_chain(settings)
        fetched = await provider.get_bars(symbol, limit=60)
        if not fetched:
            raise HTTPException(status_code=404, detail=f"No data for {symbol}")
        rows_to_insert = [
            {
                "symbol": b.symbol,
                "ts": b.ts,
                "open": b.open,
                "high": b.high,
                "low": b.low,
                "close": b.close,
                "volume": b.volume,
                "source": b.source,
            }
            for b in fetched
        ]
        await db.execute(
            pg_insert(PriceBar).values(rows_to_insert).on_conflict_do_nothing(
                index_elements=[PriceBar.symbol, PriceBar.ts]
            )
        )
        await db.commit()
        bar = (
            await db.execute(
                select(PriceBar).where(PriceBar.symbol == symbol).order_by(PriceBar.ts.desc()).limit(1)
            )
        ).scalar_one_or_none()

    ind_result = await db.execute(
        select(Indicator).where(Indicator.symbol == symbol).order_by(Indicator.ts.desc()).limit(1)
    )
    ind = ind_result.scalar_one_or_none()
    inst = row[0] if row else None

    return {
        "symbol": symbol,
        "name": inst.name if inst else symbol,
        "exchange": inst.exchange if inst else "NSE",
        "asset_type": inst.asset_type if inst else "EQUITY",
        "sector": inst.sector if inst else None,
        "industry": inst.industry if inst else None,
        "price": float(bar.close),
        "open": float(bar.open),
        "high": float(bar.high),
        "low": float(bar.low),
        "close": float(bar.close),
        "volume": int(bar.volume),
        "source": bar.source,
        "ts": bar.ts.isoformat(),
        "data_as_of": bar.ts.isoformat(),
        "indicators": {
            "rsi_14": float(ind.rsi_14) if ind and ind.rsi_14 else None,
            "macd": float(ind.macd) if ind and ind.macd else None,
            "macd_signal": float(ind.macd_signal) if ind and ind.macd_signal else None,
            "macd_hist": float(ind.macd_hist) if ind and ind.macd_hist else None,
            "bb_upper": float(ind.bb_upper) if ind and ind.bb_upper else None,
            "bb_middle": float(ind.bb_middle) if ind and ind.bb_middle else None,
            "bb_lower": float(ind.bb_lower) if ind and ind.bb_lower else None,
            "volume_zscore": float(ind.volume_zscore) if ind and ind.volume_zscore else None,
            "week_52_high": float(ind.week_52_high) if ind and ind.week_52_high else None,
            "week_52_low": float(ind.week_52_low) if ind and ind.week_52_low else None,
        } if ind else None,
        "mtf": mtf_payload,
    }


@router.get("/tickers/{symbol}/bars")
async def get_bars(
    symbol: str,
    range: Optional[str] = Query(default=None),
    period: Optional[str] = Query(default=None),
    days: Optional[int] = Query(default=None, ge=1, le=3650),
    include_overlays: bool = Query(default=True),
    _user: Optional[User] = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    symbol = symbol.upper().strip()
    selected_range = (range or period or "1Y").upper()

    now_utc = datetime.now(timezone.utc)
    if days is not None:
        since = now_utc - timedelta(days=days)
    elif selected_range == "YTD":
        ist_now = now_utc.astimezone(IST)
        since = datetime(ist_now.year, 1, 1, tzinfo=IST).astimezone(timezone.utc)
    elif selected_range == "ALL":
        since = None
    else:
        range_days = {"1W": 7, "1M": 30, "3M": 90, "6M": 180, "1Y": 365, "2Y": 730, "5Y": 1825}
        d = range_days.get(selected_range, 365)
        since = now_utc - timedelta(days=d)

    all_bars = (
        await db.execute(
            select(PriceBar).where(PriceBar.symbol == symbol).order_by(PriceBar.ts.asc())
        )
    ).scalars().all()

    if not all_bars:
        return {"symbol": symbol, "range": selected_range, "count": 0, "bars": [], "overlays": None, "turning_points": []}

    start_idx = 0
    if since is not None:
        for i, b in enumerate(all_bars):
            if b.ts >= since:
                start_idx = i
                break
        else:
            start_idx = len(all_bars)

    sliced_bars = all_bars[start_idx:]
    bars_payload = [
        {
            "time": int(b.ts.timestamp()),
            "ts": b.ts.isoformat(),
            "open": float(b.open),
            "high": float(b.high),
            "low": float(b.low),
            "close": float(b.close),
            "volume": int(b.volume),
        }
        for b in sliced_bars
    ]

    overlays = None
    turning_points: list[dict[str, Any]] = []
    if include_overlays and sliced_bars:
        closes = np.array([float(b.close) for b in all_bars], dtype=float)
        sma20 = compute_sma_series(closes, 20)
        sma50 = compute_sma_series(closes, 50)
        sma200 = compute_sma_series(closes, 200)
        bb_u, _, bb_l = compute_bollinger_series(closes, 20, 2.0)
        rsi = compute_rsi_series(closes, 14)
        macd, macd_sig, macd_hist = compute_macd_series(closes)

        overlays = {
            "sma_20": _arr_to_clean_list(sma20, start_idx, 2),
            "sma_50": _arr_to_clean_list(sma50, start_idx, 2),
            "sma_200": _arr_to_clean_list(sma200, start_idx, 2),
            "bb_upper": _arr_to_clean_list(bb_u, start_idx, 2),
            "bb_lower": _arr_to_clean_list(bb_l, start_idx, 2),
            "rsi_14": _arr_to_clean_list(rsi, start_idx, 2),
            "macd": _arr_to_clean_list(macd, start_idx, 4),
            "macd_signal": _arr_to_clean_list(macd_sig, start_idx, 4),
            "macd_hist": _arr_to_clean_list(macd_hist, start_idx, 4),
        }
        turning_points = _compute_turning_points(sliced_bars, selected_range)

    return {
        "symbol": symbol,
        "range": selected_range,
        "count": len(bars_payload),
        "bars": bars_payload,
        "overlays": overlays,
        "turning_points": turning_points,
    }


def _change_pct(bar, prev_bar) -> Optional[float]:
    if bar and prev_bar and prev_bar.close:
        return round((float(bar.close) - float(prev_bar.close)) / float(prev_bar.close) * 100, 2)
    return None


def _parse_indicators(ind_data: dict) -> Optional[dict]:
    if not ind_data:
        return None
    def safe_float(v):
        try:
            return float(v) if v else None
        except (ValueError, TypeError):
            return None
    return {
        "rsi_14": safe_float(ind_data.get("rsi_14")),
        "macd": safe_float(ind_data.get("macd")),
        "macd_signal": safe_float(ind_data.get("macd_signal")),
        "bb_upper": safe_float(ind_data.get("bb_upper")),
        "bb_lower": safe_float(ind_data.get("bb_lower")),
        "volume_zscore": safe_float(ind_data.get("volume_zscore")),
        "week_52_high": safe_float(ind_data.get("week_52_high")),
        "week_52_low": safe_float(ind_data.get("week_52_low")),
    }
