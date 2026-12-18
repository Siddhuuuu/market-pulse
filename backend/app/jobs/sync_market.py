"""
Standalone market synchronization engine for MarketPulse India.
Runs identically inside local Docker and GitHub Actions Cron:
    python -m app.jobs.sync_market --mode <seed|intraday|eod|mtf|fundamentals> [--limit N] [--only-missing]
"""
import argparse
import asyncio
import bisect
import csv
import io
import math
import time
import zipfile
from datetime import datetime, date, timedelta, timezone
from typing import Any, Optional
from urllib.parse import quote as url_quote
from zoneinfo import ZoneInfo

import httpx
import numpy as np
import pandas as pd
import structlog
import yfinance as yf
from sqlalchemy import select, desc, delete, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import settings
from app.data.india_universe import build_india_universe
from app.db.redis import get_redis, close_redis
from app.db.session import ASYNC_DATABASE_URL, DB_CONNECT_ARGS
from app.models.india import Instrument, MarketSnapshot, MTFDailySummary, MTFStockDaily
from app.models.market import PriceBar
from app.providers.base import OHLCVBar
from app.services.indicators import compute_indicators

logger = structlog.get_logger()
IST = ZoneInfo("Asia/Kolkata")

NSE_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "*/*",
    "Accept-Language": "en-US,en;q=0.9",
    "Referer": "https://www.nseindia.com/",
}

