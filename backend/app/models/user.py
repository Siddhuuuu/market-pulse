import uuid
from datetime import datetime, timezone
from sqlalchemy import String, DateTime, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.dialects.postgresql import UUID
from app.db.session import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    password: Mapped[str] = mapped_column(Text, nullable=False)
    telegram_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    telegram_chat_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    last_active_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )

    # Relationships
    watchlist: Mapped[list["WatchlistItem"]] = relationship(
        "WatchlistItem", back_populates="user", cascade="all, delete-orphan"
    )
    alert_rules: Mapped[list["AlertRule"]] = relationship(
        "AlertRule", back_populates="user", cascade="all, delete-orphan"
    )
    alerts_log: Mapped[list["AlertLog"]] = relationship(
        "AlertLog", back_populates="user", cascade="all, delete-orphan"
    )
    backtest_jobs: Mapped[list["BacktestJob"]] = relationship(
        "BacktestJob", back_populates="user", cascade="all, delete-orphan"
    )


# Avoid circular imports — import here
from app.models.market import WatchlistItem  # noqa: E402
from app.models.alert import AlertRule, AlertLog  # noqa: E402
from app.models.backtest import BacktestJob  # noqa: E402
