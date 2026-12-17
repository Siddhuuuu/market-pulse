"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Flame,
  Filter,
  Grid2x2,
  Menu,
  X,
  Search,
  LogIn,
  LogOut,
} from "lucide-react";
import { useAuthStore, usePreferencesStore } from "@/store";
import { ThemeMode } from "@/types/market";
import { clsx } from "clsx";

const TABS = [
  { href: "/", label: "Markets", icon: Activity },
  { href: "/heatmap", label: "Heatmap", icon: Grid2x2 },
  { href: "/screener", label: "Screener", icon: Filter },
  { href: "/mtf", label: "MTF", icon: Flame },
];

const SHEET_LINKS = [
  { href: "/movers", label: "Movers" },
  { href: "/breadth", label: "Market Breadth" },
  { href: "/etfs", label: "Indian ETFs" },
  { href: "/compare", label: "Compare" },
  { href: "/watchlists", label: "Watchlists" },
  { href: "/backtest", label: "Nifty Backtester" },
  { href: "/alerts", label: "Alerts & SSE" },
  { href: "/pro", label: "Pro Features" },
];

interface MobileBottomNavProps {
  onOpenSearch: () => void;
}

export function MobileBottomNav({ onOpenSearch }: MobileBottomNavProps) {
  const pathname = usePathname();
  const [sheetOpen, setSheetOpen] = useState(false);
  const { user, logout } = useAuthStore();
  const { theme, palette, setTheme, setPalette } = usePreferencesStore();

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  return (
    <>
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-surface border-t border-border flex items-center">
        {TABS.map(({ href, label, icon: Icon }) => {
          const active = isActive(href);
          return (
            <Link
              key={href}
              href={href}
              onClick={() => setSheetOpen(false)}
              className={clsx(
                "flex-1 h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors",
                active ? "text-ink font-semibold" : "text-muted"
              )}
            >
              <Icon className={clsx("w-4 h-4", active && "text-accent")} />
              <span>{label}</span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => setSheetOpen((v) => !v)}
          className={clsx(
            "flex-1 h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors",
            sheetOpen ? "text-ink font-semibold" : "text-muted"
          )}
        >
          {sheetOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          <span>More</span>
        </button>
      </nav>

      {sheetOpen && (
        <div
          className="lg:hidden fixed inset-0 z-30 bg-black/50"
          onClick={() => setSheetOpen(false)}
        >
          <div
            className="fixed bottom-14 left-0 right-0 bg-surface border-t border-border-strong p-4 space-y-4 max-h-[75vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setSheetOpen(false);
                  onOpenSearch();
                }}
                className="flex-1 flex items-center gap-2 px-3 py-2 rounded border border-border bg-bg text-xs text-muted"
              >
                <Search className="w-3.5 h-3.5" />
                Search NSE stocks &amp; ETFs…
              </button>
              {user ? (
                <button
                  type="button"
                  onClick={logout}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded border border-border text-xs text-ink"
                >
                  <LogOut className="w-3.5 h-3.5" /> Sign out
                </button>
              ) : (
                <Link
                  href="/auth/login"
                  onClick={() => setSheetOpen(false)}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded border border-border text-xs font-medium text-ink"
                >
                  <LogIn className="w-3.5 h-3.5" /> Sign in
                </Link>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {SHEET_LINKS.map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  onClick={() => setSheetOpen(false)}
                  className={clsx(
                    "px-3 py-2 rounded border text-xs font-medium transition-colors",
                    isActive(l.href)
                      ? "border-accent bg-surface-2 text-ink"
                      : "border-border text-ink hover:bg-surface-2"
                  )}
                >
                  {l.label}
                </Link>
              ))}
            </div>

            <div className="border-t border-border pt-3 space-y-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                Theme &amp; Palette
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {(["paper", "terminal", "high-contrast", "winter"] as ThemeMode[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTheme(t)}
                    className={clsx(
                      "py-1.5 px-1 rounded border text-[11px] capitalize",
                      theme === t
                        ? "border-accent bg-surface-2 text-ink font-semibold"
                        : "border-border text-muted"
                    )}
                  >
                    {t === "high-contrast" ? "OLED" : t}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setPalette("green-red")}
                  className={clsx(
                    "py-1.5 rounded border text-xs",
                    palette === "green-red"
                      ? "border-accent bg-surface-2 text-ink font-semibold"
                      : "border-border text-muted"
                  )}
                >
                  Green &amp; Red
                </button>
                <button
                  type="button"
                  onClick={() => setPalette("blue-orange")}
                  className={clsx(
                    "py-1.5 rounded border text-xs",
                    palette === "blue-orange"
                      ? "border-accent bg-surface-2 text-ink font-semibold"
                      : "border-border text-muted"
                  )}
                >
                  Blue &amp; Orange
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
