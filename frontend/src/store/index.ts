import { create } from "zustand";
import { persist } from "zustand/middleware";
import { User, WatchlistItem, AlertLogEntry, PriceEvent } from "@/types";

// ─── Auth Store ───────────────────────────────────────────────────────────────

interface AuthState {
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
  setTokens: (access: string, refresh: string) => void;
  setUser: (user: User) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      accessToken: null,
      refreshToken: null,

      setTokens: (access, refresh) => {
        if (typeof window !== "undefined") {
          localStorage.setItem("access_token", access);
          localStorage.setItem("refresh_token", refresh);
        }
        set({ accessToken: access, refreshToken: refresh });
      },

      setUser: (user) => set({ user }),

      logout: () => {
        if (typeof window !== "undefined") {
          localStorage.removeItem("access_token");
          localStorage.removeItem("refresh_token");
        }
        set({ user: null, accessToken: null, refreshToken: null });
      },
    }),
    {
      name: "auth-store",
      partialize: (s) => ({
        user: s.user,
        accessToken: s.accessToken,
        refreshToken: s.refreshToken,
      }),
    }
  )
);

// ─── Market Store ─────────────────────────────────────────────────────────────

interface MarketState {
  watchlist: WatchlistItem[];
  livePrices: Record<string, PriceEvent>;
  flashState: Record<string, "up" | "down" | null>;
  setWatchlist: (items: WatchlistItem[]) => void;
  updateLivePrice: (event: PriceEvent) => void;
  removeFromWatchlist: (symbol: string) => void;
}

export const useMarketStore = create<MarketState>((set, get) => ({
  watchlist: [],
  livePrices: {},
  flashState: {},

  setWatchlist: (items) => set({ watchlist: items }),

  updateLivePrice: (event) => {
    const prev = get().livePrices[event.symbol];
    const direction =
      prev && event.price !== prev.price
        ? event.price > prev.price
          ? "up"
          : "down"
        : null;

    set((s) => ({
      livePrices: { ...s.livePrices, [event.symbol]: event },
      flashState: { ...s.flashState, [event.symbol]: direction },
    }));

    // Clear flash after animation
    if (direction) {
      setTimeout(() => {
        set((s) => ({
          flashState: { ...s.flashState, [event.symbol]: null },
        }));
      }, 250);
    }
  },

  removeFromWatchlist: (symbol) =>
    set((s) => ({
      watchlist: s.watchlist.filter((i) => i.symbol !== symbol),
    })),
}));

// ─── Alert Store ──────────────────────────────────────────────────────────────

interface AlertState {
  alerts: AlertLogEntry[];
  unreadCount: number;
  addAlert: (alert: AlertLogEntry) => void;
  setAlerts: (alerts: AlertLogEntry[]) => void;
  markRead: () => void;
}

export const useAlertStore = create<AlertState>((set) => ({
  alerts: [],
  unreadCount: 0,

  addAlert: (alert) =>
    set((s) => ({
      alerts: [alert, ...s.alerts].slice(0, 100),
      unreadCount: s.unreadCount + 1,
    })),

  setAlerts: (alerts) => set({ alerts }),

  markRead: () => set({ unreadCount: 0 }),
}));

// ─── UI Store ─────────────────────────────────────────────────────────────────

interface UIState {
  sidebarOpen: boolean;
  cmdKOpen: boolean;
  toasts: Toast[];
  setSidebarOpen: (open: boolean) => void;
  setCmdKOpen: (open: boolean) => void;
  addToast: (toast: Omit<Toast, "id">) => void;
  removeToast: (id: string) => void;
}

export interface Toast {
  id: string;
  message: string;
  type: "success" | "error" | "warning" | "info";
}

export const useUIStore = create<UIState>((set) => ({
  sidebarOpen: true,
  cmdKOpen: false,
  toasts: [],

  setSidebarOpen: (open) => set({ sidebarOpen: open }),
  setCmdKOpen: (open) => set({ cmdKOpen: open }),

  addToast: (toast) => {
    const id = Math.random().toString(36).slice(2);
    set((s) => ({ toasts: [...s.toasts, { ...toast, id }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 3000);
  },

  removeToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
