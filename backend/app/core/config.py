from pydantic_settings import BaseSettings
from pydantic import field_validator
from typing import Optional


class Settings(BaseSettings):
    # App
    APP_NAME: str = "MarketPulse"
    DEBUG: bool = False
    SECRET_KEY: str = "change_me_in_production_min_32_chars"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30

    # Database
    DATABASE_URL: str = "postgresql+asyncpg://marketpulse:marketpulse_dev@localhost:5432/marketpulse"

    @property
    def SYNC_DATABASE_URL(self) -> str:
        return self.DATABASE_URL.replace("postgresql+asyncpg://", "postgresql://")

    # Redis
    REDIS_URL: str = "redis://localhost:6379/0"

    # Market data providers
    MASSIVE_API_KEY: Optional[str] = None
    ALPHA_VANTAGE_KEY: Optional[str] = None
    TWELVE_DATA_KEY: Optional[str] = None

    # Telegram
    TELEGRAM_BOT_TOKEN: Optional[str] = None

    # Scheduler
    HOT_TICKER_THRESHOLD: int = 10       # watchers to be "hot"
    HOT_FETCH_INTERVAL: int = 12         # seconds
    COLD_FETCH_INTERVAL: int = 60        # seconds min
    COLD_FETCH_INTERVAL_MAX: int = 120   # seconds max

    # CORS
    CORS_ORIGINS: list[str] = ["http://localhost:3000", "https://your-frontend.vercel.app"]

    class Config:
        env_file = ".env"
        extra = "ignore"


settings = Settings()
