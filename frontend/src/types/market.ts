export type ThemeMode = "paper" | "terminal" | "high-contrast" | "winter";
export type PaletteMode = "green-red" | "blue-orange";
export type HeatmapTimeframe = "1d" | "5d" | "1m" | "3m" | "ytd" | "1y";
export type MoversTimeframe = "1d" | "5d" | "1m" | "ytd" | "1y";
export type ChartRange = "1M" | "3M" | "6M" | "YTD" | "1Y" | "2Y" | "ALL";
export type HeatmapUniverse = "nifty500" | "nifty50" | "etfs";
export type HeatmapSizeBy = "market_cap" | "turnover";

export interface MarketStatus {
  is_open: boolean;
  session_label: string;
  current_time_ist: string;
  next_event_label: string;
  data_as_of: string | null;
  data_as_of_iso: string | null;
}

export interface HeroIndex {
  symbol: string;
  name: string;
  price: number | null;
  change_1d_pct: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  prev_close: number | null;
  sparkline_30d: number[] | null;
  data_as_of: string | null;
}

export interface DistributionBucket {
  bucket: string;
  count: number;
}

export interface BreadthSummary {
  total: number;
  advancers: number;
  decliners: number;
  unchanged: number;
  near_52w_high: number;
  near_52w_low: number;
  avg_change_1d: number | null;
  median_change_1d: number | null;
  cap_weighted_1d: number | null;
  dispersion_std: number | null;
  best_stock: { symbol: string; name: string; change_1d_pct: number | null } | null;
  worst_stock: { symbol: string; name: string; change_1d_pct: number | null } | null;
  return_distribution: DistributionBucket[];
}

export interface SectorIndexItem {
  symbol: string;
  name: string;
  price: number | null;
  change_1d_pct: number | null;
  change_5d_pct: number | null;
  change_1m_pct: number | null;
  change_ytd_pct: number | null;
  change_1y_pct: number | null;
  sparkline_30d: number[] | null;
}

export interface MoverItem {
  symbol: string;
  name: string;
  sector: string | null;
  price: number | null;
  market_cap_cr: number | null;
  change_pct: number | null;
  change_1d_pct: number | null;
  rel_volume: number | null;
  turnover_cr: number | null;
  sparkline_30d: number[] | null;
}

export interface MacroItem {
  symbol: string;
  name: string;
  asset_type: string;
  price: number | null;
  change_1d_pct: number | null;
  change_5d_pct: number | null;
  change_1m_pct: number | null;
  change_ytd_pct: number | null;
  change_1y_pct: number | null;
  sparkline_30d: number[] | null;
}

export interface Top10Item {
  symbol: string;
  name: string;
  sector: string | null;
  price: number | null;
  change_1d_pct: number | null;
  change_ytd_pct: number | null;
  change_1y_pct: number | null;
  market_cap_cr: number | null;
  is_benchmark: boolean;
}

export interface MTFUnusualItem {
  symbol: string;
  mtf_book_cr: number | null;
  change_1d_cr: number | null;
  change_1d_pct: number | null;
  zscore_20d: number | null;
  crowding_score: number | null;
  direction: "building" | "unwinding";
}

export interface MTFHighlight {
  trade_date: string;
  total_book_cr: number | null;
  fresh_buy_cr: number | null;
  liquidated_cr: number | null;
  net_flow_cr: number | null;
  securities_count: number;
  book_change_cr: number | null;
  book_change_pct: number | null;
  unusual_movers: MTFUnusualItem[];
}

export interface MarketsOverviewResponse {
  market_status: MarketStatus;
  hero_indices: HeroIndex[];
  breadth_summary: BreadthSummary;
  sector_indices: SectorIndexItem[];
  movers: {
    gainers: MoverItem[];
    losers: MoverItem[];
    volume_leaders: MoverItem[];
  };
  macro_strip: MacroItem[];
  top_10_vs_nifty: Top10Item[];
  mtf_highlight: MTFHighlight | null;
}

