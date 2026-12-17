import redis.asyncio as aioredis
from redis.asyncio import Redis
from app.core.config import settings
from typing import Optional
import json

_redis_client: Optional[Redis] = None


async def get_redis() -> Redis:
    global _redis_client
    if _redis_client is None:
        kwargs = {
            "encoding": "utf-8",
            "decode_responses": True,
            "health_check_interval": 30,
        }
        if settings.REDIS_URL.startswith("rediss://"):
            kwargs["ssl_cert_reqs"] = None
        _redis_client = aioredis.from_url(settings.REDIS_URL, **kwargs)
    return _redis_client


async def close_redis():
    global _redis_client
    if _redis_client:
        await _redis_client.aclose()
        _redis_client = None


# ─── Stream helpers ──────────────────────────────────────────────────────────

async def stream_publish(redis: Redis, stream_key: str, data: dict, maxlen: int = 200):
    """Publish to a Redis Stream with MAXLEN trimming."""
    await redis.xadd(stream_key, data, maxlen=maxlen, approximate=True)


async def stream_read_latest(redis: Redis, stream_key: str, count: int = 50) -> list[dict]:
    """Read latest N entries from a stream."""
    entries = await redis.xrevrange(stream_key, count=count)
    result = []
    for entry_id, fields in entries:
        fields["_id"] = entry_id
        result.append(fields)
    return list(reversed(result))


# ─── Hash helpers ─────────────────────────────────────────────────────────────

async def hash_set(redis: Redis, key: str, data: dict):
    serialized = {k: json.dumps(v) if not isinstance(v, str) else v for k, v in data.items()}
    await redis.hset(key, mapping=serialized)
    await redis.expire(key, 3600)


async def hash_get(redis: Redis, key: str) -> Optional[dict]:
    data = await redis.hgetall(key)
    if not data:
        return None
    result = {}
    for k, v in data.items():
        try:
            result[k] = json.loads(v)
        except (json.JSONDecodeError, TypeError):
            result[k] = v
    return result


# ─── Sorted set helpers (scheduler queue) ────────────────────────────────────

async def zset_update_score(redis: Redis, key: str, member: str, score: float):
    await redis.zadd(key, {member: score})


async def zset_get_top(redis: Redis, key: str, count: int = 100) -> list[tuple[str, float]]:
    return await redis.zrevrange(key, 0, count - 1, withscores=True)


async def zset_remove(redis: Redis, key: str, member: str):
    await redis.zrem(key, member)
