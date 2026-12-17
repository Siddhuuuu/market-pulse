from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import NullPool
from app.core.config import settings


def normalize_async_database_url(raw_url: str) -> tuple[str, dict]:
    """
    Normalize Neon/Render Postgres URLs for SQLAlchemy + asyncpg:
    - Converts postgres:// or postgresql:// -> postgresql+asyncpg://
    - Strips sslmode & channel_binding query params unsupported by asyncpg
    - Passes connect_args={"ssl": True} when SSL is required
    """
    url = raw_url.strip()
    if url.startswith("postgres://"):
        url = "postgresql+asyncpg://" + url[len("postgres://"):]
    elif url.startswith("postgresql://"):
        url = "postgresql+asyncpg://" + url[len("postgresql://"):]

    parsed = urlparse(url)
    params = parse_qsl(parsed.query, keep_blank_values=True)
    connect_args: dict = {}
    cleaned_params: list[tuple[str, str]] = []

    for key, val in params:
        low_key = key.lower()
        if low_key == "sslmode":
            if val.lower() in ("require", "verify-ca", "verify-full", "prefer"):
                connect_args["ssl"] = True
            continue
        if low_key == "channel_binding":
            continue
        cleaned_params.append((key, val))

    normalized = urlunparse(parsed._replace(query=urlencode(cleaned_params)))
    return normalized, connect_args


ASYNC_DATABASE_URL, DB_CONNECT_ARGS = normalize_async_database_url(settings.DATABASE_URL)

engine = create_async_engine(
    ASYNC_DATABASE_URL,
    echo=settings.DEBUG,
    pool_pre_ping=True,
    pool_size=10,
    max_overflow=20,
    connect_args=DB_CONNECT_ARGS,
)

AsyncSessionLocal = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autocommit=False,
    autoflush=False,
)

# Shared module-level engine/sessionmaker for Celery sync-wrapped tasks (NullPool avoids cross-loop errors)
worker_engine = create_async_engine(
    ASYNC_DATABASE_URL,
    echo=settings.DEBUG,
    poolclass=NullPool,
    connect_args=DB_CONNECT_ARGS,
)

WorkerSessionLocal = async_sessionmaker(
    worker_engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autocommit=False,
    autoflush=False,
)


class Base(DeclarativeBase):
    pass


async def get_db() -> AsyncSession:
    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()


async def init_db():
    from app.models import user, market, alert, backtest, india  # noqa: F401 — register all models
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