export interface HeatmapTileItem {
  symbol: string;
  name: string;
  size_value: number;
  change_pct: number | null;
  price: number | null;
  market_cap_cr: number | null;
  turnover_cr: number | null;
  pe_ratio: number | null;
  range_52w_pos: number | null;
}

export interface HeatmapSectorGroup {
  sector: string;
  total_size: number;
  avg_change_pct: number | null;
  items: HeatmapTileItem[];
}

export interface HeatmapResponse {
  universe: HeatmapUniverse;
  timeframe: HeatmapTimeframe;
  size_by: HeatmapSizeBy;
  total_count: number;
  data_as_of: string | null;
  sectors: HeatmapSectorGroup[];
}

export interface MoversResponse {
  timeframe: MoversTimeframe;
  data_as_of: string | null;
  gainers: MoverItem[];
  losers: MoverItem[];
  volume_leaders: MoverItem[];
}

export interface BreadthTrailingWindow {
  window: string;
  total: number;
  advancers: number;
  decliners: number;
  pct_positive: number;
  median_return: number | null;
}

export interface Range52WBucket {
  bucket: string;
  low: number;
  high: number;
  stock_count: number;
  pct_of_stocks: number;
  mcap_cr: number;
  pct_of_mcap: number;
}

export interface Range52WNearItem {
  symbol: string;
  name: string;
  price: number | null;
  range_52w_pos: number | null;
  market_cap_cr: number | null;
}

export interface SectorBreadthRow {
  sector: string;
  stock_count: number;
  pct_pos_1d: number | null;
  pct_pos_5d: number | null;
  pct_pos_1m: number | null;
  pct_pos_3m: number | null;
  pct_pos_ytd: number | null;
  pct_pos_1y: number | null;
}

export interface BreadthResponse {
  data_as_of: string | null;
  trailing_windows: BreadthTrailingWindow[];
  range_52w_histogram: {
    median_pos: number | null;
    buckets: Range52WBucket[];
    top_near_high: Range52WNearItem[];
    top_near_low: Range52WNearItem[];
  };
  sector_breadth_matrix: SectorBreadthRow[];
}

export interface TickerSearchItem {
  symbol: string;
  name: string;
  exchange: string;
  asset_type: string;
  sector: string | null;
  price: number | null;
  change_1d_pct: number | null;
  market_cap_cr: number | null;
  sparkline_30d: number[] | null;
}

export interface GuestWatchlistItem {
  symbol: string;
  name: string;
  exchange: string;
  asset_type: string;
  sector: string | null;
  price: number | null;
  change_1d_pct: number | null;
  change_1m_pct: number | null;
  change_1y_pct: number | null;
  market_cap_cr: number | null;
  rsi_14: number | null;
  rel_volume: number | null;
  range_52w_pos: number | null;
  sparkline_30d: number[] | null;
  mtf_book_cr: number | null;
  crowding_score: number | null;
  data_as_of: string | null;
}

// ─── Screener ─────────────────────────────────────────────────────────────────

export interface ScreenerPreset {
  id: string;
  label: string;
  description: string;
}

export interface ScreenerItem {
  symbol: string;
  name: string;
  exchange: string;
  asset_type: string;
  sector: string | null;
  is_nifty50: boolean;
  price: number | null;
  market_cap_cr: number | null;
  pe_ratio: number | null;
  pb_ratio: number | null;
  div_yield: number | null;
  change_1d_pct: number | null;
  change_5d_pct: number | null;
  change_1m_pct: number | null;
  change_3m_pct: number | null;
  change_ytd_pct: number | null;
  change_1y_pct: number | null;
  rel_volume: number | null;
  turnover_cr: number | null;
  rsi_14: number | null;
  range_52w_pos: number | null;
  week_52_high: number | null;
  week_52_low: number | null;
  sparkline_30d: number[] | null;
  mtf_book_cr: number | null;
  crowding_score: number | null;
  zscore_20d: number | null;
}

