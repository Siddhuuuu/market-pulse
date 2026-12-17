"""
Indicator engine — computes all technical indicators from OHLCV bars.
Pure Python + numpy/pandas, no external TA library dependencies.
Incremental: can compute on the latest bars without reprocessing everything.
"""
import numpy as np
import pandas as pd
from dataclasses import dataclass
from typing import Optional


@dataclass
class IndicatorSnapshot:
    rsi_14: Optional[float]
    macd: Optional[float]
    macd_signal: Optional[float]
    macd_hist: Optional[float]
    bb_upper: Optional[float]
    bb_middle: Optional[float]
    bb_lower: Optional[float]
    volume_zscore: Optional[float]
    week_52_high: Optional[float]
    week_52_low: Optional[float]


def compute_rsi(closes: np.ndarray, period: int = 14) -> Optional[float]:
    """RSI using Wilder's smoothing method."""
    if len(closes) < period + 1:
        return None
    deltas = np.diff(closes)
    gains = np.where(deltas > 0, deltas, 0.0)
    losses = np.where(deltas < 0, -deltas, 0.0)

    avg_gain = np.mean(gains[:period])
    avg_loss = np.mean(losses[:period])

    for i in range(period, len(gains)):
        avg_gain = (avg_gain * (period - 1) + gains[i]) / period
        avg_loss = (avg_loss * (period - 1) + losses[i]) / period

    if avg_loss == 0:
        return 100.0
    rs = avg_gain / avg_loss
    return round(100 - (100 / (1 + rs)), 2)


def compute_ema(values: np.ndarray, period: int) -> np.ndarray:
    """Exponential moving average."""
    ema = np.zeros(len(values))
    multiplier = 2 / (period + 1)
    ema[period - 1] = np.mean(values[:period])
    for i in range(period, len(values)):
        ema[i] = (values[i] - ema[i - 1]) * multiplier + ema[i - 1]
    return ema


def compute_rsi_series(closes: np.ndarray, period: int = 14) -> np.ndarray:
    """Vectorized O(n) Wilder RSI series; entries before warmup are NaN."""
    n = len(closes)
    out = np.full(n, np.nan, dtype=float)
    if n < period + 1:
        return out
    deltas = np.diff(closes)
    gains = np.where(deltas > 0, deltas, 0.0)
    losses = np.where(deltas < 0, -deltas, 0.0)

    avg_gain = float(np.mean(gains[:period]))
    avg_loss = float(np.mean(losses[:period]))
    out[period] = 100.0 if avg_loss == 0 else round(100.0 - (100.0 / (1.0 + avg_gain / avg_loss)), 2)

    for i in range(period, len(gains)):
        avg_gain = (avg_gain * (period - 1) + gains[i]) / period
        avg_loss = (avg_loss * (period - 1) + losses[i]) / period
        out[i + 1] = 100.0 if avg_loss == 0 else round(100.0 - (100.0 / (1.0 + avg_gain / avg_loss)), 2)
    return out


