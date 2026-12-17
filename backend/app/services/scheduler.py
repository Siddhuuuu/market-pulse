"""
Priority scheduler — manages which tickers get fetched and at what frequency.
Hot tickers (many watchers) get refreshed every 12s.
Cold tickers get refreshed every 60-120s.
Uses Redis Sorted Set scored by (active_watchers * recency_weight).
"""
import time
import asyncio
import structlog
from datetime import datetime, timezone
from typing import Optional

from app.db.redis import get_redis, zset_update_score, zset_get_top, zset_remove
from app.core.config import settings

logger = structlog.get_logger()

SCHEDULER_QUEUE = "scheduler:queue"
TICKER_LAST_FETCH = "scheduler:last_fetch:{symbol}"
TICKER_WATCHERS = "scheduler:watchers:{symbol}"


class PriorityScheduler:
    """
    Maintains a Redis Sorted Set of tickers ordered by fetch priority.
    Score = active_watchers * recency_weight (higher = more urgent to fetch).
    """

    def __init__(self):
        self._running = False

    async def add_ticker(self, symbol: str, watcher_count: int = 1):
        redis = await get_redis()
        score = self._compute_score(watcher_count)
        await redis.set(TICKER_WATCHERS.format(symbol=symbol), watcher_count)
        await zset_update_score(redis, SCHEDULER_QUEUE, symbol, score)
        logger.info("scheduler.ticker_added", symbol=symbol, score=score)

    async def remove_ticker(self, symbol: str):
        redis = await get_redis()
        await zset_remove(redis, SCHEDULER_QUEUE, symbol)
        await redis.delete(TICKER_WATCHERS.format(symbol=symbol))
        await redis.delete(TICKER_LAST_FETCH.format(symbol=symbol))
        logger.info("scheduler.ticker_removed", symbol=symbol)

    async def update_watcher_count(self, symbol: str, count: int):
        redis = await get_redis()
        await redis.set(TICKER_WATCHERS.format(symbol=symbol), count)
        score = self._compute_score(count)
        await zset_update_score(redis, SCHEDULER_QUEUE, symbol, score)

    async def mark_fetched(self, symbol: str):
        """Reset score after fetch — ticker goes to back of queue."""
        redis = await get_redis()
        watcher_str = await redis.get(TICKER_WATCHERS.format(symbol=symbol))
        watcher_count = int(watcher_str) if watcher_str else 1
        # Decay score after fetch — recency_weight = 0 means cooldown starts now
        new_score = self._compute_score(watcher_count, just_fetched=True)
        await redis.set(TICKER_LAST_FETCH.format(symbol=symbol), time.time())
        await zset_update_score(redis, SCHEDULER_QUEUE, symbol, new_score)

    async def get_due_tickers(self, max_count: int = 10) -> list[str]:
        """Return tickers that are due for a fetch right now."""
        redis = await get_redis()
        all_tickers = await zset_get_top(redis, SCHEDULER_QUEUE, count=100)
        due = []
        now = time.time()

        for symbol, score in all_tickers:
            last_fetch_str = await redis.get(TICKER_LAST_FETCH.format(symbol=symbol))
            last_fetch = float(last_fetch_str) if last_fetch_str else 0
            watcher_str = await redis.get(TICKER_WATCHERS.format(symbol=symbol))
            watcher_count = int(watcher_str) if watcher_str else 1

            # Live SSE viewers count extra — someone looking at this RIGHT NOW
            # matters more than a stale watchlist entry. Each active tab = +5 effective watchers.
            viewer_str = await redis.get(f"active_viewers:{symbol}")
            live_viewers = int(viewer_str) if viewer_str else 0
            effective_watchers = watcher_count + (live_viewers * 5)

            interval = self._fetch_interval(effective_watchers)
            if now - last_fetch >= interval:
                due.append(symbol)

            if len(due) >= max_count:
                break

        return due

    async def get_all_tracked(self) -> list[tuple[str, int]]:
        """Return all tracked tickers with watcher counts."""
        redis = await get_redis()
        tickers = await zset_get_top(redis, SCHEDULER_QUEUE, count=500)
        result = []
        for symbol, _ in tickers:
            watcher_str = await redis.get(TICKER_WATCHERS.format(symbol=symbol))
            result.append((symbol, int(watcher_str) if watcher_str else 1))
        return result

    def _compute_score(self, watcher_count: int, just_fetched: bool = False) -> float:
        if just_fetched:
            return float(watcher_count) * 0.1  # deprioritize briefly after fetch
        return float(watcher_count) * time.time()  # higher = fetch sooner

    def _fetch_interval(self, watcher_count: int) -> int:
        if watcher_count >= settings.HOT_TICKER_THRESHOLD:
            return settings.HOT_FETCH_INTERVAL
        # Scale: 1 watcher = 120s, approaching threshold = 60s
        ratio = watcher_count / settings.HOT_TICKER_THRESHOLD
        return int(settings.COLD_FETCH_INTERVAL_MAX - ratio * (
            settings.COLD_FETCH_INTERVAL_MAX - settings.COLD_FETCH_INTERVAL
        ))

    async def get_stats(self) -> dict:
        redis = await get_redis()
        all_tickers = await zset_get_top(redis, SCHEDULER_QUEUE, count=500)
        hot = sum(1 for _, score in all_tickers if score > 10 * settings.HOT_TICKER_THRESHOLD)
        return {
            "total_tracked": len(all_tickers),
            "hot_tickers": hot,
            "cold_tickers": len(all_tickers) - hot,
        }


# Global singleton
scheduler = PriorityScheduler()
