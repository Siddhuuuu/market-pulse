"""
Signal engine — evaluates alert rules after every new price bar.
Consumes from Redis Streams independently of the SSE broker.
Fires Telegram notifications when composite conditions are met.
"""
import asyncio
import json
import structlog
from datetime import datetime, timezone
from typing import Optional

from app.db.redis import get_redis, stream_read_latest
from app.services.indicators import check_signals

logger = structlog.get_logger()


class SignalEngine:
    """
    Evaluates alert rules from DB and fires notifications.
    Runs as an independent async consumer — decoupled from ingestion.
    """

    async def evaluate_symbol(
        self,
        symbol: str,
        indicators: dict,
        price: float,
        source: str,
        db_session,
    ) -> list[dict]:
        """
        Evaluate all active alert rules for this symbol.
        Returns list of fired alert payloads.
        """
        from sqlalchemy import select
        from app.models.alert import AlertRule, AlertLog

        # Load indicator snapshot
        from app.services.indicators import IndicatorSnapshot
        ind = IndicatorSnapshot(
            rsi_14=indicators.get("rsi_14"),
            macd=indicators.get("macd"),
            macd_signal=indicators.get("macd_signal"),
            macd_hist=indicators.get("macd_hist"),
            bb_upper=indicators.get("bb_upper"),
            bb_middle=indicators.get("bb_middle"),
            bb_lower=indicators.get("bb_lower"),
            volume_zscore=indicators.get("volume_zscore"),
            week_52_high=indicators.get("week_52_high"),
            week_52_low=indicators.get("week_52_low"),
        )

        active_signals = check_signals(ind, price)

        # Get all active rules for this symbol
        result = await db_session.execute(
            select(AlertRule).where(
                AlertRule.symbol == symbol,
                AlertRule.active == True,
            )
        )
        rules = result.scalars().all()

        fired = []
        for rule in rules:
            triggered_signals = []

            # Check which signals from the rule are active
            rule_checks = {
                "rsi_oversold": rule.rsi_oversold,
                "rsi_overbought": rule.rsi_overbought,
                "volume_spike": rule.volume_spike,
                "macd_cross": rule.macd_cross,
                "bb_breakout": rule.bb_breakout,
                "week_52_hl": rule.week_52_hl,
            }
            enabled_signals = [k for k, v in rule_checks.items() if v]

            if not enabled_signals:
                continue

            for sig in enabled_signals:
                if active_signals.get(sig):
                    triggered_signals.append(sig)

            should_fire = False
            if rule.composite_mode == "ALL":
                should_fire = set(enabled_signals) == set(triggered_signals)
            else:  # ANY
                should_fire = len(triggered_signals) > 0

            if not should_fire:
                continue

            # Build payload
            payload = self._build_payload(symbol, price, ind, triggered_signals, source)
            is_composite = len(triggered_signals) > 1

            # Log to DB
            alert_log = AlertLog(
                user_id=rule.user_id,
                symbol=symbol,
                signal_type="+".join(triggered_signals),
                composite=is_composite,
                source=source,
                payload=payload,
            )
            db_session.add(alert_log)

            fired.append({
                "user_id": str(rule.user_id),
                "symbol": symbol,
                "payload": payload,
                "composite": is_composite,
            })

        if fired:
            await db_session.commit()

        return fired

    def _build_payload(
        self,
        symbol: str,
        price: float,
        indicators,
        triggered: list[str],
        source: str,
    ) -> dict:
        payload = {
            "symbol": symbol,
            "price": price,
            "source": source,
            "signals": triggered,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
        if indicators.rsi_14 is not None:
            payload["rsi"] = indicators.rsi_14
        if indicators.volume_zscore is not None:
            payload["volume_zscore"] = indicators.volume_zscore
        if indicators.week_52_high is not None:
            payload["week_52_high"] = indicators.week_52_high
        if indicators.week_52_low is not None:
            payload["week_52_low"] = indicators.week_52_low
        if indicators.bb_upper is not None:
            payload["bb_upper"] = indicators.bb_upper
            payload["bb_lower"] = indicators.bb_lower
        return payload

    def format_telegram_message(self, payload: dict) -> str:
        """Format a Telegram-ready notification message."""
        symbol = payload["symbol"]
        price = payload["price"]
        signals = payload.get("signals", [])
        source = payload.get("source", "unknown")
        timestamp = payload.get("timestamp", "")

        signal_emoji = {
            "rsi_oversold": "📉",
            "rsi_overbought": "📈",
            "volume_spike": "🔊",
            "macd_cross": "🔀",
            "bb_breakout": "💥",
            "week_52_hl": "⭐",
        }
        signal_names = {
            "rsi_oversold": f"RSI Oversold ({payload.get('rsi', '?'):.1f})",
            "rsi_overbought": f"RSI Overbought ({payload.get('rsi', '?'):.1f})",
            "volume_spike": f"Volume Spike (+{payload.get('volume_zscore', 0):.1f}σ)",
            "macd_cross": "MACD Crossover",
            "bb_breakout": "Bollinger Band Breakout",
            "week_52_hl": "Near 52-Week High/Low",
        }

        from zoneinfo import ZoneInfo

        is_composite = len(signals) > 1
        header_emoji = "🟣" if is_composite else ("📉" if "oversold" in str(signals) else "📈")

        ts_label = timestamp[:16].replace("T", " ") + " IST"
        if timestamp:
            try:
                dt = datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                ts_label = dt.astimezone(ZoneInfo("Asia/Kolkata")).strftime("%d %b %Y, %I:%M %p IST")
            except Exception:
                pass

        lines = [
            f"{header_emoji} *{symbol}* — {'Composite Signal' if is_composite else 'Signal Alert'}",
            f"Price: *₹{price:,.2f}*",
        ]

        for sig in signals:
            e = signal_emoji.get(sig, "•")
            n = signal_names.get(sig, sig)
            lines.append(f"{e} {n}")

        lines.append(f"\n_via {source} · {ts_label}_")

        return "\n".join(lines)


signal_engine = SignalEngine()
