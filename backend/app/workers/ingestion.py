"""
Ingestion worker — runs on Celery Beat schedule.
Fetches tickers from priority queue, calls provider chain, upserts bars/indicators,
and publishes to Redis Streams.
"""
import asyncio
import json
from datetime import datetime, timezone, timedelta
import structlog
from sqlalchemy import select, func
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.workers.celery_app import celery_app
from app.core.config import settings
from app.db.session import WorkerSessionLocal
from app.models.market import PriceBar, Indicator, WatchlistItem
from app.models.user import User
from app.providers.chain import build_provider_chain
from app.services.scheduler import scheduler
from app.services.indicators import compute_indicators

logger = structlog.get_logger()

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

    provider = get_provider()
    redis = aioredis.from_url(settings.REDIS_URL, encoding="utf-8", decode_responses=True)

    try:
        due_tickers = await scheduler.get_due_tickers(max_count=5)
        if not due_tickers:
            return

        logger.info("ingestion.tick", due_count=len(due_tickers))

        async with WorkerSessionLocal() as db:
            for symbol in due_tickers:
                try:
                    bars = await provider.get_bars(symbol, limit=300)
                    if not bars:
                        continue

                    latest = bars[-1]
                    indicators = compute_indicators(bars)

                    bar_stmt = pg_insert(PriceBar).values({
                        "symbol": symbol,
                        "ts": latest.ts,
                        "open": latest.open,
                        "high": latest.high,
                        "low": latest.low,
                        "close": latest.close,
                        "volume": latest.volume,
                        "source": latest.source,
                    }).on_conflict_do_update(
                        index_elements=[PriceBar.symbol, PriceBar.ts],
                        set_={
                            "open": latest.open,
                            "high": latest.high,
                            "low": latest.low,
                            "close": latest.close,
                            "volume": latest.volume,
                            "source": latest.source,
                        },
                    )
                    await db.execute(bar_stmt)

                    if indicators:
                        ind_values = {
                            "symbol": symbol,
                            "ts": latest.ts,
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
                        ind_stmt = pg_insert(Indicator).values(ind_values).on_conflict_do_update(
                            index_elements=[Indicator.symbol, Indicator.ts],
                            set_={k: v for k, v in ind_values.items() if k not in ("symbol", "ts")},
                        )
                        await db.execute(ind_stmt)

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

                    if indicators:
                        await redis.hset(f"indicators:{symbol}", mapping={
                            k: str(v) for k, v in stream_data.items()
                        })
                        await redis.expire(f"indicators:{symbol}", 3600)
                        await _evaluate_signals(db, redis, symbol, latest.close, indicators, latest.source)

                    await scheduler.mark_fetched(symbol)
                    logger.info("ingestion.bar_published", symbol=symbol, source=latest.source)

                except Exception as e:
                    logger.error("ingestion.symbol_failed", symbol=symbol, error=str(e))

            await db.commit()
    finally:
        await redis.aclose()


async def _evaluate_signals(db, redis, symbol: str, price: float, indicators, source: str):
    """Check alert rules and publish to user alert streams."""
    from app.services.signal_engine import signal_engine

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

        await redis.xadd(
            f"alerts:{user_id}",
            {"data": json.dumps(payload)},
            maxlen=100,
        )

        from app.workers.alert_worker import deliver_telegram_alert
        deliver_telegram_alert.delay(user_id, payload)


@celery_app.task(name="app.workers.ingestion.sync_watcher_counts", bind=True)
def sync_watcher_counts(self):
    """Sync watcher counts from DB to scheduler priority queue."""
    asyncio.run(_sync_watcher_counts_async())


async def _sync_watcher_counts_async():
    async with WorkerSessionLocal() as db:
        cutoff = datetime.now(timezone.utc) - timedelta(days=30)

        result = await db.execute(
            select(WatchlistItem.symbol, func.count().label("cnt"))
            .join(User, User.id == WatchlistItem.user_id)
            .where(User.last_active_at >= cutoff)
            .group_by(WatchlistItem.symbol)
        )
        rows = result.all()

        all_symbols_result = await db.execute(select(WatchlistItem.symbol).distinct())
        all_symbols = {r[0] for r in all_symbols_result.all()}
        active_symbols = {r[0] for r in rows}
        stale = all_symbols - active_symbols
        for stale_symbol in stale:
            await scheduler.remove_ticker(stale_symbol)

        for symbol, count in rows:
            await scheduler.add_ticker(symbol, watcher_count=count)

        logger.info("scheduler.sync_complete", ticker_count=len(rows), stale_removed=len(stale))
