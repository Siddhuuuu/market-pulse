from datetime import datetime, timezone
from typing import Optional
import httpx
import structlog
from app.providers.base import MarketDataProvider, OHLCVBar, TickerInfo, TokenBucket

logger = structlog.get_logger()

BASE_URL = "https://api.twelvedata.com"


class TwelveDataProvider(MarketDataProvider):
    """
    Twelve Data provider — 8 req/min free tier.
    Real-time capable. Third in the fallback chain.
    """
    name = "twelve_data"

    def __init__(self, api_key: str):
        self.api_key = api_key
        self.bucket = TokenBucket(capacity=8, refill_rate=8 / 60)

    def is_available(self) -> bool:
        return bool(self.api_key) and self.bucket.has_tokens()

    def get_token_status(self) -> dict:
        return {
            "provider": self.name,
            "remaining": self.bucket.remaining,
            "capacity": self.bucket.capacity_int,
            "status": "active" if self.is_available() else "exhausted" if not self.bucket.has_tokens() else "no_key",
        }

    async def _get(self, endpoint: str, params: dict) -> dict:
        params["apikey"] = self.api_key
        url = f"{BASE_URL}/{endpoint}"
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.get(url, params=params)
            resp.raise_for_status()
            data = resp.json()
            if data.get("status") == "error":
                raise Exception(f"Twelve Data error: {data.get('message')}")
            return data

    async def get_bars(self, symbol: str, limit: int = 50) -> list[OHLCVBar]:
        if not await self.bucket.acquire():
            raise Exception("Twelve Data tokens exhausted")

        try:
            data = await self._get("time_series", {
                "symbol": symbol,
                "interval": "1day",
                "outputsize": min(limit, 5000),
            })
            bars = []
            for item in reversed(data.get("values", [])):
                ts = datetime.strptime(item["datetime"], "%Y-%m-%d").replace(tzinfo=timezone.utc)
                bars.append(OHLCVBar(
                    symbol=symbol.upper(),
                    ts=ts,
                    open=float(item["open"]),
                    high=float(item["high"]),
                    low=float(item["low"]),
                    close=float(item["close"]),
                    volume=int(item.get("volume", 0)),
                    source=self.name,
                ))
            return bars[-limit:]
        except Exception as e:
            logger.warning("twelve_data.get_bars.failed", symbol=symbol, error=str(e))
            raise

    async def get_snapshot(self, symbol: str) -> Optional[OHLCVBar]:
        if not await self.bucket.acquire():
            return None
        try:
            data = await self._get("quote", {"symbol": symbol})
            ts = datetime.strptime(data["datetime"], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
            return OHLCVBar(
                symbol=symbol.upper(),
                ts=ts,
                open=float(data["open"]),
                high=float(data["high"]),
                low=float(data["low"]),
                close=float(data["close"]),
                volume=int(data.get("volume", 0)),
                source=self.name,
            )
        except Exception as e:
            logger.warning("twelve_data.snapshot.failed", symbol=symbol, error=str(e))
            return None

    async def search_tickers(self, query: str) -> list[TickerInfo]:
        if not await self.bucket.acquire():
            return []
        try:
            data = await self._get("symbol_search", {"symbol": query})
            results = []
            for item in data.get("data", [])[:5]:
                results.append(TickerInfo(
                    symbol=item["symbol"],
                    name=item["instrument_name"],
                    exchange=item["exchange"],
                    type=item.get("instrument_type", "stock").lower(),
                ))
            return results
        except Exception as e:
            logger.warning("twelve_data.search.failed", query=query, error=str(e))
            return []

    async def get_historical(self, symbol: str, start: str, end: str) -> list[OHLCVBar]:
        bars = await self.get_bars(symbol, limit=730)
        start_dt = datetime.strptime(start, "%Y-%m-%d").date()
        end_dt = datetime.strptime(end, "%Y-%m-%d").date()
        return [b for b in bars if start_dt <= b.ts.date() <= end_dt]
