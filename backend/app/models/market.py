import uuid
from datetime import datetime, timezone
from decimal import Decimal
from sqlalchemy import (
    String, DateTime, Numeric, BigInteger, Text, ForeignKey,
    UniqueConstraint, Index, Boolean
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.dialects.postgresql import UUID
from app.db.session import Base


class WatchlistItem(Base):
    __tablename__ = "watchlist"

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    symbol: Mapped[str] = mapped_column(String(20), primary_key=True)
    added_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )

    user: Mapped["User"] = relationship("User", back_populates="watchlist")

    __table_args__ = (
        Index("idx_watchlist_symbol", "symbol"),
    )


class PriceBar(Base):
    __tablename__ = "price_bars"

    symbol: Mapped[str] = mapped_column(String(20), primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True)
    open: Mapped[Decimal | None] = mapped_column(Numeric(12, 4))
    high: Mapped[Decimal | None] = mapped_column(Numeric(12, 4))
    low: Mapped[Decimal | None] = mapped_column(Numeric(12, 4))
    close: Mapped[Decimal | None] = mapped_column(Numeric(12, 4))
    volume: Mapped[int | None] = mapped_column(BigInteger)
    source: Mapped[str] = mapped_column(String(50), nullable=False)

    __table_args__ = (
        Index("idx_price_bars_symbol_ts", "symbol", "ts"),
    )


class Indicator(Base):
    __tablename__ = "indicators"

    symbol: Mapped[str] = mapped_column(String(20), primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True)
    rsi_14: Mapped[Decimal | None] = mapped_column(Numeric(6, 2))
    macd: Mapped[Decimal | None] = mapped_column(Numeric(10, 4))
    macd_signal: Mapped[Decimal | None] = mapped_column(Numeric(10, 4))
    macd_hist: Mapped[Decimal | None] = mapped_column(Numeric(10, 4))
    bb_upper: Mapped[Decimal | None] = mapped_column(Numeric(12, 4))
    bb_middle: Mapped[Decimal | None] = mapped_column(Numeric(12, 4))
    bb_lower: Mapped[Decimal | None] = mapped_column(Numeric(12, 4))
    volume_zscore: Mapped[Decimal | None] = mapped_column(Numeric(8, 4))
    week_52_high: Mapped[Decimal | None] = mapped_column(Numeric(12, 4))
    week_52_low: Mapped[Decimal | None] = mapped_column(Numeric(12, 4))

    __table_args__ = (
        Index("idx_indicators_symbol_ts", "symbol", "ts"),
    )


class ProviderEvent(Base):
    __tablename__ = "provider_events"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    provider: Mapped[str] = mapped_column(String(50), nullable=False)
    event_type: Mapped[str] = mapped_column(String(20), nullable=False)
    symbol: Mapped[str | None] = mapped_column(String(20))
    ts: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )

    __table_args__ = (
        Index("idx_provider_events_ts", "ts"),
    )


# Avoid circular import
from app.models.user import User  # noqa: E402
