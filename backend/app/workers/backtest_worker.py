"""
Backtest worker — runs in an isolated Celery process.
Never touches the API event loop or blocks main worker loop.
Streams progress via Redis -> SSE.
"""
import asyncio
import structlog
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.workers.celery_app import celery_app
from app.core.config import settings
from app.db.session import WorkerSessionLocal
from app.models.backtest import BacktestJob
from app.models.market import PriceBar
from app.providers.chain import build_provider_chain
from app.services.backtest import run_backtest as compute_backtest

logger = structlog.get_logger()
DEFAULT_BENCHMARK = "NIFTY50"


@celery_app.task(
    name="app.workers.backtest_worker.run_backtest",
    bind=True,
    queue="backtest",
    time_limit=300,
)
def run_backtest(self, job_id: str):
    """Execute a backtest job in Celery worker. Streams progress to Redis."""
    asyncio.run(execute_backtest_job(job_id))


async def _upsert_bars(db, bars):
    if not bars:
        return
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
    for i in range(0, len(rows), 1000):
        batch = rows[i:i + 1000]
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
        await db.execute(stmt)
    await db.commit()


async def execute_backtest_job(job_id: str):
    from app.db.redis import get_redis

    redis = None
    try:
        redis = await get_redis()
    except Exception:
        redis = None

    async def async_publish(pct: int, message: str):
        if not redis:
            return
        try:
            await redis.xadd(
                f"backtest:{job_id}:progress",
                {"pct": str(pct), "msg": message},
                maxlen=50,
            )
        except Exception:
            pass

    try:
        async with WorkerSessionLocal() as db:
            result = await db.execute(select(BacktestJob).where(BacktestJob.id == job_id))
            job = result.scalar_one_or_none()
            if not job:
                return

            job.status = "running"
            await db.commit()

            await async_publish(5, "Loading price history from database...")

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
                await async_publish(15, f"Seeding {job.symbol} data from provider...")
                provider = build_provider_chain(settings)
                fetched = await provider.get_historical(job.symbol, start_str, end_str)
                if fetched:
                    await _upsert_bars(db, fetched)
                    bars = fetched

            if len(bars) < 30:
                job.status = "failed"
                job.result = {"error": f"Insufficient data for {job.symbol}. Need 30+ bars."}
                await db.commit()
                await async_publish(0, f"Insufficient data for {job.symbol}.")
                return

            await async_publish(30, f"Loaded {len(bars)} bars. Loading {DEFAULT_BENCHMARK} benchmark...")

            bench_result = await db.execute(
                select(PriceBar).where(
                    PriceBar.symbol == DEFAULT_BENCHMARK,
                    PriceBar.ts >= job.start_date,
                    PriceBar.ts <= job.end_date,
                ).order_by(PriceBar.ts)
            )
            bench_bars = bench_result.scalars().all()

            if not bench_bars:
                await async_publish(40, f"Fetching {DEFAULT_BENCHMARK} benchmark data...")
                provider = build_provider_chain(settings)
                bench_fetched = await provider.get_historical(DEFAULT_BENCHMARK, start_str, end_str)
                if bench_fetched:
                    await _upsert_bars(db, bench_fetched)
                    bench_bars = bench_fetched

            await async_publish(60, f"Running {job.strategy} strategy...")

            result_obj = compute_backtest(
                bars,
                bench_bars or [],
                job.strategy,
                benchmark_symbol=DEFAULT_BENCHMARK,
            )

            await async_publish(85, "Computing metrics and equity curve...")

            result_dict = {
                "strategy": result_obj.strategy,
                "symbol": result_obj.symbol,
                "benchmark_symbol": result_obj.benchmark_symbol,
                "start_date": result_obj.start_date,
                "end_date": result_obj.end_date,
                "total_return_pct": result_obj.total_return_pct,
                "benchmark_return_pct": result_obj.benchmark_return_pct,
                "alpha": result_obj.alpha,
                "max_drawdown_pct": result_obj.max_drawdown_pct,
                "sharpe_ratio": result_obj.sharpe_ratio,
                "win_rate": result_obj.win_rate,
                "total_trades": result_obj.total_trades,
                "equity_curve": result_obj.equity_curve,
                "benchmark_curve": result_obj.benchmark_curve,
                "trades": result_obj.trades[:100],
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
        async with WorkerSessionLocal() as db:
            result = await db.execute(select(BacktestJob).where(BacktestJob.id == job_id))
            job = result.scalar_one_or_none()
            if job:
                job.status = "failed"
                job.result = {"error": str(e)}
                await db.commit()
        if redis:
            try:
                await redis.xadd(f"backtest:{job_id}:progress", {"pct": "0", "msg": f"Failed: {str(e)}", "error": "1"})
            except Exception:
                pass
    finally:
        pass
