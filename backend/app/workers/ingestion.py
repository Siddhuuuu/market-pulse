"""
Ingestion worker — the heart of MarketPulse.
Runs on Celery Beat schedule.
Fetches tickers from priority queue, calls provider chain, publishes to Redis Streams.
"""
import asyncio
import json
from datetime import datetime, timezone
import structlog
from celery import shared_task

from app.workers.celery_app import celery_app
from app.core.config import settings
from app.providers.chain import build_provider_chain
from app.services.scheduler import scheduler
from app.services.indicators import compute_indicators, IndicatorSnapshot

logger = structlog.get_logger()

# Module-level provider chain (reused across task calls)
_provider_chain = None


def get_provider():
    global _provider_chain
    if _provider_chain is None:
        _provider_chain = build_provider_chain(settings)
    return _provider_chain


@celery_app.task(name="app.workers.ingestion.ingestion_tick", bind=True, max_retries=0)
def ingestion_tick(self):
    """
    Called every 10 seconds by Celery Beat.
    Fetches due tickers from priority queue via provider chain.
    Publishes bars + indicators to Redis Streams.
    """
    asyncio.run(_ingestion_tick_async())


async def _ingestion_tick_async():
    import redis.asyncio as aioredis
    from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
    from sqlalchemy import select, func
    from app.models.market import PriceBar, Indicator, WatchlistItem
    from app.models.alert import AlertRule

    provider = get_provider()
    redis = aioredis.from_url(settings.REDIS_URL, encoding="utf-8", decode_responses=True)

    engine = create_async_engine(settings.DATABASE_URL, pool_pre_ping=True)
    SessionLocal = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    try:
        due_tickers = await scheduler.get_due_tickers(max_count=5)
        if not due_tickers:
            return

        logger.info("ingestion.tick", due_count=len(due_tickers))

        async with SessionLocal() as db:
            for symbol in due_tickers:
                try:
                    bars = await provider.get_bars(symbol, limit=300)
                    if not bars:
                        continue

                    latest = bars[-1]
                    indicators = compute_indicators(bars)

                    # Save to DB
                    db.add(PriceBar(
                        symbol=symbol,
                        ts=latest.ts,
                        open=latest.open,
                        high=latest.high,
                        low=latest.low,
                        close=latest.close,
                        volume=latest.volume,
                        source=latest.source,
                    ))

                    if indicators:
                        db.add(Indicator(
                            symbol=symbol,
                            ts=latest.ts,
                            rsi_14=indicators.rsi_14,
                            macd=indicators.macd,
                            macd_signal=indicators.macd_signal,
                            macd_hist=indicators.macd_hist,
                            bb_upper=indicators.bb_upper,
                            bb_middle=indicators.bb_middle,
                            bb_lower=indicators.bb_lower,
                            volume_zscore=indicators.volume_zscore,
                            week_52_high=indicators.week_52_high,
                            week_52_low=indicators.week_52_low,
                        ))

                    # Publish to Redis Stream
                    stream_data = {
                        "symbol": symbol,
                        "ts": latest.ts.isoformat(),
                        "open": str(latest.open),
                        "high": str(latest.high),
                        "low": str(latest.low),
                        "close": str(latest.close),
                        "volume": str(latest.volume),
                        "source": latest.source,
                    }
                    if indicators:
                        stream_data.update({
                            "rsi_14": str(indicators.rsi_14 or ""),
                            "macd": str(indicators.macd or ""),
                            "macd_signal": str(indicators.macd_signal or ""),
                            "bb_upper": str(indicators.bb_upper or ""),
                            "bb_lower": str(indicators.bb_lower or ""),
                            "volume_zscore": str(indicators.volume_zscore or ""),
                            "week_52_high": str(indicators.week_52_high or ""),
                            "week_52_low": str(indicators.week_52_low or ""),
                        })

                    await redis.xadd(
                        f"prices:{symbol}",
                        stream_data,
                        maxlen=200,
                        approximate=True,
                    )

                    # Also cache latest indicators as hash
                    if indicators:
                        await redis.hset(f"indicators:{symbol}", mapping={
                            k: str(v) for k, v in stream_data.items()
                        })
                        await redis.expire(f"indicators:{symbol}", 3600)

                    # Evaluate signals
                    if indicators:
                        await _evaluate_signals(db, redis, symbol, latest.close, indicators, latest.source)

                    await scheduler.mark_fetched(symbol)
                    logger.info("ingestion.bar_published", symbol=symbol, source=latest.source)

                except Exception as e:
                    logger.error("ingestion.symbol_failed", symbol=symbol, error=str(e))

            await db.commit()
    finally:
        await redis.aclose()
        await engine.dispose()


