// ─── Market Data ─────────────────────────────────────────────────────────────

export interface OHLCVBar {
  time: number; // unix timestamp
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface Indicators {
  rsi_14: number | null;
  macd: number | null;
  macd_signal: number | null;
  macd_hist: number | null;
  bb_upper: number | null;
  bb_middle: number | null;
  bb_lower: number | null;
  volume_zscore: number | null;
  week_52_high: number | null;
  week_52_low: number | null;
}

export interface WatchlistItem {
  symbol: string;
  price: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
  source: string | null;
  ts: string | null;
  change_pct: number | null;
  indicators: Indicators | null;
}

export interface Snapshot extends WatchlistItem {
  close: number;
}

export interface TickerSearchResult {
  symbol: string;
  name: string;
  exchange: string;
  type: string;
}

// ─── Alerts ───────────────────────────────────────────────────────────────────

export interface AlertRule {
  id?: string;
  symbol: string;
  rsi_oversold: boolean;
  rsi_overbought: boolean;
  volume_spike: boolean;
  macd_cross: boolean;
  bb_breakout: boolean;
  week_52_hl: boolean;
  composite_mode: "ANY" | "ALL";
  active: boolean;
}

export interface AlertLogEntry {
  id: string;
  symbol: string;
  signal_type: string;
  composite: boolean;
  source: string | null;
  payload: {
    price: number;
    rsi?: number;
    volume_zscore?: number;
    week_52_high?: number;
    week_52_low?: number;
    signals: string[];
    timestamp: string;
  } | null;
  triggered_at: string;
}

// ─── Backtest ─────────────────────────────────────────────────────────────────

export interface BacktestStrategy {
  id: string;
  name: string;
  description: string;
}

export interface EquityPoint {
  date: string;
  value: number;
}

export interface TradeRecord {
  entry_date: string;
  entry_price: number;
  exit_date: string | null;
  exit_price: number | null;
  pnl: number;
  pnl_pct: number;
}

export interface BacktestResult {
  strategy: string;
  symbol: string;
  start_date: string;
  end_date: string;
  total_return_pct: number;
  spy_return_pct: number;
  alpha: number;
  max_drawdown_pct: number;
  sharpe_ratio: number;
  win_rate: number;
  total_trades: number;
  equity_curve: EquityPoint[];
  spy_curve: EquityPoint[];
  trades: TradeRecord[];
  best_trade: TradeRecord | null;
  worst_trade: TradeRecord | null;
}

export interface BacktestJob {
  id: string;
  symbol: string;
  strategy: string;
  status: "queued" | "running" | "done" | "failed";
  result: BacktestResult | null;
  created_at: string;
}

// ─── Provider ─────────────────────────────────────────────────────────────────

export interface ProviderStatus {
  provider: string;
  remaining: number;
  capacity: number;
  status: "active" | "exhausted" | "no_key" | "standby";
}

// ─── User ─────────────────────────────────────────────────────────────────────

export interface User {
  id: string;
  email: string;
  telegram_id: string | null;
  telegram_chat_id: string | null;
}

// ─── SSE events ───────────────────────────────────────────────────────────────

export interface PriceEvent {
  symbol: string;
  price: number;
  open?: number;
  high?: number;
  low?: number;
  volume?: number;
  source?: string;
  ts?: string;
  rsi_14?: number | null;
  macd?: number | null;
  bb_upper?: number | null;
  bb_lower?: number | null;
  volume_zscore?: number | null;
  week_52_high?: number | null;
  week_52_low?: number | null;
}
