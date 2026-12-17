from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from pydantic import BaseModel
from datetime import date
import structlog

from app.core.config import settings
from app.db.session import get_db
from app.models.user import User
from app.models.backtest import BacktestJob
from app.api.deps import get_current_user
from app.services.backtest import STRATEGIES

logger = structlog.get_logger()
router = APIRouter(prefix="/backtest", tags=["backtest"])

VALID_STRATEGIES = list(STRATEGIES.keys())


class BacktestRequest(BaseModel):
    symbol: str
    strategy: str
    start_date: date
    end_date: date


@router.post("", status_code=202)
async def queue_backtest(
    body: BacktestRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if body.strategy not in VALID_STRATEGIES:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown strategy. Choose: {VALID_STRATEGIES}"
        )

    if body.start_date >= body.end_date:
        raise HTTPException(status_code=400, detail="start_date must be before end_date")

    symbol = body.symbol.upper()
    job = BacktestJob(
        user_id=current_user.id,
        symbol=symbol,
        strategy=body.strategy,
        start_date=body.start_date,
        end_date=body.end_date,
        status="queued",
    )
    db.add(job)
    await db.commit()
    await db.refresh(job)

    if settings.RUN_BACKTEST_INLINE:
        from app.workers.backtest_worker import execute_backtest_job
        background_tasks.add_task(execute_backtest_job, str(job.id))
    else:
        from app.workers.backtest_worker import run_backtest
        run_backtest.delay(str(job.id))

    return {"job_id": str(job.id), "status": "queued", "inline": settings.RUN_BACKTEST_INLINE}


@router.get("/strategies")
async def list_strategies():
    return {
        "strategies": [
            {"id": "rsi_mean_reversion", "name": "RSI Mean Reversion", "description": "Buy RSI < 30, sell RSI > 70"},
            {"id": "macd_crossover", "name": "MACD Crossover", "description": "Buy on signal cross up, sell cross down"},
            {"id": "bollinger_bounce", "name": "Bollinger Bounce", "description": "Buy lower band, sell upper band"},
            {"id": "golden_death_cross", "name": "Golden/Death Cross", "description": "50/200 MA crossover signals"},
            {"id": "volume_breakout", "name": "Volume Breakout", "description": "Price + volume surge above 20-day average"},
        ]
    }


@router.get("/history")
async def get_backtest_history(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(BacktestJob)
        .where(BacktestJob.user_id == current_user.id)
        .order_by(BacktestJob.created_at.desc())
        .limit(20)
    )
    jobs = result.scalars().all()
    return [
        {
            "id": str(j.id),
            "symbol": j.symbol,
            "strategy": j.strategy,
            "start_date": j.start_date.isoformat(),
            "end_date": j.end_date.isoformat(),
            "status": j.status,
            "benchmark_symbol": j.result.get("benchmark_symbol", "NIFTY50") if j.result else "NIFTY50",
            "total_return_pct": j.result.get("total_return_pct") if j.result else None,
            "benchmark_return_pct": (
                j.result.get("benchmark_return_pct", j.result.get("spy_return_pct"))
                if j.result else None
            ),
            "created_at": j.created_at.isoformat(),
        }
        for j in jobs
    ]


@router.get("/{job_id}")
async def get_backtest_result(
    job_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(BacktestJob).where(
            BacktestJob.id == job_id,
            BacktestJob.user_id == current_user.id,
        )
    )
    job = result.scalar_one_or_none()
    if not job:
        raise HTTPException(status_code=404, detail="Backtest job not found")

    return {
        "id": str(job.id),
        "symbol": job.symbol,
        "strategy": job.strategy,
        "status": job.status,
        "result": job.result,
        "created_at": job.created_at.isoformat(),
    }