async def _evaluate_signals(db, redis, symbol: str, price: float, indicators, source: str):
    """Check alert rules and publish to user alert streams."""
    from app.services.signal_engine import signal_engine
    from app.services.indicators import IndicatorSnapshot

    ind_snapshot = IndicatorSnapshot(
        rsi_14=indicators.rsi_14,
        macd=indicators.macd,
        macd_signal=indicators.macd_signal,
        macd_hist=indicators.macd_hist,
        bb_upper=indicators.bb_upper,
        bb_middle=indicators.bb_middle,
        bb_lower=indicators.bb_lower,
        volume_zscore=indicators.volume_zscore,
        week_52_high=indicators.week_52_high,
        week_52_low=indicators.week_52_low,
    )

    ind_dict = {
        "rsi_14": indicators.rsi_14,
        "macd": indicators.macd,
        "macd_signal": indicators.macd_signal,
        "macd_hist": indicators.macd_hist,
        "bb_upper": indicators.bb_upper,
        "bb_middle": indicators.bb_middle,
        "bb_lower": indicators.bb_lower,
        "volume_zscore": indicators.volume_zscore,
        "week_52_high": indicators.week_52_high,
        "week_52_low": indicators.week_52_low,
    }

    fired = await signal_engine.evaluate_symbol(symbol, ind_dict, float(price), source, db)

    for alert in fired:
        user_id = alert["user_id"]
        payload = alert["payload"]

        # Push to user alert stream
        await redis.xadd(
            f"alerts:{user_id}",
            {"data": json.dumps(payload)},
            maxlen=100,
        )

        # Queue Telegram delivery
        from app.workers.alert_worker import deliver_telegram_alert
        deliver_telegram_alert.delay(user_id, payload)


@celery_app.task(name="app.workers.ingestion.sync_watcher_counts", bind=True)
def sync_watcher_counts(self):
    """Sync watcher counts from DB to scheduler priority queue."""
    asyncio.run(_sync_watcher_counts_async())


async def _sync_watcher_counts_async():
    from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
    from sqlalchemy import select, func
    from datetime import datetime, timezone, timedelta
    from app.models.market import WatchlistItem
    from app.models.user import User

    engine = create_async_engine(settings.DATABASE_URL, pool_pre_ping=True)
    SessionLocal = async_sessionmaker(engine, class_=AsyncSession)

    try:
        async with SessionLocal() as db:
            cutoff = datetime.now(timezone.utc) - timedelta(days=30)

            # Only count watchers active in the last 30 days —
            # abandoned accounts naturally stop contributing to fetch priority
            result = await db.execute(
                select(WatchlistItem.symbol, func.count().label("cnt"))
                .join(User, User.id == WatchlistItem.user_id)
                .where(User.last_active_at >= cutoff)
                .group_by(WatchlistItem.symbol)
            )
            rows = result.all()

            # Unschedule any symbol that dropped to zero active watchers
            all_symbols_result = await db.execute(
                select(WatchlistItem.symbol).distinct()
            )
            all_symbols = {r[0] for r in all_symbols_result.all()}
            active_symbols = {r[0] for r in rows}
            stale = all_symbols - active_symbols
            for stale_symbol in stale:
                await scheduler.remove_ticker(stale_symbol)

            for symbol, count in rows:
                await scheduler.add_ticker(symbol, watcher_count=count)

            logger.info("scheduler.sync_complete", ticker_count=len(rows), stale_removed=len(stale))
    finally:
        await engine.dispose()
