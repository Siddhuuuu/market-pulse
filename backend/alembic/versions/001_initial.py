"""initial schema

Revision ID: 001_initial
Revises:
Create Date: 2025-01-01 00:00:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "001_initial"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("email", sa.String(255), nullable=False, unique=True),
        sa.Column("password", sa.Text, nullable=False),
        sa.Column("telegram_id", sa.String(100), nullable=True),
        sa.Column("telegram_chat_id", sa.String(100), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )

    op.create_table(
        "watchlist",
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("symbol", sa.String(20), primary_key=True),
        sa.Column("added_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("idx_watchlist_symbol", "watchlist", ["symbol"])

    op.create_table(
        "price_bars",
        sa.Column("symbol", sa.String(20), primary_key=True),
        sa.Column("ts", sa.DateTime(timezone=True), primary_key=True),
        sa.Column("open", sa.Numeric(12, 4)),
        sa.Column("high", sa.Numeric(12, 4)),
        sa.Column("low", sa.Numeric(12, 4)),
        sa.Column("close", sa.Numeric(12, 4)),
        sa.Column("volume", sa.BigInteger),
        sa.Column("source", sa.String(50), nullable=False),
    )
    op.create_index("idx_price_bars_symbol_ts", "price_bars", ["symbol", "ts"])

    op.create_table(
        "indicators",
        sa.Column("symbol", sa.String(20), primary_key=True),
        sa.Column("ts", sa.DateTime(timezone=True), primary_key=True),
        sa.Column("rsi_14", sa.Numeric(6, 2)),
        sa.Column("macd", sa.Numeric(10, 4)),
        sa.Column("macd_signal", sa.Numeric(10, 4)),
        sa.Column("macd_hist", sa.Numeric(10, 4)),
        sa.Column("bb_upper", sa.Numeric(12, 4)),
        sa.Column("bb_middle", sa.Numeric(12, 4)),
        sa.Column("bb_lower", sa.Numeric(12, 4)),
        sa.Column("volume_zscore", sa.Numeric(8, 4)),
        sa.Column("week_52_high", sa.Numeric(12, 4)),
        sa.Column("week_52_low", sa.Numeric(12, 4)),
    )
    op.create_index("idx_indicators_symbol_ts", "indicators", ["symbol", "ts"])

    op.create_table(
        "alert_rules",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("symbol", sa.String(20), nullable=False),
        sa.Column("rsi_oversold", sa.Boolean, default=False),
        sa.Column("rsi_overbought", sa.Boolean, default=False),
        sa.Column("volume_spike", sa.Boolean, default=False),
        sa.Column("macd_cross", sa.Boolean, default=False),
        sa.Column("bb_breakout", sa.Boolean, default=False),
        sa.Column("week_52_hl", sa.Boolean, default=False),
        sa.Column("composite_mode", sa.String(10), default="ANY"),
        sa.Column("active", sa.Boolean, default=True),
    )
    op.create_index("idx_alert_rules_user_symbol", "alert_rules", ["user_id", "symbol"], unique=True)

    op.create_table(
        "alerts_log",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("symbol", sa.String(20), nullable=False),
        sa.Column("signal_type", sa.String(50), nullable=False),
        sa.Column("composite", sa.Boolean, default=False),
        sa.Column("source", sa.String(50)),
        sa.Column("payload", postgresql.JSONB),
        sa.Column("triggered_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("idx_alerts_log_user_time", "alerts_log", ["user_id", "triggered_at"])

    op.create_table(
        "backtest_jobs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("symbol", sa.String(20), nullable=False),
        sa.Column("strategy", sa.String(50), nullable=False),
        sa.Column("start_date", sa.Date, nullable=False),
        sa.Column("end_date", sa.Date, nullable=False),
        sa.Column("status", sa.String(20), default="queued"),
        sa.Column("result", postgresql.JSONB),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("idx_backtest_jobs_user", "backtest_jobs", ["user_id", "created_at"])

    op.create_table(
        "provider_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("provider", sa.String(50), nullable=False),
        sa.Column("event_type", sa.String(20), nullable=False),
        sa.Column("symbol", sa.String(20)),
        sa.Column("ts", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("idx_provider_events_ts", "provider_events", ["ts"])


def downgrade() -> None:
    op.drop_table("provider_events")
    op.drop_table("backtest_jobs")
    op.drop_table("alerts_log")
    op.drop_table("alert_rules")
    op.drop_table("indicators")
    op.drop_table("price_bars")
    op.drop_table("watchlist")
    op.drop_table("users")
