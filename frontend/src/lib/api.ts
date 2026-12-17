import axios, { AxiosError, InternalAxiosRequestConfig } from "axios";
import {
  AlertLogEntry,
  AlertRule,
  AuthUser,
  BacktestHistoryItem,
  BacktestJob,
  BacktestStrategy,
  BreadthResponse,
  ChartRange,
  CompareResponse,
  ETFsResponse,
  GuestWatchlistItem,
  HeatmapResponse,
  HeatmapSizeBy,
  HeatmapTimeframe,
  HeatmapUniverse,
  MarketsOverviewResponse,
  MoversResponse,
  MoversTimeframe,
  MTFResponse,
  ScreenerResponse,
  TickerBarsResponse,
  TickerSearchItem,
  TickerSnapshotResponse,
} from "@/types/market";

export function getApiUrl(): string {
  if (typeof window === "undefined") {
    return process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_URL || "http://api:8000";
  }
  return process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
}

export const api = axios.create({
  headers: { "Content-Type": "application/json" },
  timeout: 15000,
});

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  config.baseURL = getApiUrl();
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("access_token");
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as InternalAxiosRequestConfig & { _retry?: boolean };
    const hasToken = typeof window !== "undefined" && Boolean(localStorage.getItem("refresh_token"));
    if (error.response?.status === 401 && hasToken && original && !original._retry) {
      original._retry = true;
      try {
        const refresh = localStorage.getItem("refresh_token");
        const { data } = await axios.post(`${getApiUrl()}/auth/refresh`, {
          refresh_token: refresh,
        });
        localStorage.setItem("access_token", data.access_token);
        localStorage.setItem("refresh_token", data.refresh_token);
        if (original.headers) {
          original.headers.Authorization = `Bearer ${data.access_token}`;
        }
        return api(original);
      } catch {
        localStorage.removeItem("access_token");
        localStorage.removeItem("refresh_token");
      }
    }
    return Promise.reject(error);
  }
);

export const marketsApi = {
  overview: () => api.get<MarketsOverviewResponse>("/markets/overview").then((r) => r.data),
  heatmap: (params: {
    universe?: HeatmapUniverse;
    timeframe?: HeatmapTimeframe;
    size_by?: HeatmapSizeBy;
  }) => api.get<HeatmapResponse>("/markets/heatmap", { params }).then((r) => r.data),
  movers: (params: { timeframe?: MoversTimeframe; limit?: number; min_turnover_cr?: number }) =>
    api.get<MoversResponse>("/markets/movers", { params }).then((r) => r.data),
  breadth: () => api.get<BreadthResponse>("/markets/breadth").then((r) => r.data),
  screener: (params: Record<string, string | number | undefined>) =>
    api.get<ScreenerResponse>("/markets/screener", { params }).then((r) => r.data),
  etfs: (params: { category?: string; sort_by?: string; sort_dir?: string }) =>
    api.get<ETFsResponse>("/markets/etfs", { params }).then((r) => r.data),
  compare: (symbols: string[], range: ChartRange = "1Y") =>
    api
      .get<CompareResponse>("/markets/compare", {
        params: { symbols: symbols.join(","), range },
      })
      .then((r) => r.data),
  mtf: () => api.get<MTFResponse>("/markets/mtf").then((r) => r.data),
  watchlistQuotes: (symbols: string[]) =>
    api
      .post<{ items: GuestWatchlistItem[] }>("/markets/watchlist/quotes", { symbols })
      .then((r) => r.data.items),
  proWaitlist: (email: string) =>
    api.post<{ ok: boolean; email: string; count: number | null }>("/markets/pro-waitlist", { email }).then((r) => r.data),
};

export const tickersApi = {
  search: (q: string, limit = 12) =>
    api.get<TickerSearchItem[]>("/tickers/search", { params: { q, limit } }).then((r) => r.data),
  snapshot: (symbol: string) =>
    api.get<TickerSnapshotResponse>(`/tickers/${encodeURIComponent(symbol)}/snapshot`).then((r) => r.data),
  bars: (symbol: string, range: ChartRange = "1Y", include_overlays = true) =>
    api
      .get<TickerBarsResponse>(`/tickers/${encodeURIComponent(symbol)}/bars`, {
        params: { range, include_overlays },
      })
      .then((r) => r.data),
};

export const authApi = {
  register: (email: string, password: string) =>
    api.post<{ access_token: string; refresh_token: string }>("/auth/register", { email, password }),
  login: (email: string, password: string) =>
    api.post<{ access_token: string; refresh_token: string }>("/auth/login", { email, password }),
  me: () => api.get<AuthUser>("/auth/me").then((r) => r.data),
  linkTelegram: (chat_id: string) => api.post("/auth/telegram/link", { chat_id }).then((r) => r.data),
  unlinkTelegram: () => api.delete("/auth/telegram/unlink").then((r) => r.data),
};

export const watchlistApi = {
  getAll: () => api.get<{ symbol: string }[]>("/watchlist").then((r) => r.data),
  add: (symbol: string) => api.post(`/watchlist/${encodeURIComponent(symbol)}`).then((r) => r.data),
  remove: (symbol: string) => api.delete(`/watchlist/${encodeURIComponent(symbol)}`).then((r) => r.data),
};

export const alertsApi = {
  getRules: () => api.get<AlertRule[]>("/alerts/rules").then((r) => r.data),
  getRule: (symbol: string) => api.get<AlertRule>(`/alerts/rules/${encodeURIComponent(symbol)}`).then((r) => r.data),
  saveRule: (symbol: string, data: Omit<AlertRule, "id" | "symbol">) =>
    api.put(`/alerts/rules/${encodeURIComponent(symbol)}`, data).then((r) => r.data),
  deleteRule: (symbol: string) => api.delete(`/alerts/rules/${encodeURIComponent(symbol)}`).then((r) => r.data),
  getLog: (limit = 50) => api.get<AlertLogEntry[]>(`/alerts/log?limit=${limit}`).then((r) => r.data),
};

export const backtestApi = {
  strategies: () => api.get<{ strategies: BacktestStrategy[] }>("/backtest/strategies").then((r) => r.data.strategies),
  run: (data: { symbol: string; strategy: string; start_date: string; end_date: string }) =>
    api.post<{ job_id: string; status: string; inline?: boolean }>("/backtest", data).then((r) => r.data),
  history: () => api.get<BacktestHistoryItem[]>("/backtest/history").then((r) => r.data),
  getResult: (jobId: string) => api.get<BacktestJob>(`/backtest/${encodeURIComponent(jobId)}`).then((r) => r.data),
};

export function createSSE(path: string, token?: string | null): EventSource {
  const sep = path.includes("?") ? "&" : "?";
  const url = `${getApiUrl()}${path}${token ? `${sep}token=${encodeURIComponent(token)}` : ""}`;
  return new EventSource(url);
}
