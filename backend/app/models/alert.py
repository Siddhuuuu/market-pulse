import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    String, DateTime, Boolean, ForeignKey, Text, Index
)
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.db.session import Base


class AlertRule(Base):
    __tablename__ = "alert_rules"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    symbol: Mapped[str] = mapped_column(String(20), nullable=False)
    rsi_oversold: Mapped[bool] = mapped_column(Boolean, default=False)
    rsi_overbought: Mapped[bool] = mapped_column(Boolean, default=False)
    volume_spike: Mapped[bool] = mapped_column(Boolean, default=False)
    macd_cross: Mapped[bool] = mapped_column(Boolean, default=False)
    bb_breakout: Mapped[bool] = mapped_column(Boolean, default=False)
    week_52_hl: Mapped[bool] = mapped_column(Boolean, default=False)
    composite_mode: Mapped[str] = mapped_column(String(10), default="ANY")
    active: Mapped[bool] = mapped_column(Boolean, default=True)

    user: Mapped["User"] = relationship("User", back_populates="alert_rules")

    __table_args__ = (
        Index("idx_alert_rules_user_symbol", "user_id", "symbol", unique=True),
    )


class AlertLog(Base):
    __tablename__ = "alerts_log"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    symbol: Mapped[str] = mapped_column(String(20), nullable=False)
    signal_type: Mapped[str] = mapped_column(String(50), nullable=False)
    composite: Mapped[bool] = mapped_column(Boolean, default=False)
    source: Mapped[str | None] = mapped_column(String(50))
    payload: Mapped[dict | None] = mapped_column(JSONB)
    triggered_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )

    user: Mapped["User"] = relationship("User", back_populates="alerts_log")

    __table_args__ = (
        Index("idx_alerts_log_user_time", "user_id", "triggered_at"),
    )


from app.models.user import User  # noqa: E402
