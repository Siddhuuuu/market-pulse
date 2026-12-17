"""
SSE (Server-Sent Events) streaming routes.
Live price updates, alert feed, backtest progress.
EventSource compatible — no WebSocket needed.
"""
import asyncio
import json
from typing import AsyncGenerator
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
import structlog

from app.db.redis import get_redis
from app.api.deps import get_current_user
from app.models.user import User

logger = structlog.get_logger()
router = APIRouter(prefix="/stream", tags=["streaming"])


async def sse_event(data: dict, event: str = "message") -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


async def price_stream_generator(symbol: str, request: Request) -> AsyncGenerator[str, None]:
    """Stream live price updates from Redis Stream via SSE.
    Tracks active viewer count in Redis — this drives real-time scheduler priority,
    on top of the persistent watchlist baseline.
    """
    redis = await get_redis()
    stream_key = f"prices:{symbol}"
    last_id = "$"  # Only new messages

    viewer_key = f"active_viewers:{symbol}"
    await redis.incr(viewer_key)
    await redis.expire(viewer_key, 120)  # safety TTL in case of ungraceful disconnect

    # Send current snapshot first
    try:
        entries = await redis.xrevrange(stream_key, count=1)
        if entries:
            entry_id, fields = entries[0]
            yield await sse_event({
                "symbol": symbol,
                "price": float(fields.get("close", 0)),
                "source": fields.get("source", ""),
                "ts": fields.get("ts", ""),
                "rsi_14": float(fields["rsi_14"]) if fields.get("rsi_14") else None,
                "volume_zscore": float(fields["volume_zscore"]) if fields.get("volume_zscore") else None,
            }, event="price")
    except Exception:
        pass

    yield await sse_event({"connected": True, "symbol": symbol}, event="connected")

    try:
        while True:
            if await request.is_disconnected():
                break

            try:
                await redis.expire(viewer_key, 120)  # keep viewer TTL alive while connected

                entries = await redis.xread({stream_key: last_id}, count=10, block=5000)
                if entries:
                    stream_name, messages = entries[0]
                    for entry_id, fields in messages:
                        last_id = entry_id
                        safe_float = lambda k: float(fields[k]) if fields.get(k) else None
                        yield await sse_event({
                            "symbol": fields.get("symbol", symbol),
                            "price": safe_float("close"),
                            "open": safe_float("open"),
                            "high": safe_float("high"),
                            "low": safe_float("low"),
                            "volume": int(fields["volume"]) if fields.get("volume") else None,
                            "source": fields.get("source"),
                            "ts": fields.get("ts"),
                            "rsi_14": safe_float("rsi_14"),
                            "macd": safe_float("macd"),
                            "bb_upper": safe_float("bb_upper"),
                            "bb_lower": safe_float("bb_lower"),
                            "volume_zscore": safe_float("volume_zscore"),
                            "week_52_high": safe_float("week_52_high"),
                            "week_52_low": safe_float("week_52_low"),
                        }, event="price")
                else:
                    yield ": keepalive\n\n"  # SSE heartbeat

            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.error("sse.price_error", symbol=symbol, error=str(e))
                yield await sse_event({"error": str(e)}, event="error")
                await asyncio.sleep(2)
    finally:
        # Always decrement on disconnect — this is what makes priority track real demand
        try:
            remaining = await redis.decr(viewer_key)
            if remaining <= 0:
                await redis.delete(viewer_key)
        except Exception:
            pass


async def alert_stream_generator(user_id: str, request: Request) -> AsyncGenerator[str, None]:
    """Stream personal alerts from Redis Stream via SSE."""
    redis = await get_redis()
    stream_key = f"alerts:{user_id}"
    last_id = "$"

    # Send recent alerts first (last 10)
    try:
        entries = await redis.xrevrange(stream_key, count=10)
        for entry_id, fields in reversed(entries):
            if fields.get("data"):
                yield await sse_event(json.loads(fields["data"]), event="alert")
    except Exception:
        pass

    yield await sse_event({"connected": True}, event="connected")

    while True:
        if await request.is_disconnected():
            break
        try:
            entries = await redis.xread({stream_key: last_id}, count=10, block=5000)
            if entries:
                _, messages = entries[0]
                for entry_id, fields in messages:
                    last_id = entry_id
                    if fields.get("data"):
                        yield await sse_event(json.loads(fields["data"]), event="alert")
            else:
                yield ": keepalive\n\n"
        except asyncio.CancelledError:
            break
        except Exception as e:
            logger.error("sse.alert_error", user_id=user_id, error=str(e))
            await asyncio.sleep(2)


async def backtest_stream_generator(job_id: str, request: Request) -> AsyncGenerator[str, None]:
    """Stream backtest progress events via SSE."""
    redis = await get_redis()
    stream_key = f"backtest:{job_id}:progress"
    last_id = "0"  # Read all from beginning

    yield await sse_event({"connected": True, "job_id": job_id}, event="connected")

    while True:
        if await request.is_disconnected():
            break
        try:
            entries = await redis.xread({stream_key: last_id}, count=10, block=3000)
            if entries:
                _, messages = entries[0]
                for entry_id, fields in messages:
                    last_id = entry_id
                    pct = int(fields.get("pct", 0))
                    msg = fields.get("msg", "")
                    error = fields.get("error", "")

                    event_data = {"pct": pct, "message": msg}
                    if error:
                        event_data["error"] = True
                    yield await sse_event(event_data, event="progress")

                    if pct >= 100 or error:
                        return  # Done streaming
            else:
                yield ": keepalive\n\n"
        except asyncio.CancelledError:
            break
        except Exception as e:
            logger.error("sse.backtest_error", job_id=job_id, error=str(e))
            await asyncio.sleep(2)


# ─── Route handlers ───────────────────────────────────────────────────────────

@router.get("/prices/{symbol}")
async def stream_prices(symbol: str, request: Request):
    symbol = symbol.upper()
    return StreamingResponse(
        price_stream_generator(symbol, request),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )


@router.get("/alerts")
async def stream_alerts(
    request: Request,
    current_user: User = Depends(get_current_user),
):
    user_id = str(current_user.id)
    return StreamingResponse(
        alert_stream_generator(user_id, request),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )


@router.get("/backtest/{job_id}")
async def stream_backtest(
    job_id: str,
    request: Request,
    current_user: User = Depends(get_current_user),
):
    return StreamingResponse(
        backtest_stream_generator(job_id, request),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )
