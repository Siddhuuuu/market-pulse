from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, delete
from pydantic import BaseModel
from typing import Optional
import structlog

from app.db.session import get_db
from app.db.redis import get_redis
from app.models.user import User
from app.models.market import WatchlistItem, PriceBar, Indicator
from app.api.deps import get_current_user
from app.services.scheduler import scheduler
from app.providers.chain import build_provider_chain
from app.core.config import settings

logger = structlog.get_logger()
router = APIRouter(tags=["watchlist"])


class WatchlistItemResponse(BaseModel):
    symbol: str
    company_name: Optional[str] = None
    price: Optional[float] = None
    change_pct: Optional[float] = None
    volume: Optional[int] = None
    source: Optional[str] = None
    indicators: Optional[dict] = None


class SnapshotResponse(BaseModel):
    symbol: str
    price: float
    open: float
    high: float
    low: float
    close: float
    volume: int
    source: str
    ts: str
    indicators: Optional[dict] = None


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
        # Get latest bar from DB
        bar_result = await db.execute(
            select(PriceBar).where(PriceBar.symbol == symbol)
            .order_by(PriceBar.ts.desc()).limit(1)
        )
        bar = bar_result.scalar_one_or_none()

        # Get prev bar for change %
        prev_result = await db.execute(
            select(PriceBar).where(PriceBar.symbol == symbol)
            .order_by(PriceBar.ts.desc()).offset(1).limit(1)
        )
        prev_bar = prev_result.scalar_one_or_none()

        # Get indicators from cache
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

    # Update scheduler priority
    await scheduler.add_ticker(symbol, watcher_count=1)

    # Seed initial data if none exists
    bar_result = await db.execute(
        select(PriceBar).where(PriceBar.symbol == symbol).limit(1)
    )
    if not bar_result.scalar_one_or_none():
        provider = build_provider_chain(settings)
        try:
            bars = await provider.get_bars(symbol, limit=300)
            for b in bars:
                db.add(PriceBar(
                    symbol=b.symbol, ts=b.ts, open=b.open, high=b.high,
                    low=b.low, close=b.close, volume=b.volume, source=b.source,
                ))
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

    # Check if any other user still watches this symbol before unscheduling
    remaining = await db.execute(
        select(WatchlistItem).where(WatchlistItem.symbol == symbol)
    )
    if not remaining.scalar_one_or_none():
        await scheduler.remove_ticker(symbol)

    return {"symbol": symbol, "message": "Removed from watchlist"}


@router.get("/tickers/search")
async def search_tickers(
    q: str = Query(..., min_length=1),
):
    provider = build_provider_chain(settings)
    results = await provider.search_tickers(q)
    return [
        {"symbol": r.symbol, "name": r.name, "exchange": r.exchange, "type": r.type}
        for r in results
    ]


@router.get("/tickers/{symbol}/snapshot")
async def get_snapshot(
    symbol: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    symbol = symbol.upper()
    bar_result = await db.execute(
        select(PriceBar).where(PriceBar.symbol == symbol)
        .order_by(PriceBar.ts.desc()).limit(1)
    )
    bar = bar_result.scalar_one_or_none()
    if not bar:
        raise HTTPException(status_code=404, detail=f"No data for {symbol}")

    ind_result = await db.execute(
        select(Indicator).where(Indicator.symbol == symbol)
        .order_by(Indicator.ts.desc()).limit(1)
    )
    ind = ind_result.scalar_one_or_none()

    return {
        "symbol": symbol,
        "price": float(bar.close),
        "open": float(bar.open),
        "high": float(bar.high),
        "low": float(bar.low),
        "close": float(bar.close),
        "volume": int(bar.volume),
        "source": bar.source,
        "ts": bar.ts.isoformat(),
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
    }


@router.get("/tickers/{symbol}/bars")
async def get_bars(
    symbol: str,
    period: str = Query("3M"),  # 1W, 1M, 3M, 6M, 1Y, 2Y
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    symbol = symbol.upper()
    from datetime import datetime, timedelta, timezone

    period_days = {"1W": 7, "1M": 30, "3M": 90, "6M": 180, "1Y": 365, "2Y": 730}
    days = period_days.get(period, 90)
    since = datetime.now(timezone.utc) - timedelta(days=days)

    result = await db.execute(
        select(PriceBar).where(
            PriceBar.symbol == symbol,
            PriceBar.ts >= since,
        ).order_by(PriceBar.ts)
    )
    bars = result.scalars().all()

    return [
        {
            "time": int(b.ts.timestamp()),
            "open": float(b.open),
            "high": float(b.high),
            "low": float(b.low),
            "close": float(b.close),
            "volume": int(b.volume),
        }
        for b in bars
    ]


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
