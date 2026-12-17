from datetime import datetime, timezone
from typing import Optional
import httpx
import structlog
from app.providers.base import MarketDataProvider, OHLCVBar, TickerInfo, TokenBucket

logger = structlog.get_logger()

BASE_URL = "https://www.alphavantage.co/query"


class AlphaVantageProvider(MarketDataProvider):
    """
    Alpha Vantage provider — 25 req/day free tier.
    Solid historical data. Second in the fallback chain.
    """
    name = "alpha_vantage"

    def __init__(self, api_key: str):
        self.api_key = api_key
        # 25 req/day = 25 / 86400 per second
        self.bucket = TokenBucket(capacity=25, refill_rate=25 / 86400)

    def is_available(self) -> bool:
        return bool(self.api_key) and self.bucket.has_tokens()

    def get_token_status(self) -> dict:
        return {
            "provider": self.name,
            "remaining": self.bucket.remaining,
            "capacity": self.bucket.capacity_int,
            "status": "active" if self.is_available() else "exhausted" if not self.bucket.has_tokens() else "no_key",
        }

    async def _get(self, params: dict) -> dict:
        params["apikey"] = self.api_key
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.get(BASE_URL, params=params)
            resp.raise_for_status()
            data = resp.json()
            if "Note" in data:
                raise Exception("Alpha Vantage rate limit hit")
            if "Error Message" in data:
                raise Exception(f"Alpha Vantage error: {data['Error Message']}")
            return data

    async def get_bars(self, symbol: str, limit: int = 50) -> list[OHLCVBar]:
        if not await self.bucket.acquire():
            raise Exception("Alpha Vantage tokens exhausted")

        try:
            size = "full" if limit > 100 else "compact"
            data = await self._get({
                "function": "TIME_SERIES_DAILY",
                "symbol": symbol,
                "outputsize": size,
            })
            ts_data = data.get("Time Series (Daily)", {})
            bars = []
            for date_str, values in sorted(ts_data.items()):
                ts = datetime.strptime(date_str, "%Y-%m-%d").replace(tzinfo=timezone.utc)
                bars.append(OHLCVBar(
                    symbol=symbol.upper(),
                    ts=ts,
                    open=float(values["1. open"]),
                    high=float(values["2. high"]),
                    low=float(values["3. low"]),
                    close=float(values["4. close"]),
                    volume=int(values["5. volume"]),
                    source=self.name,
                ))
            return bars[-limit:]
        except Exception as e:
            logger.warning("alpha_vantage.get_bars.failed", symbol=symbol, error=str(e))
            raise

    async def get_snapshot(self, symbol: str) -> Optional[OHLCVBar]:
        bars = await self.get_bars(symbol, limit=1)
        return bars[-1] if bars else None

    async def search_tickers(self, query: str) -> list[TickerInfo]:
        if not await self.bucket.acquire():
            return []
        try:
            data = await self._get({
                "function": "SYMBOL_SEARCH",
                "keywords": query,
            })
            results = []
            for match in data.get("bestMatches", [])[:5]:
                results.append(TickerInfo(
                    symbol=match["1. symbol"],
                    name=match["2. name"],
                    exchange=match["4. region"],
                    type=match["3. type"].lower(),
                ))
            return results
        except Exception as e:
            logger.warning("alpha_vantage.search.failed", query=query, error=str(e))
            return []

    async def get_historical(self, symbol: str, start: str, end: str) -> list[OHLCVBar]:
        bars = await self.get_bars(symbol, limit=500)
        from datetime import date as dt_date
        start_dt = datetime.strptime(start, "%Y-%m-%d").date()
        end_dt = datetime.strptime(end, "%Y-%m-%d").date()
        return [b for b in bars if start_dt <= b.ts.date() <= end_dt]
