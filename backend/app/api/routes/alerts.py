from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, delete
from pydantic import BaseModel
from typing import Optional
import structlog

from app.db.session import get_db
from app.models.user import User
from app.models.alert import AlertRule, AlertLog
from app.api.deps import get_current_user

logger = structlog.get_logger()
router = APIRouter(prefix="/alerts", tags=["alerts"])


class AlertRuleRequest(BaseModel):
    rsi_oversold: bool = False
    rsi_overbought: bool = False
    volume_spike: bool = False
    macd_cross: bool = False
    bb_breakout: bool = False
    week_52_hl: bool = False
    composite_mode: str = "ANY"  # "ANY" or "ALL"
    active: bool = True


class AlertRuleResponse(BaseModel):
    id: str
    symbol: str
    rsi_oversold: bool
    rsi_overbought: bool
    volume_spike: bool
    macd_cross: bool
    bb_breakout: bool
    week_52_hl: bool
    composite_mode: str
    active: bool


@router.get("/rules")
async def get_all_rules(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(AlertRule).where(AlertRule.user_id == current_user.id)
    )
    rules = result.scalars().all()
    return [
        {
            "id": str(r.id),
            "symbol": r.symbol,
            "rsi_oversold": r.rsi_oversold,
            "rsi_overbought": r.rsi_overbought,
            "volume_spike": r.volume_spike,
            "macd_cross": r.macd_cross,
            "bb_breakout": r.bb_breakout,
            "week_52_hl": r.week_52_hl,
            "composite_mode": r.composite_mode,
            "active": r.active,
        }
        for r in rules
    ]


@router.get("/rules/{symbol}")
async def get_rule(
    symbol: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    symbol = symbol.upper()
    result = await db.execute(
        select(AlertRule).where(
            AlertRule.user_id == current_user.id,
            AlertRule.symbol == symbol,
        )
    )
    rule = result.scalar_one_or_none()
    if not rule:
        # Return empty rule (not error — UI uses this to show unchecked state)
        return {
            "symbol": symbol,
            "rsi_oversold": False,
            "rsi_overbought": False,
            "volume_spike": False,
            "macd_cross": False,
            "bb_breakout": False,
            "week_52_hl": False,
            "composite_mode": "ANY",
            "active": True,
        }

    return {
        "id": str(rule.id),
        "symbol": rule.symbol,
        "rsi_oversold": rule.rsi_oversold,
        "rsi_overbought": rule.rsi_overbought,
        "volume_spike": rule.volume_spike,
        "macd_cross": rule.macd_cross,
        "bb_breakout": rule.bb_breakout,
        "week_52_hl": rule.week_52_hl,
        "composite_mode": rule.composite_mode,
        "active": rule.active,
    }


@router.put("/rules/{symbol}")
async def upsert_rule(
    symbol: str,
    body: AlertRuleRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    symbol = symbol.upper()
    if body.composite_mode not in ("ANY", "ALL"):
        raise HTTPException(status_code=400, detail="composite_mode must be ANY or ALL")

    result = await db.execute(
        select(AlertRule).where(
            AlertRule.user_id == current_user.id,
            AlertRule.symbol == symbol,
        )
    )
    rule = result.scalar_one_or_none()

    if rule:
        rule.rsi_oversold = body.rsi_oversold
        rule.rsi_overbought = body.rsi_overbought
        rule.volume_spike = body.volume_spike
        rule.macd_cross = body.macd_cross
        rule.bb_breakout = body.bb_breakout
        rule.week_52_hl = body.week_52_hl
        rule.composite_mode = body.composite_mode
        rule.active = body.active
    else:
        rule = AlertRule(
            user_id=current_user.id,
            symbol=symbol,
            rsi_oversold=body.rsi_oversold,
            rsi_overbought=body.rsi_overbought,
            volume_spike=body.volume_spike,
            macd_cross=body.macd_cross,
            bb_breakout=body.bb_breakout,
            week_52_hl=body.week_52_hl,
            composite_mode=body.composite_mode,
            active=body.active,
        )
        db.add(rule)

    await db.commit()
    return {"symbol": symbol, "message": "Rules saved"}


@router.delete("/rules/{symbol}")
async def delete_rule(
    symbol: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    symbol = symbol.upper()
    await db.execute(
        delete(AlertRule).where(
            AlertRule.user_id == current_user.id,
            AlertRule.symbol == symbol,
        )
    )
    await db.commit()
    return {"message": "Alert rule deleted"}


@router.get("/log")
async def get_alert_log(
    limit: int = 50,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(AlertLog)
        .where(AlertLog.user_id == current_user.id)
        .order_by(AlertLog.triggered_at.desc())
        .limit(limit)
    )
    logs = result.scalars().all()
    return [
        {
            "id": str(log.id),
            "symbol": log.symbol,
            "signal_type": log.signal_type,
            "composite": log.composite,
            "source": log.source,
            "payload": log.payload,
            "triggered_at": log.triggered_at.isoformat(),
        }
        for log in logs
    ]
