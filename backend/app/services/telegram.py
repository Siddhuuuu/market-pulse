"""
Telegram delivery service.
Sends notifications via Telegram Bot API.
"""
import httpx
import structlog
from typing import Optional
from app.core.config import settings

logger = structlog.get_logger()

TELEGRAM_API = "https://api.telegram.org/bot{token}/{method}"


async def send_telegram_message(
    chat_id: str,
    text: str,
    parse_mode: str = "Markdown",
) -> bool:
    """Send a message to a Telegram chat. Returns True on success."""
    if not settings.TELEGRAM_BOT_TOKEN:
        logger.warning("telegram.no_token")
        return False

    url = TELEGRAM_API.format(token=settings.TELEGRAM_BOT_TOKEN, method="sendMessage")
    payload = {
        "chat_id": chat_id,
        "text": text,
        "parse_mode": parse_mode,
    }

    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.post(url, json=payload)
            data = resp.json()
            if not data.get("ok"):
                logger.warning("telegram.send_failed", error=data.get("description"))
                return False
            return True
    except Exception as e:
        logger.error("telegram.send_error", error=str(e))
        return False


async def send_test_message(chat_id: str) -> bool:
    return await send_telegram_message(
        chat_id,
        "✅ *MarketPulse* connected! You'll receive alerts here.\n\n"
        "_Test message — your alerts are active._",
    )


async def verify_telegram_chat(chat_id: str) -> bool:
    """Verify we can reach this chat ID."""
    return await send_test_message(chat_id)


async def get_bot_info() -> Optional[dict]:
    """Get bot username for display."""
    if not settings.TELEGRAM_BOT_TOKEN:
        return None
    url = TELEGRAM_API.format(token=settings.TELEGRAM_BOT_TOKEN, method="getMe")
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(url)
            data = resp.json()
            if data.get("ok"):
                return data["result"]
    except Exception:
        pass
    return None
