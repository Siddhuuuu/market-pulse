"""
Backtest worker — runs in an isolated Celery process.
Never touches the API event loop or provider chain.
Streams progress via Redis → SSE.
"""
import asyncio
import json
import structlog
from datetime import datetime
from dataclasses import asdict

from app.workers.celery_app import celery_app
from app.core.config import settings

logger = structlog.get_logger()


@celery_app.task(
    name="app.workers.backtest_worker.run_backtest",
    bind=True,
    queue="backtest",
    time_limit=300,
)
def run_backtest(self, job_id: str):
    """Execute a backtest job. Streams progress to Redis."""
    asyncio.run(_run_backtest_async(job_id))


async def _run_backtest_async(job_id: str):
    import redis.asyncio as aioredis
    from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
    from sqlalchemy import select
    from app.models.backtest import BacktestJob
    from app.models.market import PriceBar
    from app.providers.chain import build_provider_chain
    from app.services.backtest import run_backtest as compute_backtest, STRATEGIES

    redis = aioredis.from_url(settings.REDIS_URL, encoding="utf-8", decode_responses=True)
    engine = create_async_engine(settings.DATABASE_URL, pool_pre_ping=True)
    SessionLocal = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async def async_publish(pct: int, message: str):
        await redis.xadd(
            f"backtest:{job_id}:progress",
            {"pct": str(pct), "msg": message},
            maxlen=50,
        )

    try:
        async with SessionLocal() as db:
            # Load job
            result = await db.execute(select(BacktestJob).where(BacktestJob.id == job_id))
            job = result.scalar_one_or_none()
            if not job:
                return

            job.status = "running"
            await db.commit()

            await async_publish(5, "Loading price history from database...")

            # Load OHLCV from Postgres — zero API calls
            start_str = job.start_date.strftime("%Y-%m-%d")
            end_str = job.end_date.strftime("%Y-%m-%d")

            price_result = await db.execute(
                select(PriceBar).where(
                    PriceBar.symbol == job.symbol,
                    PriceBar.ts >= job.start_date,
                    PriceBar.ts <= job.end_date,
                ).order_by(PriceBar.ts)
            )
            bars = price_result.scalars().all()

            if not bars:
                # Seed from provider chain if no local data
                await async_publish(15, f"Seeding {job.symbol} data from provider...")
                provider = build_provider_chain(settings)
                fetched = await provider.get_historical(job.symbol, start_str, end_str)

                if fetched:
                    for b in fetched:
                        db.add(PriceBar(
                            symbol=b.symbol, ts=b.ts, open=b.open, high=b.high,
                            low=b.low, close=b.close, volume=b.volume, source=b.source
                        ))
                    await db.commit()
                    bars = fetched

            if len(bars) < 30:
                job.status = "failed"
                job.result = {"error": f"Insufficient data for {job.symbol}. Need 30+ bars."}
                await db.commit()
                return

            await async_publish(30, f"Loaded {len(bars)} bars. Loading SPY benchmark...")

            # Load SPY for benchmark
            spy_result = await db.execute(
                select(PriceBar).where(
                    PriceBar.symbol == "SPY",
                    PriceBar.ts >= job.start_date,
                    PriceBar.ts <= job.end_date,
                ).order_by(PriceBar.ts)
            )
            spy_bars = spy_result.scalars().all()

            if not spy_bars:
                await async_publish(40, "Fetching SPY benchmark data...")
                provider = build_provider_chain(settings)
                spy_fetched = await provider.get_historical("SPY", start_str, end_str)
                if spy_fetched:
                    for b in spy_fetched:
                        db.add(PriceBar(
                            symbol="SPY", ts=b.ts, open=b.open, high=b.high,
                            low=b.low, close=b.close, volume=b.volume, source=b.source
                        ))
                    await db.commit()
                    spy_bars = spy_fetched

            await async_publish(60, f"Running {job.strategy} strategy...")

            # Run backtest — pure computation, no I/O
            result_obj = compute_backtest(bars, spy_bars or [], job.strategy)

            await async_publish(85, "Computing metrics and equity curve...")

            result_dict = {
                "strategy": result_obj.strategy,
                "symbol": result_obj.symbol,
                "start_date": result_obj.start_date,
                "end_date": result_obj.end_date,
                "total_return_pct": result_obj.total_return_pct,
                "spy_return_pct": result_obj.spy_return_pct,
                "alpha": result_obj.alpha,
                "max_drawdown_pct": result_obj.max_drawdown_pct,
                "sharpe_ratio": result_obj.sharpe_ratio,
                "win_rate": result_obj.win_rate,
                "total_trades": result_obj.total_trades,
                "equity_curve": result_obj.equity_curve,
                "spy_curve": result_obj.spy_curve,
                "trades": result_obj.trades[:100],  # limit for storage
                "best_trade": result_obj.best_trade,
                "worst_trade": result_obj.worst_trade,
            }

            job.status = "done"
            job.result = result_dict
            await db.commit()

            await async_publish(100, "Backtest complete!")
            logger.info("backtest.complete", job_id=job_id, strategy=job.strategy)

    except Exception as e:
        logger.error("backtest.failed", job_id=job_id, error=str(e))
        async with SessionLocal() as db:
            result = await db.execute(select(BacktestJob).where(BacktestJob.id == job_id))
            job = result.scalar_one_or_none()
            if job:
                job.status = "failed"
                job.result = {"error": str(e)}
                await db.commit()
        await redis.xadd(f"backtest:{job_id}:progress", {"pct": "0", "msg": f"Failed: {str(e)}", "error": "1"})
    finally:
        await redis.aclose()
        await engine.dispose()
