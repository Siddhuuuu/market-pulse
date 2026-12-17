"""
Alert delivery worker — sends Telegram notifications.
Queued by signal engine. Runs in background, never blocks API.
"""
import asyncio
import structlog

from app.workers.celery_app import celery_app
from app.core.config import settings

logger = structlog.get_logger()


@celery_app.task(
    name="app.workers.alert_worker.deliver_telegram_alert",
    bind=True,
    queue="alerts",
    max_retries=3,
    default_retry_delay=5,
)
def deliver_telegram_alert(self, user_id: str, payload: dict):
    """Send a Telegram alert to a user. Retries up to 3x on failure."""
    asyncio.run(_deliver_async(self, user_id, payload))


async def _deliver_async(task, user_id: str, payload: dict):
    from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
    from sqlalchemy import select
    from app.models.user import User
    from app.services.telegram import send_telegram_message
    from app.services.signal_engine import signal_engine

    engine = create_async_engine(settings.DATABASE_URL, pool_pre_ping=True)
    SessionLocal = async_sessionmaker(engine, class_=AsyncSession)

    try:
        async with SessionLocal() as db:
            result = await db.execute(select(User).where(User.id == user_id))
            user = result.scalar_one_or_none()

            if not user or not user.telegram_chat_id:
                return

            message = signal_engine.format_telegram_message(payload)
            success = await send_telegram_message(user.telegram_chat_id, message)

            if success:
                logger.info("telegram.delivered", user_id=user_id, symbol=payload.get("symbol"))
            else:
                raise Exception("Telegram delivery failed")

    except Exception as e:
        logger.error("telegram.delivery_error", user_id=user_id, error=str(e))
        try:
            task.retry(exc=e)
        except task.MaxRetriesExceededError:
            logger.error("telegram.max_retries", user_id=user_id)
    finally:
        await engine.dispose()