YAHOO_QUOTE_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json,text/html,*/*",
    "Accept-Language": "en-US,en;q=0.9",
}


def _safe_float(val: Any, decimals: Optional[int] = None) -> Optional[float]:
    if val is None:
        return None
    try:
        f = float(val)
        if math.isnan(f) or math.isinf(f):
            return None
        return round(f, decimals) if decimals is not None else f
    except (ValueError, TypeError):
        return None


def _safe_int(val: Any) -> Optional[int]:
    f = _safe_float(val)
    return int(f) if f is not None else None


def _prioritize_instruments(instruments: list[dict[str, Any]], limit: Optional[int]) -> list[dict[str, Any]]:
    """Order Indices -> Nifty 50 -> ETFs -> Macro -> remaining Nifty 500 so --limit N always seeds core assets."""
    priority_rank = {"INDEX": 0, "EQUITY": 2, "ETF": 1, "FX": 3, "COMMODITY": 3, "CRYPTO": 3}

    def sort_key(inst: dict[str, Any]) -> tuple[int, int, str]:
        if inst["asset_type"] == "EQUITY" and inst.get("is_nifty50"):
            return (0, 1, inst["symbol"])
        return (priority_rank.get(inst["asset_type"], 4), 0 if inst.get("is_nifty50") else 1, inst["symbol"])

    ordered = sorted(instruments, key=sort_key)
    return ordered[:limit] if limit and limit > 0 else ordered


def _extract_ticker_df(raw_df: pd.DataFrame, yf_symbol: str, chunk_len: int) -> pd.DataFrame:
    """Handle both single-ticker and MultiIndex DataFrames returned by yf.download."""
    if raw_df is None or raw_df.empty:
        return pd.DataFrame()
    if isinstance(raw_df.columns, pd.MultiIndex):
        level0 = raw_df.columns.get_level_values(0)
        level1 = raw_df.columns.get_level_values(1)
        if yf_symbol in level0:
            sub = raw_df[yf_symbol].copy()
        elif yf_symbol in level1:
            sub = raw_df.xs(yf_symbol, level=1, axis=1).copy()
        else:
            return pd.DataFrame()
    elif chunk_len == 1:
        sub = raw_df.copy()
    else:
        return pd.DataFrame()

    if "Close" not in sub.columns:
        return pd.DataFrame()
    sub = sub.dropna(subset=["Close"]).sort_index()
    return sub


def _download_chunk_sync(yf_symbols: list[str], period: str = "2y", interval: str = "1d") -> pd.DataFrame:
    return yf.download(
        tickers=yf_symbols if len(yf_symbols) > 1 else yf_symbols[0],
        period=period,
        interval=interval,
        group_by="ticker",
        auto_adjust=False,
        threads=True,
        progress=False,
    )


async def _fetch_chart_fallback_one(
    client: httpx.AsyncClient, sem: asyncio.Semaphore, yf_symbol: str, period: str = "2y", interval: str = "1d"
) -> pd.DataFrame:
    """Fallback directly to Yahoo v8 chart JSON API (no crumb required) when yf.download is rate-limited."""
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{yf_symbol}"
    async with sem:
        try:
            resp = await client.get(url, params={"range": period, "interval": interval})
            if resp.status_code != 200:
                return pd.DataFrame()
            payload = resp.json()
            res = (payload.get("chart") or {}).get("result") or []
            if not res:
                return pd.DataFrame()
            r0 = res[0]
            timestamps = r0.get("timestamp") or []
            quote = ((r0.get("indicators") or {}).get("quote") or [{}])[0]
            if not timestamps or not quote.get("close"):
                return pd.DataFrame()
            idx = pd.to_datetime(timestamps, unit="s", utc=True)
            df = pd.DataFrame(
                {
                    "Open": quote.get("open"),
                    "High": quote.get("high"),
                    "Low": quote.get("low"),
                    "Close": quote.get("close"),
                    "Volume": quote.get("volume"),
                },
                index=idx,
            )
            return df.dropna(subset=["Close"]).sort_index()
        except Exception:
            return pd.DataFrame()


async def _fetch_chart_fallback_batch(
    yf_symbols: list[str], period: str = "2y", interval: str = "1d"
) -> dict[str, pd.DataFrame]:
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        )
    }
    sem = asyncio.Semaphore(10)
    async with httpx.AsyncClient(timeout=15.0, headers=headers) as client:
        tasks = [
            _fetch_chart_fallback_one(client, sem, sym, period=period, interval=interval)
            for sym in yf_symbols
        ]
        dfs = await asyncio.gather(*tasks)
    return {sym: df for sym, df in zip(yf_symbols, dfs) if not df.empty}


def _parse_yahoo_quote_fundamentals(
    q: dict[str, Any], asset_type: str, exchange: str
) -> dict[str, Optional[float]]:
    """Extract normalized valuation fundamentals from one Yahoo v7 quote object."""
    out: dict[str, Optional[float]] = {
        "market_cap_cr": None,
        "pe_ratio": None,
        "pb_ratio": None,
        "div_yield": None,
        "aum_cr": None,
    }
    currency = (q.get("currency") or "INR").upper()
    if asset_type == "EQUITY":
        if exchange in ("NSE", "BSE") and currency == "INR":
            mcap = _safe_float(q.get("marketCap"))
            if not mcap or mcap <= 0:
                shares = _safe_float(q.get("sharesOutstanding"))
                px = _safe_float(q.get("regularMarketPrice"))
                if shares and shares > 0 and px and px > 0:
                    mcap = shares * px
            if mcap and mcap > 0:
                out["market_cap_cr"] = round(mcap / 1e7, 2)

        pe = _safe_float(q.get("trailingPE"))
        if pe is None or pe <= 0:
            pe = _safe_float(q.get("forwardPE"))
        if pe is not None and 0 < pe <= 2000:
            out["pe_ratio"] = round(pe, 2)

        pb = _safe_float(q.get("priceToBook"))
        if pb is not None and pb > 0:
            out["pb_ratio"] = round(pb, 2)

        # Yahoo v7 quote `dividendYield` is already in percentage points (e.g. 1.48 == 1.48%)
        div_pct = _safe_float(q.get("dividendYield"))
        if div_pct is not None and 0 < div_pct < 100:
            out["div_yield"] = round(div_pct, 2)
        else:
            # Fallback to `trailingAnnualDividendYield` (decimal ratio, e.g. 0.0258 == 2.58%)
            tdy = _safe_float(q.get("trailingAnnualDividendYield"))
            if tdy is not None and tdy > 0:
                out["div_yield"] = round(tdy * 100.0, 2) if tdy < 1 else round(tdy, 2)
    elif asset_type == "ETF":
        assets = _safe_float(q.get("netAssets")) or _safe_float(q.get("totalAssets"))
        if assets and assets > 0 and currency == "INR":
            out["aum_cr"] = round(assets / 1e7, 2)
    return out


async def _get_yahoo_crumb(client: httpx.AsyncClient) -> str:
    try:
        await client.get("https://fc.yahoo.com")
    except Exception:
        pass
    resp = await client.get("https://query1.finance.yahoo.com/v1/test/getcrumb")
    if resp.status_code == 200:
        return resp.text.strip()
    return ""


async def _fetch_yahoo_quote_batch(
    targets: list[dict[str, Any]], chunk_size: int = 45
) -> dict[str, dict[str, Optional[float]]]:
    """Tier 1: Fetch fundamentals in 45-symbol chunks via crumb-authenticated Yahoo v7 quote."""
    if not targets:
        return {}
    by_yf = {t["yf_symbol"]: t for t in targets}
    results: dict[str, dict[str, Optional[float]]] = {}

    async with httpx.AsyncClient(headers=YAHOO_QUOTE_HEADERS, follow_redirects=True, timeout=20.0) as client:
        crumb = await _get_yahoo_crumb(client)
        if not crumb:
            logger.warning("fundamentals.yahoo_crumb_unavailable")
            return results

        yf_syms = list(by_yf.keys())
        for i in range(0, len(yf_syms), chunk_size):
            chunk = yf_syms[i:i + chunk_size]
            try:
                resp = await client.get(
                    "https://query1.finance.yahoo.com/v7/finance/quote",
                    params={"symbols": ",".join(chunk), "crumb": crumb},
                )
                if resp.status_code in (401, 403):
                    crumb = await _get_yahoo_crumb(client)
                    if crumb:
                        resp = await client.get(
                            "https://query1.finance.yahoo.com/v7/finance/quote",
                            params={"symbols": ",".join(chunk), "crumb": crumb},
                        )
                if resp.status_code != 200:
                    logger.warning("fundamentals.yahoo_chunk_failed", chunk_start=i, status=resp.status_code)
                    continue
                quotes = ((resp.json().get("quoteResponse") or {}).get("result")) or []
                for q in quotes:
                    yfs = q.get("symbol")
                    inst = by_yf.get(yfs)
                    if inst:
                        results[inst["symbol"]] = _parse_yahoo_quote_fundamentals(
                            q, inst["asset_type"], inst["exchange"]
                        )
            except Exception as e:
                logger.warning("fundamentals.yahoo_chunk_error", chunk_start=i, error=str(e))
            if i + chunk_size < len(yf_syms):
                await asyncio.sleep(0.4)
    return results


async def _fetch_nse_quote_fallback(
    missing_targets: list[dict[str, Any]],
) -> dict[str, dict[str, Optional[float]]]:
    """Tier 2: Official NSE quote-equity API fallback for equities missing market_cap_cr or pe_ratio."""
    nse_equities = [t for t in missing_targets if t["asset_type"] == "EQUITY" and t["exchange"] == "NSE"]
    if not nse_equities:
        return {}

    results: dict[str, dict[str, Optional[float]]] = {}
    client = await _create_nse_client()
    sem = asyncio.Semaphore(3)
    lock = asyncio.Lock()
    state = {"blocked_streak": 0, "refreshed": False, "aborted": False}

    async def fetch_one(inst: dict[str, Any]):
        if state["aborted"]:
            return
        sym = inst["symbol"]
        url = f"https://www.nseindia.com/api/quote-equity?symbol={url_quote(sym)}"
        async with sem:
            if state["aborted"]:
                return
            try:
                await asyncio.sleep(0.25)
                resp = await client.get(url)
                if resp.status_code in (401, 403):
                    async with lock:
                        if not state["refreshed"]:
                            state["refreshed"] = True
                            try:
                                await client.get("https://www.nseindia.com")
                            except Exception:
                                pass
                            resp = await client.get(url)
                if resp.status_code in (401, 403):
                    async with lock:
                        state["blocked_streak"] += 1
                        if state["blocked_streak"] >= 3 and not state["aborted"]:
                            state["aborted"] = True
                            logger.warning("fundamentals.nse_blocked", status=resp.status_code)
                    return
                if resp.status_code != 200:
                    return

                async with lock:
                    state["blocked_streak"] = 0

                payload = resp.json() or {}
                sec_info = payload.get("securityInfo") or {}
                price_info = payload.get("priceInfo") or {}
                metadata = payload.get("metadata") or {}

                issued = _safe_float(sec_info.get("issuedSize"))
                last_px = _safe_float(price_info.get("lastPrice")) or _safe_float(price_info.get("close"))
                mcap_cr = round((issued * last_px) / 1e7, 2) if issued and issued > 0 and last_px and last_px > 0 else None

                pe = _safe_float(metadata.get("pdSymbolPe"))
                pe_val = round(pe, 2) if pe is not None and 0 < pe <= 2000 else None

                if mcap_cr is not None or pe_val is not None:
                    results[sym] = {"market_cap_cr": mcap_cr, "pe_ratio": pe_val}
            except Exception:
                return

    try:
        await asyncio.gather(*(fetch_one(t) for t in nse_equities))
    finally:
        await client.aclose()
    return results


def _fetch_fast_info_mcap_sync(yf_symbol: str) -> Optional[float]:
    try:
        fi = yf.Ticker(yf_symbol).fast_info
        mcap = _safe_float(fi.get("market_cap")) if hasattr(fi, "get") else _safe_float(getattr(fi, "market_cap", None))
        if mcap and mcap > 0:
            return round(mcap / 1e7, 2)
    except Exception:
        pass
    return None


async def _fetch_fast_info_fallback(
    missing_targets: list[dict[str, Any]], max_calls: int = 50
) -> dict[str, dict[str, Optional[float]]]:
    """Tier 3: Gentle yfinance fast_info market_cap fallback for remaining equity stragglers."""
    equities = [t for t in missing_targets if t["asset_type"] == "EQUITY" and t["exchange"] in ("NSE", "BSE")][:max_calls]
    results: dict[str, dict[str, Optional[float]]] = {}
    for inst in equities:
        mcap_cr = await asyncio.to_thread(_fetch_fast_info_mcap_sync, inst["yf_symbol"])
        if mcap_cr is not None:
            results[inst["symbol"]] = {"market_cap_cr": mcap_cr}
        await asyncio.sleep(0.15)
    return results


async def _fetch_fundamentals_3tier(
    targets: list[dict[str, Any]],
) -> tuple[dict[str, dict[str, Optional[float]]], dict[str, int]]:
    """Run 3-tier fundamentals collection: Yahoo v7 batch -> NSE quote API -> yfinance fast_info."""
    merged: dict[str, dict[str, Optional[float]]] = {}
    stats = {"tier1_hits": 0, "tier2_hits": 0, "tier3_hits": 0}

    t1 = await _fetch_yahoo_quote_batch(targets, chunk_size=45)
    for sym, vals in t1.items():
        merged[sym] = dict(vals)
        if any(v is not None for v in vals.values()):
            stats["tier1_hits"] += 1

    def needs_tier2(sym: str, asset_type: str) -> bool:
        if asset_type != "EQUITY":
            return False
        cur = merged.get(sym) or {}
        return cur.get("market_cap_cr") is None or cur.get("pe_ratio") is None

    tier2_targets = [t for t in targets if needs_tier2(t["symbol"], t["asset_type"])]
    if tier2_targets:
        t2 = await _fetch_nse_quote_fallback(tier2_targets)
        for sym, vals in t2.items():
            cur = merged.setdefault(sym, {})
            updated = False
            for k, v in vals.items():
                if v is not None and cur.get(k) is None:
                    cur[k] = v
                    updated = True
            if updated:
                stats["tier2_hits"] += 1

    tier3_targets = [
        t for t in targets
        if t["asset_type"] == "EQUITY" and (merged.get(t["symbol"]) or {}).get("market_cap_cr") is None
    ]
    if tier3_targets:
        t3 = await _fetch_fast_info_fallback(tier3_targets, max_calls=50)
        for sym, vals in t3.items():
            cur = merged.setdefault(sym, {})
            if vals.get("market_cap_cr") is not None and cur.get("market_cap_cr") is None:
                cur["market_cap_cr"] = vals["market_cap_cr"]
                stats["tier3_hits"] += 1

    return merged, stats


async def _recompute_mtf_metrics(session: AsyncSession) -> int:
    """Recompute pct_of_mcap, days_to_cover fallback, and crowding_score across all MTF dates."""
    snap_res = await session.execute(
        select(MarketSnapshot.symbol, MarketSnapshot.market_cap_cr, MarketSnapshot.turnover_cr)
    )
    snap_map = {sym: (mcap, turn) for sym, mcap, turn in snap_res.all()}

    dates_res = await session.execute(
        select(MTFStockDaily.trade_date).distinct().order_by(MTFStockDaily.trade_date)
    )
    trade_dates = [r[0] for r in dates_res.all()]
    if not trade_dates:
        return 0

    def pct_ranks(vals: list[Optional[float]]) -> list[Optional[float]]:
        valid = sorted(v for v in vals if v is not None)
        if not valid:
            return [None] * len(vals)
        n = len(valid)
        return [
            (bisect.bisect_left(valid, v) / max(n - 1, 1) * 100.0) if v is not None else None
            for v in vals
        ]

    total_updated = 0
    for td in trade_dates:
        rows_res = await session.execute(select(MTFStockDaily).where(MTFStockDaily.trade_date == td))
        day_rows = rows_res.scalars().all()
        if not day_rows:
            continue

        updates: list[dict[str, Any]] = []
        for row in day_rows:
            mcap_cr, turnover_cr = snap_map.get(row.symbol, (None, None))
            pct_mcap = (
                round(float(row.mtf_book_cr) / float(mcap_cr) * 100.0, 3)
                if mcap_cr and mcap_cr > 0
                else row.pct_of_mcap
            )
            dtc = (
                row.days_to_cover
                if row.days_to_cover is not None
                else (
                    round(float(row.mtf_book_cr) / float(turnover_cr), 2)
                    if turnover_cr and turnover_cr > 0
                    else None
                )
            )
            updates.append({
                "symbol": row.symbol,
                "trade_date": td,
                "mtf_book_cr": row.mtf_book_cr,
                "pct_of_mcap": pct_mcap,
                "days_to_cover": dtc,
                "crowding_score": 0.0,
            })

        r_mcap = pct_ranks([u["pct_of_mcap"] for u in updates])
        r_dtc = pct_ranks([u["days_to_cover"] for u in updates])
        for idx, u in enumerate(updates):
            rm = r_mcap[idx]
            rd = r_dtc[idx]
            if rm is not None and rd is not None:
                u["crowding_score"] = round(0.5 * rm + 0.5 * rd, 1)
            elif rm is not None:
                u["crowding_score"] = round(rm, 1)
            elif rd is not None:
                u["crowding_score"] = round(rd, 1)
            else:
                u["crowding_score"] = 0.0

        for i in range(0, len(updates), 500):
            batch = updates[i:i + 500]
            stmt = pg_insert(MTFStockDaily).values(batch)
            stmt = stmt.on_conflict_do_update(
                index_elements=[MTFStockDaily.symbol, MTFStockDaily.trade_date],
                set_={
                    "pct_of_mcap": stmt.excluded.pct_of_mcap,
                    "days_to_cover": stmt.excluded.days_to_cover,
                    "crowding_score": stmt.excluded.crowding_score,
                },
            )
            await session.execute(stmt)
        total_updated += len(updates)

    await session.commit()
    return total_updated


def _canonical_daily_ts(ts_idx: Any) -> datetime:
    """Normalize any daily OHLCV bar timestamp to canonical 10:00 UTC (15:30 IST) so multiple feeds never duplicate a day."""
    ts_dt = ts_idx.to_pydatetime() if hasattr(ts_idx, "to_pydatetime") else ts_idx
    if ts_dt.tzinfo is None:
        ts_dt = ts_dt.replace(tzinfo=timezone.utc)
    else:
        ts_dt = ts_dt.astimezone(timezone.utc)
    if ts_dt.hour == 18 and ts_dt.minute == 30:
        d = (ts_dt + timedelta(hours=5, minutes=30)).date()
    else:
        d = ts_dt.date()
    return datetime(d.year, d.month, d.day, 10, 0, tzinfo=timezone.utc)


def _compute_snapshot_fields(
    symbol: str,
    df: pd.DataFrame,
    asset_type: str,
    exchange: str,
    fundamentals: Optional[dict[str, Optional[float]]] = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Convert an OHLCV DataFrame into price_bars rows and one precomputed market_snapshot dict."""
    bars_rows: list[dict[str, Any]] = []
    bars_for_ind: list[OHLCVBar] = []

    for ts_idx, row in df.iterrows():
        close = _safe_float(row.get("Close"))
        if close is None or close <= 0:
            continue
        open_p = _safe_float(row.get("Open")) or close
        high_p = _safe_float(row.get("High")) or close
        low_p = _safe_float(row.get("Low")) or close
        vol = _safe_int(row.get("Volume")) or 0

        ts_dt = _canonical_daily_ts(ts_idx)

        bars_rows.append({
            "symbol": symbol,
            "ts": ts_dt,
            "open": round(open_p, 4),
            "high": round(high_p, 4),
            "low": round(low_p, 4),
            "close": round(close, 4),
            "volume": max(vol, 0),
            "source": "yfinance",
        })
        bars_for_ind.append(OHLCVBar(
            symbol=symbol,
            ts=ts_dt,
            open=open_p,
            high=high_p,
            low=low_p,
            close=close,
            volume=max(vol, 0),
            source="yfinance",
        ))

    if not bars_for_ind:
        return [], {}

    closes = np.array([b.close for b in bars_for_ind], dtype=float)
    highs = np.array([b.high for b in bars_for_ind], dtype=float)
    lows = np.array([b.low for b in bars_for_ind], dtype=float)
    volumes = np.array([b.volume for b in bars_for_ind], dtype=float)

    latest = bars_for_ind[-1]
    prev = bars_for_ind[-2] if len(bars_for_ind) >= 2 else None

    def pct_ago(trading_days_back: int) -> Optional[float]:
        if len(closes) <= trading_days_back:
            return None
        base = closes[-1 - trading_days_back]
        if base <= 0:
            return None
        return round((latest.close - base) / base * 100.0, 2)

    # YTD return: compare against last close of previous calendar year (or first bar of current year)
    curr_year = latest.ts.astimezone(IST).year
    prev_year_bars = [b for b in bars_for_ind if b.ts.astimezone(IST).year < curr_year]
    if prev_year_bars:
        ytd_base = prev_year_bars[-1].close
    else:
        curr_year_bars = [b for b in bars_for_ind if b.ts.astimezone(IST).year == curr_year]
        ytd_base = curr_year_bars[0].close if curr_year_bars else None
    change_ytd = round((latest.close - ytd_base) / ytd_base * 100.0, 2) if ytd_base and ytd_base > 0 else None

    # Volume metrics
    vol_window = volumes[-31:-1] if len(volumes) > 1 else volumes
    avg_vol_30d = int(np.mean(vol_window)) if len(vol_window) > 0 else 0
    rel_vol = round(latest.volume / avg_vol_30d, 2) if avg_vol_30d > 0 else None
    is_inr_traded = exchange in ("NSE", "BSE") and asset_type in ("EQUITY", "ETF")
    turnover_cr = round((latest.close * latest.volume) / 1e7, 2) if is_inr_traded and latest.volume > 0 else None

    # 52W High / Low (252 trading sessions)
    w_highs = highs[-min(252, len(highs)):]
    w_lows = lows[-min(252, len(lows)):]
    w52_high = round(float(np.max(w_highs)), 2)
    w52_low = round(float(np.min(w_lows)), 2)
    if w52_high > w52_low:
        range_pos = round(max(0.0, min(100.0, (latest.close - w52_low) / (w52_high - w52_low) * 100.0)), 2)
    else:
        range_pos = 50.0

    ind = compute_indicators(bars_for_ind)
    fund = fundamentals or {}

    snapshot = {
        "symbol": symbol,
        "price": round(latest.close, 2),
        "prev_close": round(prev.close, 2) if prev else None,
        "open": round(latest.open, 2),
        "high": round(latest.high, 2),
        "low": round(latest.low, 2),
        "volume": latest.volume,
        "avg_vol_30d": avg_vol_30d,
        "rel_volume": rel_vol,
        "turnover_cr": turnover_cr,
        "market_cap_cr": fund.get("market_cap_cr"),
        "pe_ratio": fund.get("pe_ratio"),
        "pb_ratio": fund.get("pb_ratio"),
        "div_yield": fund.get("div_yield"),
        "change_1d_pct": pct_ago(1),
        "change_5d_pct": pct_ago(5),
        "change_1m_pct": pct_ago(21),
        "change_3m_pct": pct_ago(63),
        "change_ytd_pct": change_ytd,
        "change_1y_pct": pct_ago(252),
        "change_5y_pct": pct_ago(1260),
        "week_52_high": w52_high,
        "week_52_low": w52_low,
        "range_52w_pos": range_pos,
        "rsi_14": ind.rsi_14 if ind else None,
        "macd": ind.macd if ind else None,
        "macd_signal": ind.macd_signal if ind else None,
        "macd_hist": ind.macd_hist if ind else None,
        "bb_upper": ind.bb_upper if ind else None,
        "bb_middle": ind.bb_middle if ind else None,
        "bb_lower": ind.bb_lower if ind else None,
        "volume_zscore": ind.volume_zscore if ind else None,
        "sparkline_30d": [round(float(c), 2) for c in closes[-30:]],
        "data_as_of": latest.ts,
        "updated_at": datetime.now(timezone.utc),
    }
    return bars_rows, snapshot


async def _upsert_instruments(session: AsyncSession, rows: list[dict[str, Any]]):
    if not rows:
        return
    now = datetime.now(timezone.utc)
    for row in rows:
        row.setdefault("updated_at", now)
    for i in range(0, len(rows), 200):
        batch = rows[i:i + 200]
        stmt = pg_insert(Instrument).values(batch)
        stmt = stmt.on_conflict_do_update(
            index_elements=[Instrument.symbol],
            set_={
                "name": stmt.excluded.name,
                "exchange": stmt.excluded.exchange,
                "asset_type": stmt.excluded.asset_type,
                "yf_symbol": stmt.excluded.yf_symbol,
                "isin": stmt.excluded.isin,
                "sector": stmt.excluded.sector,
                "industry": stmt.excluded.industry,
                "etf_category": stmt.excluded.etf_category,
                "expense_ratio": stmt.excluded.expense_ratio,
                "aum_cr": stmt.excluded.aum_cr,
                "is_nifty50": stmt.excluded.is_nifty50,
                "is_nifty500": stmt.excluded.is_nifty500,
                "is_fno": stmt.excluded.is_fno,
                "active": stmt.excluded.active,
                "updated_at": stmt.excluded.updated_at,
            },
        )
        await session.execute(stmt)
    await session.commit()


async def _upsert_price_bars(session: AsyncSession, rows: list[dict[str, Any]]):
    if not rows:
        return
    # Deduplicate on (symbol, ts) before batching
    dedup: dict[tuple[str, datetime], dict[str, Any]] = {}
    for r in rows:
        dedup[(r["symbol"], r["ts"])] = r
    clean_rows = list(dedup.values())

    for i in range(0, len(clean_rows), 1000):
        batch = clean_rows[i:i + 1000]
        stmt = pg_insert(PriceBar).values(batch)
        stmt = stmt.on_conflict_do_update(
            index_elements=[PriceBar.symbol, PriceBar.ts],
            set_={
                "open": stmt.excluded.open,
                "high": stmt.excluded.high,
                "low": stmt.excluded.low,
                "close": stmt.excluded.close,
                "volume": stmt.excluded.volume,
                "source": stmt.excluded.source,
            },
        )
        await session.execute(stmt)
    await session.commit()


async def _upsert_snapshots(session: AsyncSession, rows: list[dict[str, Any]]):
    if not rows:
        return
    for i in range(0, len(rows), 200):
        batch = rows[i:i + 200]
        stmt = pg_insert(MarketSnapshot).values(batch)
        update_cols = {
            c.name: getattr(stmt.excluded, c.name)
            for c in MarketSnapshot.__table__.columns
            if c.name != "symbol"
        }
        stmt = stmt.on_conflict_do_update(
            index_elements=[MarketSnapshot.symbol],
            set_=update_cols,
        )
        await session.execute(stmt)
    await session.commit()


async def _invalidate_market_cache():
    try:
        redis = await get_redis()
        keys = []
        for pattern in ("cache:markets:*", "markets:*"):
            async for key in redis.scan_iter(pattern):
                keys.append(key)
        if keys:
            await redis.delete(*keys)
            logger.info("cache.invalidated", keys_deleted=len(keys))
    except Exception as e:
        logger.warning("cache.invalidate_failed", error=str(e))
    finally:
        await close_redis()


async def _cleanup_legacy_rows(session: AsyncSession) -> None:
    """Remove obsolete non-catalog symbols (e.g., AAPL, NIFTYMID100) from price_bars/indicators/instruments."""
    from app.models.market import Indicator
    await session.execute(delete(Instrument).where(Instrument.symbol == "NIFTYMID100"))
    valid_syms = select(Instrument.symbol)
    await session.execute(delete(PriceBar).where(~PriceBar.symbol.in_(valid_syms)))
    await session.execute(delete(Indicator).where(~Indicator.symbol.in_(valid_syms)))
    await session.commit()


async def run_seed(session_factory: async_sessionmaker[AsyncSession], limit: Optional[int]):
    """
    Upsert universe, download 2Y OHLCV in rate-limit-safe chunks FIRST,
    populate price_bars & market_snapshots, then gently backfill missing fundamentals.
    """
    universe = await build_india_universe()
    async with session_factory() as db:
        await _upsert_instruments(db, universe)
        await _cleanup_legacy_rows(db)
        snap_res = await db.execute(select(MarketSnapshot))
        existing_snaps = {s.symbol: s for s in snap_res.scalars().all()}

    targets = _prioritize_instruments(universe, limit)
    logger.info("sync.seed_start", total_universe=len(universe), targets=len(targets))

    all_snapshots: list[dict[str, Any]] = []
    skipped_symbols: list[str] = []
    total_bars = 0

    chunk_size = 50
    yf_rate_limited = False
    for i in range(0, len(targets), chunk_size):
        chunk = targets[i:i + chunk_size]
        yf_syms = [c["yf_symbol"] for c in chunk]

        raw_df = pd.DataFrame()
        fallback_dfs: dict[str, pd.DataFrame] = {}

        if not yf_rate_limited:
            try:
                raw_df = await asyncio.to_thread(_download_chunk_sync, yf_syms, "2y", "1d")
            except Exception as e:
                logger.warning("sync.seed_yf_chunk_error", chunk_start=i, error=str(e))
            if raw_df is None or raw_df.empty:
                yf_rate_limited = True
                logger.info("sync.seed_switching_to_chart_api", chunk_start=i)

        if raw_df is None or raw_df.empty:
            fallback_dfs = await _fetch_chart_fallback_batch(yf_syms, period="2y", interval="1d")

        if (raw_df is None or raw_df.empty) and not fallback_dfs:
            logger.error("sync.seed_chunk_failed", chunk_start=i)
            skipped_symbols.extend(c["symbol"] for c in chunk)
            continue

        chunk_bars: list[dict[str, Any]] = []
        chunk_snapshots: list[dict[str, Any]] = []

        for inst in chunk:
            try:
                df = (
                    fallback_dfs.get(inst["yf_symbol"], pd.DataFrame())
                    if fallback_dfs
                    else _extract_ticker_df(raw_df, inst["yf_symbol"], len(chunk))
                )
                if df.empty and not fallback_dfs:
                    # Single-ticker fallback if yf.download missed one symbol in chunk
                    single = await _fetch_chart_fallback_batch([inst["yf_symbol"]], period="2y", interval="1d")
                    df = single.get(inst["yf_symbol"], pd.DataFrame())
                if df.empty:
                    skipped_symbols.append(inst["symbol"])
                    logger.warning("sync.seed_symbol_empty", symbol=inst["symbol"], yf_symbol=inst["yf_symbol"])
                    continue
                old = existing_snaps.get(inst["symbol"])
                preserved_fund = {
                    "market_cap_cr": old.market_cap_cr if old else None,
                    "pe_ratio": old.pe_ratio if old else None,
                    "pb_ratio": old.pb_ratio if old else None,
                    "div_yield": old.div_yield if old else None,
                }
                bars_rows, snap = _compute_snapshot_fields(
                    symbol=inst["symbol"],
                    df=df,
                    asset_type=inst["asset_type"],
                    exchange=inst["exchange"],
                    fundamentals=preserved_fund,
                )
                chunk_bars.extend(bars_rows)
                if snap:
                    chunk_snapshots.append(snap)
            except Exception as e:
                skipped_symbols.append(inst["symbol"])
                logger.warning("sync.seed_symbol_failed", symbol=inst["symbol"], error=str(e))

        async with session_factory() as db:
            await _upsert_price_bars(db, chunk_bars)
            await _upsert_snapshots(db, chunk_snapshots)

        total_bars += len(chunk_bars)
        all_snapshots.extend(chunk_snapshots)
        logger.info("sync.seed_chunk_done", processed=min(i + chunk_size, len(targets)), bars=len(chunk_bars), snapshots=len(chunk_snapshots))
        if i + chunk_size < len(targets):
            await asyncio.sleep(1.5)

    # Batch 3-tier fundamentals backfill AFTER all OHLCV + technical snapshots are committed
    await run_fundamentals(session_factory, limit=limit, only_missing=False)

    logger.info(
        "sync.seed_complete",
        instruments=len(universe),
        bars_upserted=total_bars,
        snapshots=len(all_snapshots),
        skipped_count=len(skipped_symbols),
        skipped_symbols=skipped_symbols[:20],
    )


async def run_fundamentals(
    session_factory: async_sessionmaker[AsyncSession],
    limit: Optional[int] = None,
    only_missing: bool = False,
):
    """Populate Market Cap, P/E, P/B, Div Yield (and ETF AUM) via 3-tier batch pipeline, then recompute MTF metrics."""
    t0 = time.monotonic()
    async with session_factory() as db:
        res = await db.execute(
            select(Instrument, MarketSnapshot)
            .outerjoin(MarketSnapshot, MarketSnapshot.symbol == Instrument.symbol)
            .where(Instrument.active == True, Instrument.asset_type.in_(("EQUITY", "ETF")))
        )
        rows = res.all()

    targets: list[dict[str, Any]] = []
    snap_symbols: set[str] = set()
    for inst, snap in rows:
        if snap is not None:
            snap_symbols.add(inst.symbol)
        if only_missing and inst.asset_type == "EQUITY":
            if snap is not None and snap.market_cap_cr is not None and snap.pe_ratio is not None:
                continue
        elif only_missing and inst.asset_type == "ETF":
            if inst.aum_cr is not None:
                continue
        targets.append({
            "symbol": inst.symbol,
            "yf_symbol": inst.yf_symbol,
            "asset_type": inst.asset_type,
            "exchange": inst.exchange,
            "is_nifty50": inst.is_nifty50,
        })

    targets = _prioritize_instruments(targets, limit)
    if not targets:
        logger.info("fundamentals.nothing_to_update", only_missing=only_missing)
        return

    logger.info("fundamentals.start", targets=len(targets), only_missing=only_missing)
    fetched, tier_stats = await _fetch_fundamentals_3tier(targets)

    now = datetime.now(timezone.utc)
    snapshots_updated = 0
    etf_aum_updated = 0

    async with session_factory() as db:
        for inst in targets:
            sym = inst["symbol"]
            vals = fetched.get(sym)
            if not vals:
                continue

            if inst["asset_type"] == "EQUITY" and sym in snap_symbols:
                # Update only non-None fields so existing good metrics are never overwritten with NULL
                update_vals = {
                    k: vals[k]
                    for k in ("market_cap_cr", "pe_ratio", "pb_ratio", "div_yield")
                    if vals.get(k) is not None
                }
                if update_vals:
                    update_vals["updated_at"] = now
                    await db.execute(
                        update(MarketSnapshot)
                        .where(MarketSnapshot.symbol == sym)
                        .values(**update_vals)
                    )
                    snapshots_updated += 1
            elif inst["asset_type"] == "ETF" and vals.get("aum_cr") is not None:
                await db.execute(
                    update(Instrument)
                    .where(Instrument.symbol == sym)
                    .values(aum_cr=vals["aum_cr"], updated_at=now)
                )
                etf_aum_updated += 1

        await db.commit()
        mtf_rows = await _recompute_mtf_metrics(db)

    await _invalidate_market_cache()
    elapsed = round(time.monotonic() - t0, 2)
    logger.info(
        "fundamentals.complete",
        elapsed_s=elapsed,
        targets=len(targets),
        snapshots_updated=snapshots_updated,
        etf_aum_updated=etf_aum_updated,
        mtf_rows_recomputed=mtf_rows,
        **tier_stats,
    )


async def run_intraday(session_factory: async_sessionmaker[AsyncSession], limit: Optional[int]):
    """Refresh live/latest prices, 1D %, volume, turnover, and data_as_of in market_snapshots."""
    async with session_factory() as db:
        res = await db.execute(select(Instrument).where(Instrument.active == True))
        db_instruments = res.scalars().all()

    if not db_instruments:
        logger.warning("sync.intraday_no_instruments")
        return

    targets = [
        {
            "symbol": i.symbol,
            "yf_symbol": i.yf_symbol,
            "asset_type": i.asset_type,
            "exchange": i.exchange,
            "is_nifty50": i.is_nifty50,
        }
        for i in db_instruments
    ]
    targets = _prioritize_instruments(targets, limit)

    async with session_factory() as db:
        snap_res = await db.execute(select(MarketSnapshot))
        existing_snaps = {s.symbol: s for s in snap_res.scalars().all()}

    updated_rows: list[dict[str, Any]] = []
    for i in range(0, len(targets), 40):
        chunk = targets[i:i + 40]
        yf_syms = [c["yf_symbol"] for c in chunk]
        try:
            raw_df = await asyncio.to_thread(_download_chunk_sync, yf_syms, "5d", "1d")
        except Exception as e:
            logger.error("sync.intraday_chunk_failed", chunk_start=i, error=str(e))
            continue

        for inst in chunk:
            df = _extract_ticker_df(raw_df, inst["yf_symbol"], len(chunk))
            if df.empty:
                continue
            latest_row = df.iloc[-1]
            close = _safe_float(latest_row.get("Close"))
            if close is None or close <= 0:
                continue
            prev_close = _safe_float(df.iloc[-2].get("Close")) if len(df) >= 2 else None
            vol = _safe_int(latest_row.get("Volume")) or 0
            ts_idx = df.index[-1]
            ts_dt = ts_idx.to_pydatetime() if hasattr(ts_idx, "to_pydatetime") else ts_idx
            ts_dt = ts_dt.replace(tzinfo=timezone.utc) if ts_dt.tzinfo is None else ts_dt.astimezone(timezone.utc)

            existing = existing_snaps.get(inst["symbol"])
            avg_vol = existing.avg_vol_30d if existing else None
            rel_vol = round(vol / avg_vol, 2) if avg_vol and avg_vol > 0 else (existing.rel_volume if existing else None)
            is_inr_traded = inst["exchange"] in ("NSE", "BSE") and inst["asset_type"] in ("EQUITY", "ETF")
            turnover_cr = round((close * vol) / 1e7, 2) if is_inr_traded and vol > 0 else None
            change_1d = round((close - prev_close) / prev_close * 100.0, 2) if prev_close and prev_close > 0 else (existing.change_1d_pct if existing else None)

            row_dict = {
                c.name: getattr(existing, c.name)
                for c in MarketSnapshot.__table__.columns
                if existing is not None
            }
            row_dict.update({
                "symbol": inst["symbol"],
                "price": round(close, 2),
                "prev_close": round(prev_close, 2) if prev_close else row_dict.get("prev_close"),
                "open": round(_safe_float(latest_row.get("Open")) or close, 2),
                "high": round(_safe_float(latest_row.get("High")) or close, 2),
                "low": round(_safe_float(latest_row.get("Low")) or close, 2),
                "volume": vol,
                "rel_volume": rel_vol,
                "turnover_cr": turnover_cr,
                "change_1d_pct": change_1d,
                "data_as_of": ts_dt,
                "updated_at": datetime.now(timezone.utc),
            })
            updated_rows.append(row_dict)

    async with session_factory() as db:
        await _upsert_snapshots(db, updated_rows)

    await _invalidate_market_cache()
    logger.info("sync.intraday_complete", snapshots_updated=len(updated_rows))


async def _create_nse_client() -> httpx.AsyncClient:
    client = httpx.AsyncClient(timeout=20.0, headers=NSE_HEADERS, follow_redirects=True)
    try:
        await client.get("https://www.nseindia.com")
    except Exception as e:
        logger.warning("nse.cookie_warmup_failed", error=str(e))
    return client


async def _try_fetch_nse_bhavcopy(client: httpx.AsyncClient) -> Optional[tuple[date, list[dict[str, str]]]]:
    today_ist = datetime.now(IST).date()
    for offset in range(5):
        dt = today_ist - timedelta(days=offset)
        if dt.weekday() >= 5:
            continue
        ymd = dt.strftime("%Y%m%d")
        url = f"https://nsearchives.nseindia.com/content/cm/BhavCopy_NSE_CM_0_0_0_{ymd}_F_0000.csv.zip"
        try:
            resp = await client.get(url)
            if resp.status_code == 200 and resp.content:
                with zipfile.ZipFile(io.BytesIO(resp.content)) as zf:
                    csv_name = next((n for n in zf.namelist() if n.lower().endswith(".csv")), None)
                    if csv_name:
                        text = zf.read(csv_name).decode("utf-8", errors="ignore")
                        rows = list(csv.DictReader(io.StringIO(text)))
                        if rows:
                            logger.info("nse.bhavcopy_fetched", trade_date=dt.isoformat(), rows=len(rows))
                            return dt, rows
            else:
                logger.info("nse.bhavcopy_unavailable", trade_date=dt.isoformat(), status=resp.status_code)
        except Exception as e:
            logger.warning("nse.bhavcopy_error", trade_date=dt.isoformat(), error=str(e))
    return None


async def run_eod(session_factory: async_sessionmaker[AsyncSession], limit: Optional[int]):
    """Run daily EOD sync via official NSE Bhavcopy with graceful yfinance fallback."""
    async with session_factory() as db:
        res = await db.execute(select(Instrument).where(Instrument.active == True))
        instruments = res.scalars().all()

    if not instruments:
        await run_seed(session_factory, limit)
        return

    inst_map = {i.symbol: i for i in instruments}
    bhav_bars: list[dict[str, Any]] = []

    client = await _create_nse_client()
    try:
        bhav = await _try_fetch_nse_bhavcopy(client)
        if bhav:
            trade_dt, rows = bhav
            bar_ts = datetime(trade_dt.year, trade_dt.month, trade_dt.day, 10, 0, tzinfo=timezone.utc)
            for r in rows:
                sym = (r.get("TckrSymb") or "").strip().upper()
                series = (r.get("SctySrs") or "").strip().upper()
                if sym in inst_map and series in ("EQ", "ETF", "BE", ""):
                    close = _safe_float(r.get("ClsPric"))
                    if close is None or close <= 0:
                        continue
                    bhav_bars.append({
                        "symbol": sym,
                        "ts": bar_ts,
                        "open": round(_safe_float(r.get("OpnPric")) or close, 4),
                        "high": round(_safe_float(r.get("HghPric")) or close, 4),
                        "low": round(_safe_float(r.get("LwPric")) or close, 4),
                        "close": round(close, 4),
                        "volume": _safe_int(r.get("TtlTradgVol")) or 0,
                        "source": "nse_bhavcopy",
                    })
    finally:
        await client.aclose()

    if bhav_bars:
        async with session_factory() as db:
            await _upsert_price_bars(db, bhav_bars)
        logger.info("sync.eod_bhavcopy_upserted", bars=len(bhav_bars))
    else:
        logger.warning("sync.eod_bhavcopy_fallback", reason="NSE Bhavcopy blocked or unavailable; using yfinance batch")

    # Always refresh non-NSE instruments (indices, macro) + recompute 2Y indicators/snapshots via yfinance batch
    targets = _prioritize_instruments(
        [
            {
                "symbol": i.symbol,
                "yf_symbol": i.yf_symbol,
                "asset_type": i.asset_type,
                "exchange": i.exchange,
                "is_nifty50": i.is_nifty50,
            }
            for i in instruments
        ],
        limit,
    )

    yf_bars: list[dict[str, Any]] = []
    for i in range(0, len(targets), 40):
        chunk = targets[i:i + 40]
        try:
            raw_df = await asyncio.to_thread(_download_chunk_sync, [c["yf_symbol"] for c in chunk], "1mo", "1d")
        except Exception as e:
            logger.error("sync.eod_yf_chunk_failed", error=str(e))
            continue

        bhav_syms = {b["symbol"] for b in bhav_bars}
        for inst in chunk:
            if inst["symbol"] in bhav_syms:
                continue
            df = _extract_ticker_df(raw_df, inst["yf_symbol"], len(chunk))
            if df.empty:
                continue
            rows, _ = _compute_snapshot_fields(inst["symbol"], df, inst["asset_type"], inst["exchange"])
            yf_bars.extend(rows)

    async with session_factory() as db:
        await _upsert_price_bars(db, yf_bars)

        # Recompute full snapshots from Postgres price_bars (keeps 52W, 1Y, RSI, MACD exact)
        snap_res = await db.execute(select(MarketSnapshot))
        old_snaps = {s.symbol: s for s in snap_res.scalars().all()}

        new_snaps: list[dict[str, Any]] = []
        for inst in targets:
            sym = inst["symbol"]
            bars_res = await db.execute(
                select(PriceBar).where(PriceBar.symbol == sym).order_by(PriceBar.ts.asc())
            )
            bars = bars_res.scalars().all()
            if not bars:
                continue
            df = pd.DataFrame(
                [
                    {
                        "Open": float(b.open or b.close),
                        "High": float(b.high or b.close),
                        "Low": float(b.low or b.close),
                        "Close": float(b.close),
                        "Volume": int(b.volume or 0),
                    }
                    for b in bars
                ],
                index=pd.DatetimeIndex([b.ts for b in bars]),
            )
            old = old_snaps.get(sym)
            fund = {
                "market_cap_cr": old.market_cap_cr if old else None,
                "pe_ratio": old.pe_ratio if old else None,
                "pb_ratio": old.pb_ratio if old else None,
                "div_yield": old.div_yield if old else None,
            }
            _, snap = _compute_snapshot_fields(sym, df, inst["asset_type"], inst["exchange"], fund)
            if snap:
                new_snaps.append(snap)

        await _upsert_snapshots(db, new_snaps)

    await _invalidate_market_cache()
    logger.info("sync.eod_complete", bhavcopy_bars=len(bhav_bars), yf_bars=len(yf_bars))


def _parse_mtf_csv(text: str) -> tuple[dict[str, Optional[float]], list[dict[str, Any]]]:
    """
    Parse official NSE mrg_trading_DDMMYYYY.csv format:
    - Top summary block: rows 1..4 (Rs. In Lakhs) for total beginning, fresh, liquidated, end-of-day.
    - Stock table: Symbol, Name, Qty Fin by all the members, Amt Fin by all the members(Rs. In Lakhs).
    Returns (summary_dict, per_stock_rows).
    """
    lines = [ln for ln in text.splitlines() if ln.strip()]
    summary: dict[str, Optional[float]] = {
        "total_book_cr": None,
        "fresh_buy_cr": None,
        "liquidated_cr": None,
        "net_flow_cr": None,
    }

    # Parse top summary block
    for ln in lines[:20]:
        parts = [p.strip() for p in next(csv.reader([ln]))]
        if len(parts) < 3:
            continue
        label = parts[1].lower()
        val_lakhs = _safe_float(parts[2].replace(",", ""))
        if val_lakhs is None:
            continue
        val_cr = round(val_lakhs / 100.0, 2)
        if "fresh exposure" in label:
            summary["fresh_buy_cr"] = val_cr
        elif "liquidated" in label:
            summary["liquidated_cr"] = val_cr
        elif "net scripwise outstanding" in label or "end of the day" in label:
            summary["total_book_cr"] = val_cr

    if summary["fresh_buy_cr"] is not None and summary["liquidated_cr"] is not None:
        summary["net_flow_cr"] = round(summary["fresh_buy_cr"] - summary["liquidated_cr"], 2)

    # Locate stock table header
    header_idx = None
    for idx, ln in enumerate(lines[:30]):
        low = ln.lower()
        if "symbol" in low and ("amt" in low or "qty" in low):
            header_idx = idx
            break
    if header_idx is None:
        return summary, []

    reader = csv.DictReader(io.StringIO("\n".join(lines[header_idx:])))
    stocks_agg: dict[str, float] = {}

    for raw in reader:
        row = {k.strip().lower(): (v.strip() if isinstance(v, str) else "") for k, v in raw.items() if k}
        sym = (row.get("symbol") or row.get("scrip symbol") or row.get("tckrsymb") or "").upper()
        if not sym or sym in ("TOTAL", "GRAND TOTAL") or sym.startswith("DISCLAIMER"):
            continue

        amt_cr: Optional[float] = None
        for k, v in row.items():
            if "qty" in k or "quantity" in k or "no.of" in k:
                continue
            if "amt" in k or "val" in k or "lakh" in k:
                val = _safe_float(v.replace(",", ""))
                if val is not None:
                    amt_cr = round(val / 100.0, 4)
                    break

        if amt_cr is not None:
            stocks_agg[sym] = round(stocks_agg.get(sym, 0.0) + amt_cr, 4)

    stocks = [{"symbol": sym, "mtf_book_cr": book_cr} for sym, book_cr in stocks_agg.items()]
    if summary["total_book_cr"] is None and stocks:
        summary["total_book_cr"] = round(sum(s["mtf_book_cr"] for s in stocks), 2)
    return summary, stocks


async def run_mtf(session_factory: async_sessionmaker[AsyncSession], days: int = 7):
    """
    Fetch official NSE daily MTF disclosure zips for the last `days` calendar days (oldest -> newest).
    Exits cleanly WITHOUT fabricating fake numbers if NSE blocks or returns non-200.
    """
    client = await _create_nse_client()
    today_ist = datetime.now(IST).date()
    downloaded: list[tuple[date, dict[str, Optional[float]], list[dict[str, Any]]]] = []
    last_status: Optional[int] = None

    try:
        candidate_dates = [
            today_ist - timedelta(days=offset)
            for offset in range(max(days, 1), -1, -1)
            if (today_ist - timedelta(days=offset)).weekday() < 5
        ]
        for dt in candidate_dates:
            ddmmyy = dt.strftime("%d%m%y")
            url = f"https://nsearchives.nseindia.com/content/equities/mrg_trading_{ddmmyy}.zip"
            try:
                resp = await client.get(url)
                last_status = resp.status_code
                if resp.status_code == 200 and resp.content:
                    with zipfile.ZipFile(io.BytesIO(resp.content)) as zf:
                        csv_name = next((n for n in zf.namelist() if n.lower().endswith(".csv")), None)
                        if csv_name:
                            text = zf.read(csv_name).decode("utf-8", errors="ignore")
                            summary, rows = _parse_mtf_csv(text)
                            if rows and summary.get("total_book_cr") is not None:
                                downloaded.append((dt, summary, rows))
                else:
                    logger.info("mtf.nse_unavailable", trade_date=dt.isoformat(), status=resp.status_code)
            except Exception as e:
                logger.warning("mtf.nse_fetch_error", trade_date=dt.isoformat(), error=str(e))
    finally:
        await client.aclose()

    if not downloaded:
        logger.warning("mtf.sync_skipped_no_data", last_http_status=last_status)
        return

    async with session_factory() as db:
        snap_res = await db.execute(select(MarketSnapshot))
        snaps = {s.symbol: s for s in snap_res.scalars().all()}

        for fetched_date, summary, parsed_rows in downloaded:
            hist_cutoff = fetched_date - timedelta(days=45)
            hist_res = await db.execute(
                select(
                    MTFStockDaily.symbol,
                    MTFStockDaily.trade_date,
                    MTFStockDaily.mtf_book_cr,
                    MTFStockDaily.change_1d_cr,
                )
                .where(MTFStockDaily.trade_date >= hist_cutoff, MTFStockDaily.trade_date < fetched_date)
                .order_by(desc(MTFStockDaily.trade_date))
            )
            hist_books_by_sym: dict[str, list[float]] = {}
            hist_deltas_by_sym: dict[str, list[float]] = {}
            for sym, _td, book, delta in hist_res.all():
                hist_books_by_sym.setdefault(sym, []).append(float(book))
                if delta is not None:
                    hist_deltas_by_sym.setdefault(sym, []).append(float(delta))

            enriched: list[dict[str, Any]] = []
            for r in parsed_rows:
                sym = r["symbol"]
                snap = snaps.get(sym)
                mcap_cr = snap.market_cap_cr if snap and snap.market_cap_cr else None
                turnover_cr = snap.turnover_cr if snap and snap.turnover_cr else None

                pct_of_mcap = round(r["mtf_book_cr"] / mcap_cr * 100.0, 3) if mcap_cr and mcap_cr > 0 else None
                days_to_cover = round(r["mtf_book_cr"] / turnover_cr, 2) if turnover_cr and turnover_cr > 0 else None

                hist_books = hist_books_by_sym.get(sym, [])
                prev_book = hist_books[0] if hist_books else None
                chg_cr = round(r["mtf_book_cr"] - prev_book, 4) if prev_book is not None else None
                chg_pct = round(chg_cr / prev_book * 100.0, 2) if prev_book and prev_book > 0 and chg_cr is not None else None

                # 20-trading-day rolling z-score of daily book delta (when >= 5 prior days exist)
                hist_deltas = hist_deltas_by_sym.get(sym, [])[:20]
                zscore_20d: Optional[float] = None
                if chg_cr is not None and len(hist_deltas) >= 5:
                    arr = np.array(hist_deltas, dtype=float)
                    std = float(np.std(arr, ddof=1))
                    if std > 0:
                        zscore_20d = round((chg_cr - float(np.mean(arr))) / std, 2)

                enriched.append({
                    "symbol": sym,
                    "trade_date": fetched_date,
                    "mtf_book_cr": r["mtf_book_cr"],
                    "fresh_buy_cr": None,
                    "liquidated_cr": None,
                    "net_flow_cr": chg_cr,
                    "change_1d_cr": chg_cr,
                    "change_1d_pct": chg_pct,
                    "zscore_20d": zscore_20d,
                    "pct_of_mcap": pct_of_mcap,
                    "days_to_cover": days_to_cover,
                    "crowding_score": None,
                })

            def pct_ranks(vals: list[Optional[float]]) -> list[Optional[float]]:
                valid = sorted(v for v in vals if v is not None)
                if not valid:
                    return [None] * len(vals)
                n = len(valid)
                import bisect
                return [
                    (bisect.bisect_left(valid, v) / max(n - 1, 1) * 100.0) if v is not None else None
                    for v in vals
                ]

            r_mcap = pct_ranks([e["pct_of_mcap"] for e in enriched])
            r_dtc = pct_ranks([e["days_to_cover"] for e in enriched])

            for idx, e in enumerate(enriched):
                rm = r_mcap[idx]
                rd = r_dtc[idx]
                if rm is not None and rd is not None:
                    e["crowding_score"] = round(0.5 * rm + 0.5 * rd, 1)
                elif rm is not None:
                    e["crowding_score"] = round(rm, 1)
                elif rd is not None:
                    e["crowding_score"] = round(rd, 1)
                else:
                    e["crowding_score"] = 0.0

            summary_stmt = pg_insert(MTFDailySummary).values({
                "trade_date": fetched_date,
                "total_book_cr": summary["total_book_cr"],
                "nse_book_cr": summary["total_book_cr"],
                "bse_book_cr": None,
                "fresh_buy_cr": summary["fresh_buy_cr"],
                "liquidated_cr": summary["liquidated_cr"],
                "net_flow_cr": summary["net_flow_cr"],
                "securities_count": len(enriched),
                "source": "nse_mtf_csv",
                "updated_at": datetime.now(timezone.utc),
            })
            summary_stmt = summary_stmt.on_conflict_do_update(
                index_elements=[MTFDailySummary.trade_date],
                set_={
                    "total_book_cr": summary_stmt.excluded.total_book_cr,
                    "nse_book_cr": summary_stmt.excluded.nse_book_cr,
                    "fresh_buy_cr": summary_stmt.excluded.fresh_buy_cr,
                    "liquidated_cr": summary_stmt.excluded.liquidated_cr,
                    "net_flow_cr": summary_stmt.excluded.net_flow_cr,
                    "securities_count": summary_stmt.excluded.securities_count,
                    "source": summary_stmt.excluded.source,
                    "updated_at": summary_stmt.excluded.updated_at,
                },
            )
            await db.execute(summary_stmt)

            for i in range(0, len(enriched), 500):
                batch = enriched[i:i + 500]
                stk_stmt = pg_insert(MTFStockDaily).values(batch)
                stk_stmt = stk_stmt.on_conflict_do_update(
                    index_elements=[MTFStockDaily.symbol, MTFStockDaily.trade_date],
                    set_={
                        c.name: getattr(stk_stmt.excluded, c.name)
                        for c in MTFStockDaily.__table__.columns
                        if c.name not in ("symbol", "trade_date")
                    },
                )
                await db.execute(stk_stmt)

            await db.commit()
            logger.info(
                "mtf.day_synced",
                trade_date=fetched_date.isoformat(),
                total_book_cr=summary["total_book_cr"],
                securities=len(enriched),
            )

    await _invalidate_market_cache()
    logger.info("mtf.sync_complete", days_synced=len(downloaded))


async def _main_async(mode: str, limit: Optional[int], days: int, only_missing: bool):
    engine = create_async_engine(ASYNC_DATABASE_URL, poolclass=NullPool, connect_args=DB_CONNECT_ARGS)
    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    try:
        if mode == "seed":
            await run_seed(session_factory, limit)
        elif mode == "intraday":
            await run_intraday(session_factory, limit)
        elif mode == "eod":
            await run_eod(session_factory, limit)
        elif mode == "mtf":
            await run_mtf(session_factory, days=days)
        elif mode == "fundamentals":
            await run_fundamentals(session_factory, limit=limit, only_missing=only_missing)
    finally:
        await engine.dispose()


def main():
    parser = argparse.ArgumentParser(description="MarketPulse India market synchronization CLI")
    parser.add_argument("--mode", choices=["seed", "intraday", "eod", "mtf", "fundamentals"], required=True)
    parser.add_argument("--limit", type=int, default=None, help="Limit number of instruments to process")
    parser.add_argument("--days", type=int, default=7, help="Calendar days lookback for MTF mode")
    parser.add_argument("--only-missing", action="store_true", help="Only fetch missing market_cap_cr/pe_ratio in fundamentals mode")
    args = parser.parse_args()
    asyncio.run(_main_async(args.mode, args.limit, args.days, args.only_missing))


if __name__ == "__main__":
    main()