export interface ScreenerResponse {
  total: number;
  universe_total: number;
  page: number;
  page_size: number;
  available_sectors: string[];
  presets: ScreenerPreset[];
  items: ScreenerItem[];
}

// ─── Ticker Quote & Bars ──────────────────────────────────────────────────────

export interface TickerMTFInfo {
  trade_date: string;
  mtf_book_cr: number | null;
  change_1d_cr: number | null;
  change_1d_pct: number | null;
  zscore_20d: number | null;
  pct_of_mcap: number | null;
  days_to_cover: number | null;
  crowding_score: number | null;
}

export interface TickerSnapshotResponse {
  symbol: string;
  name: string;
  exchange: string;
  asset_type: string;
  yf_symbol?: string | null;
  isin?: string | null;
  sector: string | null;
  industry: string | null;
  etf_category?: string | null;
  expense_ratio?: number | null;
  aum_cr?: number | null;
  is_nifty50?: boolean;
  is_nifty500?: boolean;
  is_fno?: boolean;
  price: number | null;
  prev_close?: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
  avg_vol_30d?: number | null;
  rel_volume?: number | null;
  turnover_cr?: number | null;
  market_cap_cr?: number | null;
  pe_ratio?: number | null;
  pb_ratio?: number | null;
  div_yield?: number | null;
  change_1d_pct?: number | null;
  change_5d_pct?: number | null;
  change_1m_pct?: number | null;
  change_3m_pct?: number | null;
  change_ytd_pct?: number | null;
  change_1y_pct?: number | null;
  change_5y_pct?: number | null;
  week_52_high?: number | null;
  week_52_low?: number | null;
  range_52w_pos?: number | null;
  rsi_14?: number | null;
  macd?: number | null;
  macd_signal?: number | null;
  macd_hist?: number | null;
  bb_upper?: number | null;
  bb_middle?: number | null;
  bb_lower?: number | null;
  volume_zscore?: number | null;
  sparkline_30d?: number[] | null;
  data_as_of: string | null;
  source: string;
  mtf: TickerMTFInfo | null;
}

