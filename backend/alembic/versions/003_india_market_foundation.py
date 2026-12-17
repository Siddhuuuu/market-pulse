"""india market foundation: instruments, market_snapshots, mtf tables

Revision ID: 003_india_market_foundation
Revises: 002_last_active
Create Date: 2026-12-18 00:00:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "003_india_market_foundation"
down_revision: Union[str, None] = "002_last_active"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _ensure_index(inspector, table: str, name: str, cols: list[str], unique: bool = False) -> None:
    existing = {idx["name"] for idx in inspector.get_indexes(table)}
    if name not in existing:
        op.create_index(name, table, cols, unique=unique)


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    if "instruments" not in tables:
        op.create_table(
            "instruments",
            sa.Column("symbol", sa.String(32), primary_key=True),
            sa.Column("name", sa.String(255), nullable=False),
            sa.Column("exchange", sa.String(20), nullable=False),
            sa.Column("asset_type", sa.String(20), nullable=False),
            sa.Column("yf_symbol", sa.String(40), nullable=False, unique=True),
            sa.Column("isin", sa.String(20), nullable=True),
            sa.Column("sector", sa.String(100), nullable=True),
            sa.Column("industry", sa.String(150), nullable=True),
            sa.Column("etf_category", sa.String(50), nullable=True),
            sa.Column("expense_ratio", sa.Float, nullable=True),
            sa.Column("aum_cr", sa.Float, nullable=True),
            sa.Column("is_nifty50", sa.Boolean, server_default=sa.text("false"), nullable=False),
            sa.Column("is_nifty500", sa.Boolean, server_default=sa.text("false"), nullable=False),
            sa.Column("is_fno", sa.Boolean, server_default=sa.text("false"), nullable=False),
            sa.Column("active", sa.Boolean, server_default=sa.text("true"), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        )
    _ensure_index(inspector, "instruments", "ix_instruments_yf_symbol", ["yf_symbol"], unique=True)
    _ensure_index(inspector, "instruments", "ix_instruments_sector", ["sector"])

    if "market_snapshots" not in tables:
        op.create_table(
            "market_snapshots",
            sa.Column(
                "symbol",
                sa.String(32),
                sa.ForeignKey("instruments.symbol", ondelete="CASCADE"),
                primary_key=True,
            ),
            sa.Column("price", sa.Float, nullable=True),
            sa.Column("prev_close", sa.Float, nullable=True),
            sa.Column("open", sa.Float, nullable=True),
            sa.Column("high", sa.Float, nullable=True),
            sa.Column("low", sa.Float, nullable=True),
            sa.Column("volume", sa.BigInteger, nullable=True),
            sa.Column("avg_vol_30d", sa.BigInteger, nullable=True),
            sa.Column("rel_volume", sa.Float, nullable=True),
            sa.Column("turnover_cr", sa.Float, nullable=True),
            sa.Column("market_cap_cr", sa.Float, nullable=True),
            sa.Column("pe_ratio", sa.Float, nullable=True),
            sa.Column("pb_ratio", sa.Float, nullable=True),
            sa.Column("div_yield", sa.Float, nullable=True),
            sa.Column("change_1d_pct", sa.Float, nullable=True),
            sa.Column("change_5d_pct", sa.Float, nullable=True),
            sa.Column("change_1m_pct", sa.Float, nullable=True),
            sa.Column("change_3m_pct", sa.Float, nullable=True),
            sa.Column("change_ytd_pct", sa.Float, nullable=True),
            sa.Column("change_1y_pct", sa.Float, nullable=True),
            sa.Column("change_5y_pct", sa.Float, nullable=True),
            sa.Column("week_52_high", sa.Float, nullable=True),
            sa.Column("week_52_low", sa.Float, nullable=True),
            sa.Column("range_52w_pos", sa.Float, nullable=True),
            sa.Column("rsi_14", sa.Float, nullable=True),
            sa.Column("macd", sa.Float, nullable=True),
            sa.Column("macd_signal", sa.Float, nullable=True),
            sa.Column("macd_hist", sa.Float, nullable=True),
            sa.Column("bb_upper", sa.Float, nullable=True),
            sa.Column("bb_middle", sa.Float, nullable=True),
            sa.Column("bb_lower", sa.Float, nullable=True),
            sa.Column("volume_zscore", sa.Float, nullable=True),
            sa.Column("sparkline_30d", postgresql.JSONB, nullable=True),
            sa.Column("data_as_of", sa.DateTime(timezone=True), nullable=True),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        )
    _ensure_index(inspector, "market_snapshots", "idx_market_snapshots_change_1d", ["change_1d_pct"])
    _ensure_index(inspector, "market_snapshots", "idx_market_snapshots_mcap", ["market_cap_cr"])
    _ensure_index(inspector, "market_snapshots", "idx_market_snapshots_rel_vol", ["rel_volume"])
    _ensure_index(inspector, "market_snapshots", "idx_market_snapshots_rsi_14", ["rsi_14"])

    if "mtf_daily_summary" not in tables:
        op.create_table(
            "mtf_daily_summary",
            sa.Column("trade_date", sa.Date, primary_key=True),
            sa.Column("total_book_cr", sa.Float, nullable=False),
            sa.Column("nse_book_cr", sa.Float, nullable=False),
            sa.Column("bse_book_cr", sa.Float, nullable=True),
            sa.Column("fresh_buy_cr", sa.Float, nullable=True),
            sa.Column("liquidated_cr", sa.Float, nullable=True),
            sa.Column("net_flow_cr", sa.Float, nullable=True),
            sa.Column("securities_count", sa.Integer, nullable=False),
            sa.Column("source", sa.String(50), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        )

    if "mtf_stock_daily" not in tables:
        op.create_table(
            "mtf_stock_daily",
            sa.Column("symbol", sa.String(32), primary_key=True),
            sa.Column("trade_date", sa.Date, primary_key=True),
            sa.Column("mtf_book_cr", sa.Float, nullable=False),
            sa.Column("fresh_buy_cr", sa.Float, nullable=True),
            sa.Column("liquidated_cr", sa.Float, nullable=True),
            sa.Column("net_flow_cr", sa.Float, nullable=True),
            sa.Column("change_1d_cr", sa.Float, nullable=True),
            sa.Column("change_1d_pct", sa.Float, nullable=True),
            sa.Column("zscore_20d", sa.Float, nullable=True),
            sa.Column("pct_of_mcap", sa.Float, nullable=True),
            sa.Column("days_to_cover", sa.Float, nullable=True),
            sa.Column("crowding_score", sa.Float, nullable=True),
        )
    _ensure_index(inspector, "mtf_stock_daily", "idx_mtf_stock_date_crowding", ["trade_date", "crowding_score"])
    _ensure_index(inspector, "mtf_stock_daily", "idx_mtf_stock_date_zscore", ["trade_date", "zscore_20d"])


def downgrade() -> None:
    op.drop_table("mtf_stock_daily")
    op.drop_table("mtf_daily_summary")
    op.drop_table("market_snapshots")
    op.drop_table("instruments")
