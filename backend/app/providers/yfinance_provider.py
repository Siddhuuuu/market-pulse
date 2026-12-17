import asyncio
from datetime import datetime, timedelta, timezone
from typing import Optional
import yfinance as yf
import structlog
from sqlalchemy import select
from app.providers.base import MarketDataProvider, OHLCVBar, TickerInfo, TokenBucket
from app.data.india_universe import resolve_yf_symbol
from app.db.session import AsyncSessionLocal
from app.models.india import Instrument

logger = structlog.get_logger()


class YFinanceProvider(MarketDataProvider):
    name = "yfinance"

    def __init__(self):
        self.bucket = TokenBucket(capacity=10, refill_rate=10 / 60)
        self._symbol_cache: dict[str, str] = {}

    def is_available(self) -> bool:
        return self.bucket.has_tokens()

    def get_token_status(self) -> dict:
        return {
            "provider": self.name,
            "remaining": self.bucket.remaining,
            "capacity": self.bucket.capacity_int,
            "status": "active" if self.is_available() else "exhausted",
        }

    async def _resolve_yf_symbol(self, symbol: str) -> str:
        clean = symbol.strip().upper()
        if clean in self._symbol_cache:
            return self._symbol_cache[clean]
        try:
            async with AsyncSessionLocal() as db:
                res = await db.execute(select(Instrument.yf_symbol).where(Instrument.symbol == clean))
                yf_sym = res.scalar_one_or_none()
                if yf_sym:
                    self._symbol_cache[clean] = yf_sym
                    return yf_sym
        except Exception:
            pass
        resolved = resolve_yf_symbol(clean)
        self._symbol_cache[clean] = resolved
        return resolved

    @staticmethod
    def _history_sync(ysymbol: str, **kwargs):
        return yf.Ticker(ysymbol).history(**kwargs)

    @staticmethod
    def _info_sync(ysymbol: str) -> dict:
        return yf.Ticker(ysymbol).info or {}

    async def get_bars(self, symbol: str, limit: int = 50) -> list[OHLCVBar]:
        await self.bucket.wait_and_acquire()
        clean = symbol.strip().upper()
        ysymbol = await self._resolve_yf_symbol(clean)
        try:
            period = "2y" if limit > 100 else "1mo"
            df = await asyncio.to_thread(self._history_sync, ysymbol, period=period, interval="1d")
            if df.empty:
                return []
            bars = []
            for ts, row in df.tail(limit).iterrows():
                ts_raw = ts.to_pydatetime()
                ts_raw = ts_raw.replace(tzinfo=timezone.utc) if ts_raw.tzinfo is None else ts_raw.astimezone(timezone.utc)
                d = (ts_raw + timedelta(hours=5, minutes=30)).date() if (ts_raw.hour == 18 and ts_raw.minute == 30) else ts_raw.date()
                ts_aware = datetime(d.year, d.month, d.day, 10, 0, tzinfo=timezone.utc)
                bars.append(OHLCVBar(
                    symbol=clean,
                    ts=ts_aware,
                    open=float(row["Open"]),
                    high=float(row["High"]),
                    low=float(row["Low"]),
                    close=float(row["Close"]),
                    volume=int(row["Volume"]),
                    source=self.name,
                ))
            return bars
        except Exception as e:
            logger.warning("yfinance.get_bars.failed", symbol=ysymbol, error=str(e))
            return []

    async def get_snapshot(self, symbol: str) -> Optional[OHLCVBar]:
        bars = await self.get_bars(symbol, limit=1)
        return bars[-1] if bars else None

    async def search_tickers(self, query: str) -> list[TickerInfo]:
        await self.bucket.wait_and_acquire()
        try:
            ysymbol = await self._resolve_yf_symbol(query)
            info = await asyncio.to_thread(self._info_sync, ysymbol)
            if info and info.get("symbol"):
                return [TickerInfo(
                    symbol=query.strip().upper(),
                    name=info.get("longName", info["symbol"]),
                    exchange=info.get("exchange", "NSE"),
                )]
        except Exception:
            pass
        return []

    async def get_historical(self, symbol: str, start: str, end: str) -> list[OHLCVBar]:
        await self.bucket.wait_and_acquire()
        clean = symbol.strip().upper()
        ysymbol = await self._resolve_yf_symbol(clean)
        try:
            df = await asyncio.to_thread(self._history_sync, ysymbol, start=start, end=end, interval="1d")
            if df.empty:
                return []
            bars = []
            for ts, row in df.iterrows():
                ts_raw = ts.to_pydatetime()
                ts_raw = ts_raw.replace(tzinfo=timezone.utc) if ts_raw.tzinfo is None else ts_raw.astimezone(timezone.utc)
                d = (ts_raw + timedelta(hours=5, minutes=30)).date() if (ts_raw.hour == 18 and ts_raw.minute == 30) else ts_raw.date()
                ts_aware = datetime(d.year, d.month, d.day, 10, 0, tzinfo=timezone.utc)
                bars.append(OHLCVBar(
                    symbol=clean,
                    ts=ts_aware,
                    open=float(row["Open"]),
                    high=float(row["High"]),
                    low=float(row["Low"]),
                    close=float(row["Close"]),
                    volume=int(row["Volume"]),
                    source=self.name,
                ))
            return bars
        except Exception as e:
            logger.warning("yfinance.get_historical.failed", symbol=ysymbol, error=str(e))
            return []
