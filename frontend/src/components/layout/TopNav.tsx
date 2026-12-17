"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, Search, SlidersHorizontal, LogIn, LogOut } from "lucide-react";
import { useAuthStore, usePreferencesStore } from "@/store";
import { PaletteMode, ThemeMode } from "@/types/market";
import { clsx } from "clsx";

const PRIMARY_LINKS = [
  { href: "/", label: "Markets" },
  { href: "/movers", label: "Movers" },
  { href: "/heatmap", label: "Heatmap" },
  { href: "/screener", label: "Screener" },
  { href: "/etfs", label: "ETFs" },
  { href: "/compare", label: "Compare" },
  { href: "/mtf", label: "MTF" },
  { href: "/watchlists", label: "Watchlists" },
];

const MORE_LINKS = [
  { href: "/breadth", label: "Market Breadth" },
  { href: "/backtest", label: "Nifty Backtester" },
  { href: "/alerts", label: "Alerts & SSE" },
  { href: "/pro", label: "MarketPulse Pro" },
];

const THEMES: { id: ThemeMode; label: string }[] = [
  { id: "paper", label: "Paper" },
  { id: "terminal", label: "Terminal" },
  { id: "high-contrast", label: "High Contrast" },
  { id: "winter", label: "Winter" },
];

interface TopNavProps {
  onOpenSearch: () => void;
}

export function TopNav({ onOpenSearch }: TopNavProps) {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);

  const { user, logout } = useAuthStore();
  const {
    theme,
    palette,
    showTurningPoints,
    showHoverPreviews,
    setTheme,
    setPalette,
    setShowTurningPoints,
    setShowHoverPreviews,
  } = usePreferencesStore();

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false);
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) setSettingsOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  return (
    <header className="sticky top-0 z-40 h-12 bg-surface border-b border-border">
      <div className="mx-auto max-w-[1440px] h-full px-3 sm:px-5 flex items-center justify-between gap-3">
        {/* Left: Wordmark */}
        <Link href="/" className="flex items-center gap-2 shrink-0">
          <span className="font-mono font-bold text-sm tracking-tight text-ink">
            MarketPulse
          </span>
          <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-surface-2 border border-border text-muted">
            IN
          </span>
        </Link>

        {/* Center: Desktop Nav */}
        <nav className="hidden lg:flex items-center gap-1">
          {PRIMARY_LINKS.map((link) => {
            const active = isActive(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={clsx(
                  "px-2.5 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap",
                  active
                    ? "bg-surface-2 text-ink font-semibold"
                    : "text-muted hover:text-ink hover:bg-surface-2/60"
                )}
              >
                {link.label}
              </Link>
            );
          })}

          <div className="relative" ref={moreRef}>
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              className={clsx(
                "inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium transition-colors",
                MORE_LINKS.some((l) => isActive(l.href))
                  ? "bg-surface-2 text-ink font-semibold"
                  : "text-muted hover:text-ink hover:bg-surface-2/60"
              )}
            >
              More <ChevronDown className="w-3.5 h-3.5" />
            </button>
            {moreOpen && (
              <div className="absolute left-0 mt-1 w-44 bg-surface border border-border-strong rounded-md py-1 z-50">
                {MORE_LINKS.map((l) => (
                  <Link
                    key={l.href}
                    href={l.href}
                    onClick={() => setMoreOpen(false)}
                    className={clsx(
                      "block px-3 py-1.5 text-xs transition-colors",
                      isActive(l.href)
                        ? "bg-surface-2 text-ink font-semibold"
                        : "text-muted hover:text-ink hover:bg-surface-2"
                    )}
                  >
                    {l.label}
                  </Link>
                ))}
              </div>
            )}
          </div>
        </nav>

        {/* Right: Search, Display Settings, Auth */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onOpenSearch}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded border border-border bg-bg hover:border-border-strong text-xs text-muted hover:text-ink transition-colors"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Search ticker…</span>
            <kbd className="hidden md:inline-block font-mono text-[10px] px-1 rounded border border-border bg-surface text-muted">
              /
            </kbd>
          </button>

          {/* Display Settings Popover */}
          <div className="relative" ref={settingsRef}>
            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              title="Display Settings"
              className="p-1.5 sm:px-2 sm:py-1.5 rounded border border-border bg-bg hover:border-border-strong text-muted hover:text-ink transition-colors flex items-center gap-1.5 text-xs"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Display</span>
            </button>

            {settingsOpen && (
              <div className="absolute right-0 mt-1.5 w-72 bg-surface border border-border-strong rounded-md p-3 z-50 space-y-3">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-muted mb-1.5">
                    Theme
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {THEMES.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setTheme(t.id)}
                        className={clsx(
                          "px-2.5 py-1.5 rounded text-xs border text-left transition-colors",
                          theme === t.id
                            ? "border-accent bg-surface-2 text-ink font-semibold"
                            : "border-border text-muted hover:text-ink"
                        )}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-muted mb-1.5">
                    Gains / Losses Palette
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: "green-red", label: "Green & Red" },
                        { id: "blue-orange", label: "Blue & Orange" },
                      ] as { id: PaletteMode; label: string }[]
                    ).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setPalette(p.id)}
                        className={clsx(
                          "px-2 py-1.5 rounded text-xs border transition-colors",
                          palette === p.id
                            ? "border-accent bg-surface-2 text-ink font-semibold"
                            : "border-border text-muted hover:text-ink"
                        )}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border-t border-border pt-2 space-y-1.5 text-xs">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="text-ink">Turning points on charts</span>
                    <input
                      type="checkbox"
                      checked={showTurningPoints}
                      onChange={(e) => setShowTurningPoints(e.target.checked)}
                      className="accent-[var(--accent)]"
                    />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="text-ink">Heatmap hover previews</span>
                    <input
                      type="checkbox"
                      checked={showHoverPreviews}
                      onChange={(e) => setShowHoverPreviews(e.target.checked)}
                      className="accent-[var(--accent)]"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* Auth button */}
          {user ? (
            <div className="hidden sm:flex items-center gap-1.5">
              <span className="text-xs text-muted max-w-[120px] truncate">{user.email}</span>
              <button
                type="button"
                onClick={logout}
                title="Sign out"
                className="p-1.5 rounded border border-border text-muted hover:text-ink"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <Link
              href="/auth/login"
              className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-border hover:border-border-strong text-xs font-medium text-ink transition-colors"
            >
              <LogIn className="w-3.5 h-3.5" />
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
