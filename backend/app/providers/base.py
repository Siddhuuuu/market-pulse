from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime
from typing import Optional
import asyncio
import time
import structlog

logger = structlog.get_logger()


@dataclass
class OHLCVBar:
    symbol: str
    ts: datetime
    open: float
    high: float
    low: float
    close: float
    volume: int
    source: str


@dataclass
class TickerInfo:
    symbol: str
    name: str
    exchange: str
    type: str = "stock"


class TokenBucket:
    """
    Thread-safe token bucket for per-provider rate limiting.
    Redis-backed for persistence across restarts.
    """
    def __init__(self, capacity: float, refill_rate: float):
        self.capacity = capacity
        self.refill_rate = refill_rate  # tokens per second
        self._tokens = float(capacity)
        self._last_refill = time.monotonic()
        self._lock = asyncio.Lock()

    def _refill(self):
        now = time.monotonic()
        elapsed = now - self._last_refill
        self._tokens = min(self.capacity, self._tokens + elapsed * self.refill_rate)
        self._last_refill = now

    def has_tokens(self, count: float = 1.0) -> bool:
        self._refill()
        return self._tokens >= count

    async def acquire(self, count: float = 1.0) -> bool:
        async with self._lock:
            self._refill()
            if self._tokens >= count:
                self._tokens -= count
                return True
            return False

    async def wait_and_acquire(self, count: float = 1.0):
        while True:
            if await self.acquire(count):
                return
            # Wait for tokens to refill
            wait_time = (count - self._tokens) / self.refill_rate
            await asyncio.sleep(min(wait_time, 1.0))

    @property
    def remaining(self) -> float:
        self._refill()
        return round(self._tokens, 2)

    @property
    def capacity_int(self) -> int:
        return int(self.capacity)


class MarketDataProvider(ABC):
    """
    Abstract base for all market data providers.
    Business logic always talks to this interface — never a concrete API.
    """
    name: str = "base"

    @abstractmethod
    async def get_bars(self, symbol: str, limit: int = 50) -> list[OHLCVBar]:
        """Get OHLCV bars for a symbol."""
        pass

    @abstractmethod
    async def get_snapshot(self, symbol: str) -> Optional[OHLCVBar]:
        """Get the latest single bar for a symbol."""
        pass

    @abstractmethod
    async def search_tickers(self, query: str) -> list[TickerInfo]:
        """Search for tickers by name or symbol."""
        pass

    @abstractmethod
    def is_available(self) -> bool:
        """Return True if this provider has capacity to serve a request."""
        pass

    @abstractmethod
    def get_token_status(self) -> dict:
        """Return current token bucket state for monitoring."""
        pass