def compute_macd_series(
    closes: np.ndarray, fast: int = 12, slow: int = 26, signal: int = 9
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """O(n) MACD, signal, and histogram arrays; entries before warmup are NaN."""
    n = len(closes)
    nan_arr = np.full(n, np.nan, dtype=float)
    if n < slow + signal:
        return nan_arr, nan_arr.copy(), nan_arr.copy()

    ema_fast = compute_ema(closes, fast)
    ema_slow = compute_ema(closes, slow)
    macd_line = ema_fast - ema_slow
    sig_tail = compute_ema(macd_line[slow - 1:], signal)

    macd_out = np.full(n, np.nan, dtype=float)
    sig_out = np.full(n, np.nan, dtype=float)
    hist_out = np.full(n, np.nan, dtype=float)

    start_idx = slow + signal - 2
    macd_out[start_idx:] = macd_line[start_idx:]
    sig_out[slow - 1 + signal - 1:] = sig_tail[signal - 1:]
    hist_out[start_idx:] = macd_out[start_idx:] - sig_out[start_idx:]
    return macd_out, sig_out, hist_out


def compute_bollinger_series(
    closes: np.ndarray, period: int = 20, std_dev: float = 2.0
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """O(n) rolling Bollinger Bands (upper, middle, lower)."""
    s = pd.Series(closes, dtype=float)
    mid = s.rolling(period).mean()
    std = s.rolling(period).std(ddof=1)
    upper = mid + std_dev * std
    lower = mid - std_dev * std
    return upper.to_numpy(), mid.to_numpy(), lower.to_numpy()


def compute_sma_series(values: np.ndarray, period: int) -> np.ndarray:
    """O(n) simple moving average series."""
    return pd.Series(values, dtype=float).rolling(period).mean().to_numpy()


def compute_macd(closes: np.ndarray, fast: int = 12, slow: int = 26, signal: int = 9):
    """MACD, signal line, and histogram."""
    if len(closes) < slow + signal:
        return None, None, None

    ema_fast = compute_ema(closes, fast)
    ema_slow = compute_ema(closes, slow)
    macd_line = ema_fast - ema_slow
    signal_line = compute_ema(macd_line[slow - 1:], signal)

    latest_macd = float(macd_line[-1])
    latest_signal = float(signal_line[-1]) if len(signal_line) > 0 else None
    latest_hist = (latest_macd - latest_signal) if latest_signal is not None else None

    return (
        round(latest_macd, 4),
        round(latest_signal, 4) if latest_signal else None,
        round(latest_hist, 4) if latest_hist else None,
    )


def compute_bollinger_bands(closes: np.ndarray, period: int = 20, std_dev: float = 2.0):
    """Upper, middle, lower Bollinger Bands."""
    if len(closes) < period:
        return None, None, None

    window = closes[-period:]
    middle = float(np.mean(window))
    std = float(np.std(window, ddof=1))

    return (
        round(middle + std_dev * std, 4),
        round(middle, 4),
        round(middle - std_dev * std, 4),
    )


def compute_volume_zscore(volumes: np.ndarray, period: int = 20) -> Optional[float]:
    """Z-score of latest volume vs 20-bar window."""
    if len(volumes) < period + 1:
        return None

    window = volumes[-period - 1:-1]
    mean = float(np.mean(window))
    std = float(np.std(window, ddof=1))

    if std == 0:
        return 0.0

    return round((float(volumes[-1]) - mean) / std, 4)


def compute_52w_high_low(closes: np.ndarray, lookback: int = 252):
    """52-week (252 trading days) high and low."""
    window = closes[-min(lookback, len(closes)):]
    return round(float(np.max(window)), 4), round(float(np.min(window)), 4)


def compute_indicators(bars: list) -> Optional[IndicatorSnapshot]:
    """
    Compute all indicators from a list of OHLCVBar objects.
    Returns None if insufficient data.
    """
    if len(bars) < 30:
        return None

    closes = np.array([float(b.close) for b in bars])
    volumes = np.array([float(b.volume) for b in bars])

    rsi = compute_rsi(closes)
    macd, macd_sig, macd_hist = compute_macd(closes)
    bb_upper, bb_mid, bb_lower = compute_bollinger_bands(closes)
    vol_z = compute_volume_zscore(volumes)
    high_52w, low_52w = compute_52w_high_low(closes)

    return IndicatorSnapshot(
        rsi_14=rsi,
        macd=macd,
        macd_signal=macd_sig,
        macd_hist=macd_hist,
        bb_upper=bb_upper,
        bb_middle=bb_mid,
        bb_lower=bb_lower,
        volume_zscore=vol_z,
        week_52_high=high_52w,
        week_52_low=low_52w,
    )


def check_signals(indicators: IndicatorSnapshot, price: float, prev_macd: Optional[float] = None, prev_signal: Optional[float] = None) -> dict:
    """
    Evaluate which alert signals are active given current indicators.
    Returns dict of signal_name -> bool.
    """
    signals = {}

    if indicators.rsi_14 is not None:
        signals["rsi_oversold"] = indicators.rsi_14 < 30
        signals["rsi_overbought"] = indicators.rsi_14 > 70

    if indicators.volume_zscore is not None:
        signals["volume_spike"] = indicators.volume_zscore > 2.0

    if (indicators.macd is not None and indicators.macd_signal is not None
            and prev_macd is not None and prev_signal is not None):
        current_above = indicators.macd > indicators.macd_signal
        prev_above = prev_macd > prev_signal
        signals["macd_cross"] = current_above != prev_above

    if indicators.bb_upper is not None and indicators.bb_lower is not None:
        signals["bb_breakout"] = price > indicators.bb_upper or price < indicators.bb_lower

    if indicators.week_52_high is not None and indicators.week_52_low is not None:
        within_1pct = lambda p, target: abs(p - target) / target < 0.01
        signals["week_52_hl"] = within_1pct(price, indicators.week_52_high) or within_1pct(price, indicators.week_52_low)

    return signals
