"""
Backtest engine — 5 preset strategies.
Runs entirely against Postgres OHLCV history. Zero provider API calls.
Streams progress via Redis → SSE.
"""
from dataclasses import dataclass, field
from typing import Optional
import numpy as np
from app.services.indicators import (
    compute_rsi, compute_macd, compute_bollinger_bands, compute_ema
)


@dataclass
class Trade:
    entry_date: str
    entry_price: float
    exit_date: Optional[str]
    exit_price: Optional[float]
    action: str  # "BUY" or "SELL"
    pnl: Optional[float] = None
    pnl_pct: Optional[float] = None


@dataclass
class BacktestResult:
    strategy: str
    symbol: str
    start_date: str
    end_date: str
    total_return_pct: float
    spy_return_pct: float
    alpha: float
    max_drawdown_pct: float
    sharpe_ratio: float
    win_rate: float
    total_trades: int
    equity_curve: list[dict]
    spy_curve: list[dict]
    trades: list[dict]
    best_trade: Optional[dict]
    worst_trade: Optional[dict]


def _bars_to_arrays(bars):
    closes = np.array([float(b.close) for b in bars])
    volumes = np.array([float(b.volume) for b in bars])
    dates = [b.ts.strftime("%Y-%m-%d") for b in bars]
    return closes, volumes, dates


def _compute_metrics(equity_curve: list[float], initial: float = 10000) -> dict:
    arr = np.array(equity_curve)
    total_return = (arr[-1] - initial) / initial * 100

    # Max drawdown
    peak = np.maximum.accumulate(arr)
    drawdowns = (arr - peak) / peak * 100
    max_dd = float(np.min(drawdowns))

    # Sharpe ratio (annualized, assuming 252 trading days, rf=0)
    daily_returns = np.diff(arr) / arr[:-1]
    if len(daily_returns) > 1 and np.std(daily_returns) > 0:
        sharpe = float(np.mean(daily_returns) / np.std(daily_returns) * np.sqrt(252))
    else:
        sharpe = 0.0

    return {
        "total_return_pct": round(total_return, 2),
        "max_drawdown_pct": round(max_dd, 2),
        "sharpe_ratio": round(sharpe, 2),
    }


def _compile_trades(trades: list[Trade]) -> tuple[list[dict], float, dict, dict]:
    completed = [t for t in trades if t.exit_price is not None]
    trade_dicts = [
        {
            "entry_date": t.entry_date,
            "entry_price": t.entry_price,
            "exit_date": t.exit_date,
            "exit_price": t.exit_price,
            "pnl": round(t.pnl, 2) if t.pnl else 0,
            "pnl_pct": round(t.pnl_pct, 2) if t.pnl_pct else 0,
        }
        for t in completed
    ]
    wins = [t for t in completed if t.pnl and t.pnl > 0]
    win_rate = len(wins) / len(completed) * 100 if completed else 0

    best = max(completed, key=lambda t: t.pnl or 0, default=None)
    worst = min(completed, key=lambda t: t.pnl or 0, default=None)

    best_dict = {
        "entry_date": best.entry_date, "entry_price": best.entry_price,
        "exit_date": best.exit_date, "exit_price": best.exit_price,
        "pnl_pct": round(best.pnl_pct, 2)
    } if best else None
    worst_dict = {
        "entry_date": worst.entry_date, "entry_price": worst.entry_price,
        "exit_date": worst.exit_date, "exit_price": worst.exit_price,
        "pnl_pct": round(worst.pnl_pct, 2)
    } if worst else None

    return trade_dicts, round(win_rate, 1), best_dict, worst_dict


def strategy_rsi_mean_reversion(bars, initial: float = 10000) -> tuple:
    """Buy when RSI < 30, sell when RSI > 70."""
    closes, volumes, dates = _bars_to_arrays(bars)
    equity = initial
    equity_curve = []
    trades = []
    in_position = False
    entry_price = 0.0
    entry_date = ""

    for i in range(15, len(closes)):
        rsi = compute_rsi(closes[:i + 1])
        if rsi is None:
            equity_curve.append(equity)
            continue

        if not in_position and rsi < 30:
            in_position = True
            entry_price = closes[i]
            entry_date = dates[i]
        elif in_position and rsi > 70:
            exit_price = closes[i]
            pnl_pct = (exit_price - entry_price) / entry_price * 100
            equity *= (1 + pnl_pct / 100)
            trades.append(Trade(
                entry_date=entry_date, entry_price=entry_price,
                exit_date=dates[i], exit_price=exit_price,
                action="SELL", pnl=equity - initial, pnl_pct=pnl_pct
            ))
            in_position = False

        equity_curve.append(equity)

    return equity_curve, trades


