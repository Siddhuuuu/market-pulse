import { create } from "zustand";
import { persist } from "zustand/middleware";
import { AuthUser, PaletteMode, ThemeMode } from "@/types/market";

// ─── Auth Store ───────────────────────────────────────────────────────────────

interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;
  refreshToken: string | null;
  setTokens: (access: string, refresh: string) => void;
  setUser: (user: AuthUser | null) => void;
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
      name: "mp-auth",
      partialize: (s) => ({
        user: s.user,
        accessToken: s.accessToken,
        refreshToken: s.refreshToken,
      }),
    }
  )
);

// ─── Preferences Store (ChartRow Theme + Colorblind Palette) ─────────────────

interface PreferencesState {
  theme: ThemeMode;
  palette: PaletteMode;
  showTurningPoints: boolean;
  showHoverPreviews: boolean;
  setTheme: (theme: ThemeMode) => void;
  setPalette: (palette: PaletteMode) => void;
  setShowTurningPoints: (show: boolean) => void;
  setShowHoverPreviews: (show: boolean) => void;
}

function applyHtmlAttrs(theme: ThemeMode, palette: PaletteMode) {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.palette = palette;
  }
}

export const usePreferencesStore = create<PreferencesState>()(
  persist(
    (set, get) => ({
      theme: "paper",
      palette: "green-red",
      showTurningPoints: true,
      showHoverPreviews: true,

      setTheme: (theme) => {
        applyHtmlAttrs(theme, get().palette);
        set({ theme });
      },
      setPalette: (palette) => {
        applyHtmlAttrs(get().theme, palette);
        set({ palette });
      },
      setShowTurningPoints: (showTurningPoints) => set({ showTurningPoints }),
      setShowHoverPreviews: (showHoverPreviews) => set({ showHoverPreviews }),
    }),
    {
      name: "mp-preferences",
      onRehydrateStorage: () => (state) => {
        if (state) {
          applyHtmlAttrs(state.theme, state.palette);
        }
      },
    }
  )
);

// ─── Guest Watchlist Store (localStorage) ────────────────────────────────────

const DEFAULT_INDIAN_WATCHLIST = ["RELIANCE", "TCS", "HDFCBANK", "INFY", "NIFTYBEES"];

interface WatchlistState {
  symbols: string[];
  hasCustomized: boolean;
  toggleSymbol: (symbol: string) => void;
  addSymbol: (symbol: string) => void;
  removeSymbol: (symbol: string) => void;
  isWatched: (symbol: string) => boolean;
}

export const useWatchlistStore = create<WatchlistState>()(
  persist(
    (set, get) => ({
      symbols: DEFAULT_INDIAN_WATCHLIST,
      hasCustomized: false,

      toggleSymbol: (symbol) => {
        const clean = symbol.trim().toUpperCase();
        const exists = get().symbols.includes(clean);
        set({
          symbols: exists
            ? get().symbols.filter((s) => s !== clean)
            : [clean, ...get().symbols].slice(0, 50),
          hasCustomized: true,
        });
      },

      addSymbol: (symbol) => {
        const clean = symbol.trim().toUpperCase();
        if (!clean || get().symbols.includes(clean)) return;
        set({
          symbols: [clean, ...get().symbols].slice(0, 50),
          hasCustomized: true,
        });
      },

      removeSymbol: (symbol) => {
        const clean = symbol.trim().toUpperCase();
        set({
          symbols: get().symbols.filter((s) => s !== clean),
          hasCustomized: true,
        });
      },

      isWatched: (symbol) => get().symbols.includes(symbol.trim().toUpperCase()),
    }),
    {
      name: "mp_guest_watchlist",
    }
  )
);
