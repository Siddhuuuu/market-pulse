import axios, { AxiosError, InternalAxiosRequestConfig } from "axios";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export const api = axios.create({
  baseURL: API_URL,
  headers: { "Content-Type": "application/json" },
});

// Attach access token from localStorage to every request
api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("access_token");
    if (token && config.headers) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  return config;
});

// Auto-refresh on 401
api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as InternalAxiosRequestConfig & { _retry?: boolean };
    if (error.response?.status === 401 && !original._retry) {
      original._retry = true;
      try {
        const refresh = localStorage.getItem("refresh_token");
        if (!refresh) throw new Error("No refresh token");
        const { data } = await axios.post(`${API_URL}/auth/refresh`, {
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
        if (typeof window !== "undefined") {
          window.location.href = "/auth/login";
        }
      }
    }
    return Promise.reject(error);
  }
);

// ─── Auth ────────────────────────────────────────────────────────────────────

export const authApi = {
  register: (email: string, password: string) =>
    api.post("/auth/register", { email, password }),
  login: (email: string, password: string) =>
    api.post("/auth/login", { email, password }),
  me: () => api.get("/auth/me"),
  linkTelegram: (chat_id: string) =>
    api.post("/auth/telegram/link", { chat_id }),
  unlinkTelegram: () => api.delete("/auth/telegram/unlink"),
};

// ─── Watchlist ────────────────────────────────────────────────────────────────

export const watchlistApi = {
  getAll: () => api.get("/watchlist"),
  add: (symbol: string) => api.post(`/watchlist/${symbol}`),
  remove: (symbol: string) => api.delete(`/watchlist/${symbol}`),
  search: (q: string) => api.get(`/tickers/search?q=${encodeURIComponent(q)}`),
  snapshot: (symbol: string) => api.get(`/tickers/${symbol}/snapshot`),
  bars: (symbol: string, period = "3M") =>
    api.get(`/tickers/${symbol}/bars?period=${period}`),
};

// ─── Alerts ───────────────────────────────────────────────────────────────────

export const alertsApi = {
  getRules: () => api.get("/alerts/rules"),
  getRule: (symbol: string) => api.get(`/alerts/rules/${symbol}`),
  saveRule: (symbol: string, data: object) =>
    api.put(`/alerts/rules/${symbol}`, data),
  deleteRule: (symbol: string) => api.delete(`/alerts/rules/${symbol}`),
  getLog: (limit = 50) => api.get(`/alerts/log?limit=${limit}`),
};

// ─── Backtest ─────────────────────────────────────────────────────────────────

export const backtestApi = {
  run: (data: object) => api.post("/backtest", data),
  getResult: (jobId: string) => api.get(`/backtest/${jobId}`),
  getHistory: () => api.get("/backtest/history"),
  getStrategies: () => api.get("/backtest/strategies"),
};

// ─── System ───────────────────────────────────────────────────────────────────

export const systemApi = {
  health: () => api.get("/health"),
  providerStatus: () => api.get("/providers/status"),
  schedulerStats: () => api.get("/scheduler/stats"),
};

// ─── SSE helpers ─────────────────────────────────────────────────────────────

export function createSSE(path: string, token?: string): EventSource {
  const url = `${API_URL}${path}${token ? `?token=${token}` : ""}`;
  return new EventSource(url);
}
