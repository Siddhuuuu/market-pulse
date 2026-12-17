from typing import Optional
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
import structlog

from app.db.session import get_db
from app.db.redis import get_redis
from app.models.user import User
from app.api.deps import get_optional_user
from app.providers.chain import build_provider_chain
from app.services.scheduler import scheduler
from app.core.config import settings

logger = structlog.get_logger()
router = APIRouter(tags=["system"])


@router.get("/health")
async def health_check(db: AsyncSession = Depends(get_db)):
    try:
        await db.execute(text("SELECT 1"))
        db_ok = True
    except Exception:
        db_ok = False

    try:
        redis = await get_redis()
        await redis.ping()
        redis_ok = True
    except Exception:
        redis_ok = False

    return {
        "status": "ok" if (db_ok and redis_ok) else "degraded",
        "postgres": "ok" if db_ok else "down",
        "redis": "ok" if redis_ok else "down",
    }


@router.get("/providers/status")
async def provider_status(_user: Optional[User] = Depends(get_optional_user)):
    provider = build_provider_chain(settings)
    status = provider.get_token_status()
    return {
        "providers": status["providers"],
        "last_provider": status.get("last_provider"),
    }


@router.get("/scheduler/stats")
async def scheduler_stats(_user: Optional[User] = Depends(get_optional_user)):
    stats = await scheduler.get_stats()
    tracked = await scheduler.get_all_tracked()
    provider = build_provider_chain(settings)

    return {
        **stats,
        "tickers": [{"symbol": s, "watchers": w} for s, w in tracked[:20]],
        "provider_chain": provider.get_token_status(),
    }
