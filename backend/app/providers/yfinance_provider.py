from datetime import datetime, timezone
from typing import Optional
import yfinance as yf
import structlog
from app.providers.base import MarketDataProvider, OHLCVBar, TickerInfo, TokenBucket

logger = structlog.get_logger()


class YFinanceProvider(MarketDataProvider):
    name = "yfinance"

    def __init__(self):
        self.bucket = TokenBucket(capacity=10, refill_rate=10 / 60)

    def is_available(self) -> bool:
        return self.bucket.has_tokens()

    def get_token_status(self) -> dict:
        return {
            "provider": self.name,
            "remaining": self.bucket.remaining,
            "capacity": self.bucket.capacity_int,
            "status": "active" if self.is_available() else "exhausted",
        }

    def _normalize_symbol(self, symbol: str) -> str:
        """Convert BTC -> BTC-USD, ETH -> ETH-USD for crypto."""
        crypto = ["BTC","ETH","SOL","BNB","XRP","ADA","DOGE","AVAX","DOT","MATIC"]
        if symbol.upper() in crypto:
            return f"{symbol.upper()}-USD"
        return symbol.upper()

    async def get_bars(self, symbol: str, limit: int = 50) -> list[OHLCVBar]:
        await self.bucket.wait_and_acquire()
        ysymbol = self._normalize_symbol(symbol)
        try:
            ticker = yf.Ticker(ysymbol)
            period = "2y" if limit > 100 else "1mo"
            df = ticker.history(period=period, interval="1d")
            if df.empty:
                return []
            bars = []
            for ts, row in df.tail(limit).iterrows():
                ts_aware = ts.to_pydatetime()
                if ts_aware.tzinfo is None:
                    ts_aware = ts_aware.replace(tzinfo=timezone.utc)
                bars.append(OHLCVBar(
                    symbol=symbol.upper(),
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
            ticker = yf.Ticker(query.upper())
            info = ticker.info
            if info and info.get("symbol"):
                return [TickerInfo(
                    symbol=info["symbol"],
                    name=info.get("longName", info["symbol"]),
                    exchange=info.get("exchange", ""),
                )]
        except Exception:
            pass
        return []

    async def get_historical(self, symbol: str, start: str, end: str) -> list[OHLCVBar]:
        await self.bucket.wait_and_acquire()
        ysymbol = self._normalize_symbol(symbol)
        try:
            ticker = yf.Ticker(ysymbol)
            df = ticker.history(start=start, end=end, interval="1d")
            if df.empty:
                return []
            bars = []
            for ts, row in df.iterrows():
                ts_aware = ts.to_pydatetime()
                if ts_aware.tzinfo is None:
                    ts_aware = ts_aware.replace(tzinfo=timezone.utc)
                bars.append(OHLCVBar(
                    symbol=symbol.upper(),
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