def strategy_macd_crossover(bars, initial: float = 10000) -> tuple:
    """Buy on MACD cross above signal; sell on cross below."""
    closes, _, dates = _bars_to_arrays(bars)
    equity = initial
    equity_curve = []
    trades = []
    in_position = False
    entry_price = 0.0
    entry_date = ""
    prev_macd = prev_signal = None

    for i in range(40, len(closes)):
        macd, sig, _ = compute_macd(closes[:i + 1])
        if macd is None or sig is None:
            equity_curve.append(equity)
            continue

        if prev_macd is not None:
            crossed_up = prev_macd <= prev_signal and macd > sig
            crossed_down = prev_macd >= prev_signal and macd < sig

            if not in_position and crossed_up:
                in_position = True
                entry_price = closes[i]
                entry_date = dates[i]
            elif in_position and crossed_down:
                exit_price = closes[i]
                pnl_pct = (exit_price - entry_price) / entry_price * 100
                equity *= (1 + pnl_pct / 100)
                trades.append(Trade(
                    entry_date=entry_date, entry_price=entry_price,
                    exit_date=dates[i], exit_price=exit_price,
                    action="SELL", pnl=equity - initial, pnl_pct=pnl_pct
                ))
                in_position = False

        prev_macd, prev_signal = macd, sig
        equity_curve.append(equity)

    return equity_curve, trades


def strategy_bollinger_bounce(bars, initial: float = 10000) -> tuple:
    """Buy at lower band, sell at upper band."""
    closes, _, dates = _bars_to_arrays(bars)
    equity = initial
    equity_curve = []
    trades = []
    in_position = False
    entry_price = 0.0
    entry_date = ""

    for i in range(20, len(closes)):
        bb_upper, _, bb_lower = compute_bollinger_bands(closes[:i + 1])
        if bb_upper is None:
            equity_curve.append(equity)
            continue

        price = closes[i]
        if not in_position and price <= bb_lower:
            in_position = True
            entry_price = price
            entry_date = dates[i]
        elif in_position and price >= bb_upper:
            pnl_pct = (price - entry_price) / entry_price * 100
            equity *= (1 + pnl_pct / 100)
            trades.append(Trade(
                entry_date=entry_date, entry_price=entry_price,
                exit_date=dates[i], exit_price=price,
                action="SELL", pnl=equity - initial, pnl_pct=pnl_pct
            ))
            in_position = False

        equity_curve.append(equity)

    return equity_curve, trades


def strategy_golden_death_cross(bars, initial: float = 10000) -> tuple:
    """Buy on golden cross (50 > 200 MA), sell on death cross."""
    closes, _, dates = _bars_to_arrays(bars)
    equity = initial
    equity_curve = []
    trades = []
    in_position = False
    entry_price = 0.0
    entry_date = ""

    for i in range(200, len(closes)):
        ma50 = float(np.mean(closes[i - 50:i + 1]))
        ma200 = float(np.mean(closes[i - 200:i + 1]))
        prev_ma50 = float(np.mean(closes[i - 51:i]))
        prev_ma200 = float(np.mean(closes[i - 201:i - 1])) if i > 200 else ma200

        golden = prev_ma50 <= prev_ma200 and ma50 > ma200
        death = prev_ma50 >= prev_ma200 and ma50 < ma200
        price = closes[i]

        if not in_position and golden:
            in_position = True
            entry_price = price
            entry_date = dates[i]
        elif in_position and death:
            pnl_pct = (price - entry_price) / entry_price * 100
            equity *= (1 + pnl_pct / 100)
            trades.append(Trade(
                entry_date=entry_date, entry_price=entry_price,
                exit_date=dates[i], exit_price=price,
                action="SELL", pnl=equity - initial, pnl_pct=pnl_pct
            ))
            in_position = False

        equity_curve.append(equity)

    return equity_curve, trades


