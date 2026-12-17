"""
Celery app — background workers for:
- Market data ingestion (beat scheduler)
- Backtest execution (isolated from event loop)
- Telegram alert delivery
"""
from celery import Celery
from app.core.config import settings

celery_app = Celery(
    "marketpulse",
    broker=settings.REDIS_URL,
    backend=settings.REDIS_URL,
    include=[
        "app.workers.ingestion",
        "app.workers.backtest_worker",
        "app.workers.alert_worker",
    ],
)

celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="UTC",
    enable_utc=True,
    task_track_started=True,
    task_acks_late=True,
    worker_prefetch_multiplier=1,

    # Queue routing
    task_routes={
        "app.workers.backtest_worker.*": {"queue": "backtest"},
        "app.workers.alert_worker.*": {"queue": "alerts"},
        "app.workers.ingestion.*": {"queue": "default"},
    },

    # Beat schedule — runs the priority scheduler tick
    beat_schedule={
        "ingestion-tick": {
            "task": "app.workers.ingestion.ingestion_tick",
            "schedule": 10.0,  # every 10 seconds
        },
        "sync-watcher-counts": {
            "task": "app.workers.ingestion.sync_watcher_counts",
            "schedule": 60.0,  # every minute
        },
    },
)
