from datetime import datetime, date, timezone
from sqlalchemy import (
    String, DateTime, Date, Float, BigInteger, Integer, Boolean,
    ForeignKey, Index
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.db.session import Base


class Instrument(Base):
    """Master catalog of Indian & macro instruments mapped to clean canonical symbols."""
    __tablename__ = "instruments"

    symbol: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    exchange: Mapped[str] = mapped_column(String(20), nullable=False)      # NSE, BSE, INDEX, GLOBAL
    asset_type: Mapped[str] = mapped_column(String(20), nullable=False)    # EQUITY, ETF, INDEX, COMMODITY, FX, CRYPTO
    yf_symbol: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    isin: Mapped[str | None] = mapped_column(String(20), nullable=True)
    sector: Mapped[str | None] = mapped_column(String(100), nullable=True, index=True)
    industry: Mapped[str | None] = mapped_column(String(150), nullable=True)
    etf_category: Mapped[str | None] = mapped_column(String(50), nullable=True)
    expense_ratio: Mapped[float | None] = mapped_column(Float, nullable=True)
    aum_cr: Mapped[float | None] = mapped_column(Float, nullable=True)
    is_nifty50: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_nifty500: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_fno: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    snapshot: Mapped["MarketSnapshot | None"] = relationship(
        "MarketSnapshot", back_populates="instrument", uselist=False, cascade="all, delete-orphan"
    )


class MarketSnapshot(Base):
    """Precomputed 1-row-per-instrument snapshot powering heatmap, breadth, movers, screener, and ETFs."""
    __tablename__ = "market_snapshots"

    symbol: Mapped[str] = mapped_column(
        String(32), ForeignKey("instruments.symbol", ondelete="CASCADE"), primary_key=True
    )
    price: Mapped[float | None] = mapped_column(Float, nullable=True)
    prev_close: Mapped[float | None] = mapped_column(Float, nullable=True)
    open: Mapped[float | None] = mapped_column(Float, nullable=True)
    high: Mapped[float | None] = mapped_column(Float, nullable=True)
    low: Mapped[float | None] = mapped_column(Float, nullable=True)

    volume: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    avg_vol_30d: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    rel_volume: Mapped[float | None] = mapped_column(Float, nullable=True)
    turnover_cr: Mapped[float | None] = mapped_column(Float, nullable=True)

    market_cap_cr: Mapped[float | None] = mapped_column(Float, nullable=True)
    pe_ratio: Mapped[float | None] = mapped_column(Float, nullable=True)
    pb_ratio: Mapped[float | None] = mapped_column(Float, nullable=True)
    div_yield: Mapped[float | None] = mapped_column(Float, nullable=True)

    change_1d_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    change_5d_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    change_1m_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    change_3m_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    change_ytd_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    change_1y_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    change_5y_pct: Mapped[float | None] = mapped_column(Float, nullable=True)

    week_52_high: Mapped[float | None] = mapped_column(Float, nullable=True)
    week_52_low: Mapped[float | None] = mapped_column(Float, nullable=True)
    range_52w_pos: Mapped[float | None] = mapped_column(Float, nullable=True)

    rsi_14: Mapped[float | None] = mapped_column(Float, nullable=True)
    macd: Mapped[float | None] = mapped_column(Float, nullable=True)
    macd_signal: Mapped[float | None] = mapped_column(Float, nullable=True)
    macd_hist: Mapped[float | None] = mapped_column(Float, nullable=True)
    bb_upper: Mapped[float | None] = mapped_column(Float, nullable=True)
    bb_middle: Mapped[float | None] = mapped_column(Float, nullable=True)
    bb_lower: Mapped[float | None] = mapped_column(Float, nullable=True)
    volume_zscore: Mapped[float | None] = mapped_column(Float, nullable=True)

    sparkline_30d: Mapped[list[float] | None] = mapped_column(JSONB, nullable=True)
    data_as_of: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    instrument: Mapped["Instrument"] = relationship("Instrument", back_populates="snapshot")

    __table_args__ = (
        Index("idx_market_snapshots_change_1d", "change_1d_pct"),
        Index("idx_market_snapshots_mcap", "market_cap_cr"),
        Index("idx_market_snapshots_rel_vol", "rel_volume"),
        Index("idx_market_snapshots_rsi_14", "rsi_14"),
    )


class MTFDailySummary(Base):
    """Market-wide NSE/BSE Margin Trade Funding daily aggregate."""
    __tablename__ = "mtf_daily_summary"

    trade_date: Mapped[date] = mapped_column(Date, primary_key=True)
    total_book_cr: Mapped[float] = mapped_column(Float, nullable=False)
    nse_book_cr: Mapped[float] = mapped_column(Float, nullable=False)
    bse_book_cr: Mapped[float | None] = mapped_column(Float, nullable=True)
    fresh_buy_cr: Mapped[float | None] = mapped_column(Float, nullable=True)
    liquidated_cr: Mapped[float | None] = mapped_column(Float, nullable=True)
    net_flow_cr: Mapped[float | None] = mapped_column(Float, nullable=True)
    securities_count: Mapped[int] = mapped_column(Integer, nullable=False)
    source: Mapped[str] = mapped_column(String(50), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class MTFStockDaily(Base):
    """Per-stock daily NSE MTF book and crowding metrics."""
    __tablename__ = "mtf_stock_daily"

    symbol: Mapped[str] = mapped_column(String(32), primary_key=True)
    trade_date: Mapped[date] = mapped_column(Date, primary_key=True)
    mtf_book_cr: Mapped[float] = mapped_column(Float, nullable=False)
    fresh_buy_cr: Mapped[float | None] = mapped_column(Float, nullable=True)
    liquidated_cr: Mapped[float | None] = mapped_column(Float, nullable=True)
    net_flow_cr: Mapped[float | None] = mapped_column(Float, nullable=True)
    change_1d_cr: Mapped[float | None] = mapped_column(Float, nullable=True)
    change_1d_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    zscore_20d: Mapped[float | None] = mapped_column(Float, nullable=True)
    pct_of_mcap: Mapped[float | None] = mapped_column(Float, nullable=True)
    days_to_cover: Mapped[float | None] = mapped_column(Float, nullable=True)
    crowding_score: Mapped[float | None] = mapped_column(Float, nullable=True)

    __table_args__ = (
        Index("idx_mtf_stock_date_crowding", "trade_date", "crowding_score"),
        Index("idx_mtf_stock_date_zscore", "trade_date", "zscore_20d"),
    )