export interface OHLCVBarItem {
  time: number;
  ts: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface BarOverlays {
  sma_20: (number | null)[];
  sma_50: (number | null)[];
  sma_200: (number | null)[];
  bb_upper: (number | null)[];
  bb_lower: (number | null)[];
  rsi_14: (number | null)[];
  macd: (number | null)[];
  macd_signal: (number | null)[];
  macd_hist: (number | null)[];
}

export interface TurningPoint {
  ts: string;
  time: number;
  price: number;
  type: "high" | "low";
  pct_move: number;
}

export interface TickerBarsResponse {
  symbol: string;
  range: string;
  count: number;
  bars: OHLCVBarItem[];
  overlays: BarOverlays | null;
  turning_points: TurningPoint[];
}

// ─── ETFs ─────────────────────────────────────────────────────────────────────

export interface ETFCategorySummary {
  category: string;
  count: number;
  median_ytd_pct: number | null;
}

export interface ETFItem {
  symbol: string;
  name: string;
  etf_category: string | null;
  expense_ratio: number | null;
  aum_cr: number | null;
  price: number | null;
  change_1d_pct: number | null;
  change_1m_pct: number | null;
  change_3m_pct: number | null;
  change_ytd_pct: number | null;
  change_1y_pct: number | null;
  change_5y_pct: number | null;
  rel_volume: number | null;
  turnover_cr: number | null;
  sparkline_30d: number[] | null;
}

export interface ETFsResponse {
  total: number;
  categories: ETFCategorySummary[];
  unusual_volume: {
    symbol: string;
    name: string;
    etf_category: string | null;
    price: number | null;
    change_1d_pct: number | null;
    rel_volume: number | null;
    turnover_cr: number | null;
  }[];
  items: ETFItem[];
}

// ─── Compare ──────────────────────────────────────────────────────────────────

export interface CompareSeriesPoint {
  date: string;
  values: Record<string, number>;
  growth_10k: Record<string, number>;
}

export interface CompareMetricItem {
  symbol: string;
  name: string;
  asset_type: string | null;
  sector: string | null;
  price: number | null;
  market_cap_cr: number | null;
  pe_ratio: number | null;
  pb_ratio: number | null;
  div_yield: number | null;
  expense_ratio: number | null;
  period_return_pct: number | null;
  change_1d_pct: number | null;
  change_1m_pct: number | null;
  change_3m_pct: number | null;
  change_ytd_pct: number | null;
  change_1y_pct: number | null;
  change_5y_pct: number | null;
  annualized_vol_pct: number | null;
  max_drawdown_pct: number | null;
  sharpe_ratio: number | null;
  rsi_14: number | null;
  range_52w_pos: number | null;
}

export interface CompareResponse {
  symbols: string[];
  range: ChartRange;
  rebased_series: CompareSeriesPoint[];
  metrics: CompareMetricItem[];
}

// ─── MTF Intelligence ─────────────────────────────────────────────────────────

export interface MTFHistoryPoint {
  trade_date: string;
  total_book_cr: number | null;
  fresh_buy_cr: number | null;
  liquidated_cr: number | null;
  net_flow_cr: number | null;
  securities_count: number;
}

export interface MTFSectorBreakdownItem {
  sector: string;
  total_book_cr: number;
  pct_share: number;
  stock_count: number;
}

export interface MTFStockRankItem {
  symbol: string;
  name: string;
  sector: string;
  price: number | null;
  change_1d_price_pct: number | null;
  market_cap_cr: number | null;
  mtf_book_cr: number | null;
  change_1d_cr: number | null;
  change_1d_pct: number | null;
  zscore_20d: number | null;
  pct_of_mcap: number | null;
  days_to_cover: number | null;
  crowding_score: number | null;
  direction: "building" | "unwinding";
}

export interface MTFResponse {
  latest: {
    trade_date: string;
    total_book_cr: number | null;
    nse_book_cr: number | null;
    fresh_buy_cr: number | null;
    liquidated_cr: number | null;
    net_flow_cr: number | null;
    securities_count: number;
    book_change_cr: number | null;
    book_change_pct: number | null;
    avg_30d_net_flow_cr: number | null;
    high_record: { trade_date: string; total_book_cr: number | null };
    low_record: { trade_date: string; total_book_cr: number | null };
    source: string;
  } | null;
  history: MTFHistoryPoint[];
  sector_breakdown: MTFSectorBreakdownItem[];
  most_funded: MTFStockRankItem[];
  most_leveraged: MTFStockRankItem[];
  most_crowded: MTFStockRankItem[];
  unusual_activity: MTFStockRankItem[];
  biggest_movers_1d: MTFStockRankItem[];
}

export interface AuthUser {
  id: string;
  email: string;
  telegram_id: string | null;
  telegram_chat_id: string | null;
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
    symbol?: string;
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

export interface BacktestEquityPoint {
  date: string;
  value: number;
}

export interface BacktestTrade {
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
  benchmark_symbol?: string;
  start_date: string;
  end_date: string;
  total_return_pct: number;
  benchmark_return_pct?: number;
  spy_return_pct?: number;
  alpha: number;
  max_drawdown_pct: number;
  sharpe_ratio: number;
  win_rate: number;
  total_trades: number;
  equity_curve: BacktestEquityPoint[];
  benchmark_curve?: BacktestEquityPoint[];
  spy_curve?: BacktestEquityPoint[];
  trades: BacktestTrade[];
  best_trade: BacktestTrade | null;
  worst_trade: BacktestTrade | null;
  error?: string;
}

export interface BacktestJob {
  id: string;
  symbol: string;
  strategy: string;
  status: "queued" | "running" | "done" | "completed" | "failed";
  result: BacktestResult | null;
  created_at: string;
}

export interface BacktestHistoryItem {
  id: string;
  symbol: string;
  strategy: string;
  start_date: string;
  end_date: string;
  status: string;
  benchmark_symbol: string;
  total_return_pct: number | null;
  benchmark_return_pct: number | null;
  created_at: string;
}

