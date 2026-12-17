"""
Backtest engine — 5 preset strategies (O(n) precomputed indicators).
Runs entirely against Postgres OHLCV history. Zero provider API calls.
Streams progress via Redis -> SSE.
"""
from dataclasses import dataclass
from typing import Optional
import numpy as np
import pandas as pd
from app.services.indicators import (
    compute_rsi_series,
    compute_macd_series,
    compute_bollinger_series,
    compute_sma_series,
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
    benchmark_symbol: str
    start_date: str
    end_date: str
    total_return_pct: float
    benchmark_return_pct: float
    alpha: float
    max_drawdown_pct: float
    sharpe_ratio: float
    win_rate: float
    total_trades: int
    equity_curve: list[dict]
    benchmark_curve: list[dict]
    trades: list[dict]
    best_trade: Optional[dict]
    worst_trade: Optional[dict]


def _bars_to_arrays(bars):
    closes = np.array([float(b.close) for b in bars], dtype=float)
    volumes = np.array([float(b.volume) for b in bars], dtype=float)
    dates = [b.ts.strftime("%Y-%m-%d") for b in bars]
    return closes, volumes, dates


def _compute_metrics(equity_curve: list[float], initial: float = 10000) -> dict:
    arr = np.array(equity_curve, dtype=float)
    total_return = (arr[-1] - initial) / initial * 100

    peak = np.maximum.accumulate(arr)
    drawdowns = (arr - peak) / peak * 100
    max_dd = float(np.min(drawdowns))

    daily_returns = np.diff(arr) / arr[:-1]
    if len(daily_returns) > 1 and np.std(daily_returns) > 0:
        sharpe = float(np.mean(daily_returns) / np.std(daily_returns) * np.sqrt(252))
    else:
        sharpe = 0.0

    return {
        "total_return_pct": round(float(total_return), 2),
        "max_drawdown_pct": round(max_dd, 2),
        "sharpe_ratio": round(sharpe, 2),
    }


def _compile_trades(trades: list[Trade]) -> tuple[list[dict], float, Optional[dict], Optional[dict]]:
    completed = [t for t in trades if t.exit_price is not None]
    trade_dicts = [
        {
            "entry_date": t.entry_date,
            "entry_price": round(t.entry_price, 2),
            "exit_date": t.exit_date,
            "exit_price": round(t.exit_price, 2) if t.exit_price is not None else None,
            "pnl": round(t.pnl, 2) if t.pnl else 0,
            "pnl_pct": round(t.pnl_pct, 2) if t.pnl_pct else 0,
        }
        for t in completed
    ]
    wins = [t for t in completed if t.pnl and t.pnl > 0]
    win_rate = len(wins) / len(completed) * 100 if completed else 0.0

    best = max(completed, key=lambda t: t.pnl_pct or 0, default=None)
    worst = min(completed, key=lambda t: t.pnl_pct or 0, default=None)

    best_dict = {
        "entry_date": best.entry_date,
        "entry_price": round(best.entry_price, 2),
        "exit_date": best.exit_date,
        "exit_price": round(best.exit_price, 2),
        "pnl_pct": round(best.pnl_pct, 2),
    } if best else None
    worst_dict = {
        "entry_date": worst.entry_date,
        "entry_price": round(worst.entry_price, 2),
        "exit_date": worst.exit_date,
        "exit_price": round(worst.exit_price, 2),
        "pnl_pct": round(worst.pnl_pct, 2),
    } if worst else None

    return trade_dicts, round(win_rate, 1), best_dict, worst_dict


def strategy_rsi_mean_reversion(bars, initial: float = 10000) -> tuple:
    """Buy when RSI < 30, sell when RSI > 70 (O(n) precomputed RSI)."""
    closes, _, dates = _bars_to_arrays(bars)
    rsi_arr = compute_rsi_series(closes, period=14)
    equity = initial
    equity_curve = []
    trades = []
    in_position = False
    entry_price = 0.0
    entry_date = ""

    for i in range(15, len(closes)):
        rsi = rsi_arr[i]
        if np.isnan(rsi):
            equity_curve.append(equity)
            continue

        if not in_position and rsi < 30:
            in_position = True
            entry_price = float(closes[i])
            entry_date = dates[i]
        elif in_position and rsi > 70:
            exit_price = float(closes[i])
            pnl_pct = (exit_price - entry_price) / entry_price * 100
            prev_eq = equity
            equity *= (1 + pnl_pct / 100)
            trades.append(Trade(
                entry_date=entry_date,
                entry_price=entry_price,
                exit_date=dates[i],
                exit_price=exit_price,
                action="SELL",
                pnl=equity - prev_eq,
                pnl_pct=pnl_pct,
            ))
            in_position = False

        equity_curve.append(equity)

    return equity_curve, trades


def strategy_macd_crossover(bars, initial: float = 10000) -> tuple:
    """Buy on MACD cross above signal; sell on cross below (O(n) precomputed MACD)."""
    closes, _, dates = _bars_to_arrays(bars)
    macd_arr, sig_arr, _ = compute_macd_series(closes)
    equity = initial
    equity_curve = []
    trades = []
    in_position = False
    entry_price = 0.0
    entry_date = ""
    prev_macd = prev_signal = None

    for i in range(40, len(closes)):
        macd = macd_arr[i]
        sig = sig_arr[i]
        if np.isnan(macd) or np.isnan(sig):
            equity_curve.append(equity)
            continue

        if prev_macd is not None and prev_signal is not None:
            crossed_up = prev_macd <= prev_signal and macd > sig
            crossed_down = prev_macd >= prev_signal and macd < sig

            if not in_position and crossed_up:
                in_position = True
                entry_price = float(closes[i])
                entry_date = dates[i]
            elif in_position and crossed_down:
                exit_price = float(closes[i])
                pnl_pct = (exit_price - entry_price) / entry_price * 100
                prev_eq = equity
                equity *= (1 + pnl_pct / 100)
                trades.append(Trade(
                    entry_date=entry_date,
                    entry_price=entry_price,
                    exit_date=dates[i],
                    exit_price=exit_price,
                    action="SELL",
                    pnl=equity - prev_eq,
                    pnl_pct=pnl_pct,
                ))
                in_position = False

        prev_macd, prev_signal = float(macd), float(sig)
        equity_curve.append(equity)

    return equity_curve, trades


def strategy_bollinger_bounce(bars, initial: float = 10000) -> tuple:
    """Buy at lower band, sell at upper band (O(n) precomputed Bollinger Bands)."""
    closes, _, dates = _bars_to_arrays(bars)
    upper_arr, _, lower_arr = compute_bollinger_series(closes, period=20, std_dev=2.0)
    equity = initial
    equity_curve = []
    trades = []
    in_position = False
    entry_price = 0.0
    entry_date = ""

    for i in range(20, len(closes)):
        bb_upper = upper_arr[i]
        bb_lower = lower_arr[i]
        if np.isnan(bb_upper) or np.isnan(bb_lower):
            equity_curve.append(equity)
            continue

        price = float(closes[i])
        if not in_position and price <= bb_lower:
            in_position = True
            entry_price = price
            entry_date = dates[i]
        elif in_position and price >= bb_upper:
            pnl_pct = (price - entry_price) / entry_price * 100
            prev_eq = equity
            equity *= (1 + pnl_pct / 100)
            trades.append(Trade(
                entry_date=entry_date,
                entry_price=entry_price,
                exit_date=dates[i],
                exit_price=price,
                action="SELL",
                pnl=equity - prev_eq,
                pnl_pct=pnl_pct,
            ))
            in_position = False

        equity_curve.append(equity)

    return equity_curve, trades


def strategy_golden_death_cross(bars, initial: float = 10000) -> tuple:
    """Buy on golden cross (50 > 200 MA), sell on death cross (O(n) precomputed SMAs)."""
    closes, _, dates = _bars_to_arrays(bars)
    ma50_arr = compute_sma_series(closes, 50)
    ma200_arr = compute_sma_series(closes, 200)
    equity = initial
    equity_curve = []
    trades = []
    in_position = False
    entry_price = 0.0
    entry_date = ""

    for i in range(200, len(closes)):
        ma50, ma200 = ma50_arr[i], ma200_arr[i]
        prev_ma50, prev_ma200 = ma50_arr[i - 1], ma200_arr[i - 1]
        if np.isnan(ma50) or np.isnan(ma200) or np.isnan(prev_ma50) or np.isnan(prev_ma200):
            equity_curve.append(equity)
            continue

        golden = prev_ma50 <= prev_ma200 and ma50 > ma200
        death = prev_ma50 >= prev_ma200 and ma50 < ma200
        price = float(closes[i])

        if not in_position and golden:
            in_position = True
            entry_price = price
            entry_date = dates[i]
        elif in_position and death:
            pnl_pct = (price - entry_price) / entry_price * 100
            prev_eq = equity
            equity *= (1 + pnl_pct / 100)
            trades.append(Trade(
                entry_date=entry_date,
                entry_price=entry_price,
                exit_date=dates[i],
                exit_price=price,
                action="SELL",
                pnl=equity - prev_eq,
                pnl_pct=pnl_pct,
            ))
            in_position = False

        equity_curve.append(equity)

    return equity_curve, trades


def strategy_volume_breakout(bars, initial: float = 10000) -> tuple:
    """Buy when price AND volume surge above 20-day averages (O(n) precomputed rolling stats)."""
    closes, volumes, dates = _bars_to_arrays(bars)
    s_close = pd.Series(closes, dtype=float)
    s_vol = pd.Series(volumes, dtype=float)

    # Shifted by 1 so window matches prior 20 sessions [i-20:i]
    price_ma_arr = s_close.rolling(20).mean().shift(1).to_numpy()
    price_std_arr = s_close.rolling(20).std(ddof=0).shift(1).to_numpy()
    vol_ma_arr = s_vol.rolling(20).mean().shift(1).to_numpy()

    equity = initial
    equity_curve = []
    trades = []
    in_position = False
    entry_price = 0.0
    entry_date = ""

    for i in range(25, len(closes)):
        price_ma = price_ma_arr[i]
        price_std = price_std_arr[i]
        vol_ma = vol_ma_arr[i]
        if np.isnan(price_ma) or np.isnan(price_std) or np.isnan(vol_ma):
            equity_curve.append(equity)
            continue

        price = float(closes[i])
        vol = float(volumes[i])
        price_breakout = price > price_ma + 1.5 * price_std
        vol_breakout = vol > vol_ma * 1.5

        if not in_position and price_breakout and vol_breakout:
            in_position = True
            entry_price = price
            entry_date = dates[i]
        elif in_position and price < price_ma:
            pnl_pct = (price - entry_price) / entry_price * 100
            prev_eq = equity
            equity *= (1 + pnl_pct / 100)
            trades.append(Trade(
                entry_date=entry_date,
                entry_price=entry_price,
                exit_date=dates[i],
                exit_price=price,
                action="SELL",
                pnl=equity - prev_eq,
                pnl_pct=pnl_pct,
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


def run_backtest(
    bars,
    benchmark_bars,
    strategy: str,
    benchmark_symbol: str = "NIFTY50",
) -> BacktestResult:
    """Run a strategy backtest and compute all metrics against the benchmark index."""
    if strategy not in STRATEGIES:
        raise ValueError(f"Unknown strategy: {strategy}. Choose from {list(STRATEGIES.keys())}")

    strategy_fn = STRATEGIES[strategy]
    initial = 10000.0

    equity_curve, trades = strategy_fn(bars, initial)
    if not equity_curve:
        raise ValueError("Insufficient data to run backtest")

    n_bars = len(bars)
    offset = n_bars - len(equity_curve)
    dated_equity = [
        {"date": bars[i + offset].ts.strftime("%Y-%m-%d"), "value": round(equity_curve[i], 2)}
        for i in range(len(equity_curve))
    ]

    bench_closes = np.array([float(b.close) for b in benchmark_bars], dtype=float)
    if len(bench_closes) > 0 and bench_closes[0] > 0:
        bench_equity_curve = initial * (bench_closes / bench_closes[0])
        bench_return = float((bench_equity_curve[-1] - initial) / initial * 100)
        bench_step = max(1, len(bench_equity_curve) // max(len(equity_curve), 1))
        dated_benchmark = [
            {"date": benchmark_bars[i].ts.strftime("%Y-%m-%d"), "value": round(float(bench_equity_curve[i]), 2)}
            for i in range(0, len(bench_equity_curve), bench_step)
        ]
    else:
        bench_return = 0.0
        dated_benchmark = []

    metrics = _compute_metrics(equity_curve, initial)
    trade_dicts, win_rate, best, worst = _compile_trades(trades)

    return BacktestResult(
        strategy=strategy,
        symbol=bars[0].symbol,
        benchmark_symbol=benchmark_symbol,
        start_date=bars[0].ts.strftime("%Y-%m-%d"),
        end_date=bars[-1].ts.strftime("%Y-%m-%d"),
        total_return_pct=metrics["total_return_pct"],
        benchmark_return_pct=round(bench_return, 2),
        alpha=round(metrics["total_return_pct"] - bench_return, 2),
        max_drawdown_pct=metrics["max_drawdown_pct"],
        sharpe_ratio=metrics["sharpe_ratio"],
        win_rate=win_rate,
        total_trades=len(trade_dicts),
        equity_curve=dated_equity,
        benchmark_curve=dated_benchmark,
        trades=trade_dicts,
        best_trade=best,
        worst_trade=worst,
    )
