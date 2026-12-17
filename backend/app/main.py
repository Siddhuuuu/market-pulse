from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import structlog

from app.core.config import settings
from app.db.session import init_db
from app.db.redis import get_redis, close_redis
from app.api.routes import auth, market, markets, alerts, backtest, stream, system

logger = structlog.get_logger()


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    logger.info("marketpulse.starting")
    await init_db()

    redis = await get_redis()
    await redis.ping()
    logger.info("marketpulse.ready")

    yield

    # Shutdown
    await close_redis()
    logger.info("marketpulse.stopped")


app = FastAPI(
    title="MarketPulse API",
    description="Provider-agnostic market intelligence platform",
    version="2.0.0",
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_origin_regex=settings.CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register routes
app.include_router(auth.router)
app.include_router(market.router)
app.include_router(markets.router)
app.include_router(alerts.router)
app.include_router(backtest.router)
app.include_router(stream.router)
app.include_router(system.router)


@app.get("/")
async def root():
    return {
        "name": "MarketPulse API",
        "version": "2.0.0",
        "docs": "/docs",
    }