def strategy_volume_breakout(bars, initial: float = 10000) -> tuple:
    """Buy when price AND volume surge above 20-day averages."""
    closes, volumes, dates = _bars_to_arrays(bars)
    equity = initial
    equity_curve = []
    trades = []
    in_position = False
    entry_price = 0.0
    entry_date = ""

    for i in range(25, len(closes)):
        price_window = closes[i - 20:i]
        vol_window = volumes[i - 20:i]
        price_ma = float(np.mean(price_window))
        vol_ma = float(np.mean(vol_window))
        price_std = float(np.std(price_window))

        price = closes[i]
        vol = volumes[i]
        price_breakout = price > price_ma + 1.5 * price_std
        vol_breakout = vol > vol_ma * 1.5

        if not in_position and price_breakout and vol_breakout:
            in_position = True
            entry_price = price
            entry_date = dates[i]
        elif in_position and price < price_ma:
            pnl_pct = (price - entry_price) / entry_price * 100
            equity *= (1 + pnl_pct / 100)
            trades.append(Trade(
                entry_date=entry_date, entry_price=entry_price,
                exit_date=dates[i], exit_price=price,
                action="SELL", pnl=equity - initial, pnl_pct=pnl_pct
            ))
            in_position = False

        equity_curve.append(equity)

    return equity_curve, trades


STRATEGIES = {
    "rsi_mean_reversion": strategy_rsi_mean_reversion,
    "macd_crossover": strategy_macd_crossover,
    "bollinger_bounce": strategy_bollinger_bounce,
    "golden_death_cross": strategy_golden_death_cross,
    "volume_breakout": strategy_volume_breakout,
}


def run_backtest(bars, spy_bars, strategy: str) -> BacktestResult:
    """Run a strategy backtest and compute all metrics."""
    if strategy not in STRATEGIES:
        raise ValueError(f"Unknown strategy: {strategy}. Choose from {list(STRATEGIES.keys())}")

    strategy_fn = STRATEGIES[strategy]
    initial = 10000.0

    # Run strategy
    equity_curve, trades = strategy_fn(bars, initial)
    if not equity_curve:
        raise ValueError("Insufficient data to run backtest")

    # Build equity curve with dates
    n_bars = len(bars)
    offset = n_bars - len(equity_curve)
    dated_equity = [
        {"date": bars[i + offset].ts.strftime("%Y-%m-%d"), "value": round(equity_curve[i], 2)}
        for i in range(len(equity_curve))
    ]

    # SPY benchmark
    spy_closes = np.array([float(b.close) for b in spy_bars])
    if len(spy_closes) > 0:
        spy_initial = initial
        spy_equity_curve = initial * (spy_closes / spy_closes[0])
        spy_return = (spy_equity_curve[-1] - spy_initial) / spy_initial * 100
        # Align SPY curve length to strategy curve
        spy_step = max(1, len(spy_equity_curve) // max(len(equity_curve), 1))
        dated_spy = [
            {"date": spy_bars[i].ts.strftime("%Y-%m-%d"), "value": round(float(spy_equity_curve[i]), 2)}
            for i in range(0, len(spy_equity_curve), spy_step)
        ]
    else:
        spy_return = 0.0
        dated_spy = []

    metrics = _compute_metrics(equity_curve, initial)
    trade_dicts, win_rate, best, worst = _compile_trades(trades)

    return BacktestResult(
        strategy=strategy,
        symbol=bars[0].symbol,
        start_date=bars[0].ts.strftime("%Y-%m-%d"),
        end_date=bars[-1].ts.strftime("%Y-%m-%d"),
        total_return_pct=metrics["total_return_pct"],
        spy_return_pct=round(spy_return, 2),
        alpha=round(metrics["total_return_pct"] - spy_return, 2),
        max_drawdown_pct=metrics["max_drawdown_pct"],
        sharpe_ratio=metrics["sharpe_ratio"],
        win_rate=win_rate,
        total_trades=len(trade_dicts),
        equity_curve=dated_equity,
        spy_curve=dated_spy,
        trades=trade_dicts,
        best_trade=best,
        worst_trade=worst,
    )
