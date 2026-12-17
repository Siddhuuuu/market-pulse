"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Bell,
  GitCompare,
  LayoutGrid,
  List,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Star,
  X,
} from "lucide-react";
import { marketsApi, tickersApi, watchlistApi } from "@/lib/api";
import {
  formatCr,
  formatIST,
  formatPct,
  formatPriceByAsset,
  formatRelVol,
} from "@/lib/format";
import { useAuthStore, useWatchlistStore } from "@/store";
import { Sparkline } from "@/components/charts/Sparkline";
import { GuestWatchlistItem, TickerSearchItem } from "@/types/market";
import { clsx } from "clsx";

export default function WatchlistsPage() {
  const queryClient = useQueryClient();
  const { accessToken, user } = useAuthStore();
  const isSignedIn = Boolean(accessToken);

  const guestSymbols = useWatchlistStore((s) => s.symbols);
  const addGuestSymbol = useWatchlistStore((s) => s.addSymbol);
  const removeGuestSymbol = useWatchlistStore((s) => s.removeSymbol);

  const [view, setView] = useState<"table" | "cards">("table");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<TickerSearchItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  // Cloud watchlist when signed in
  const { data: cloudList, isLoading: cloudLoading } = useQuery({
    queryKey: ["watchlist-cloud"],
    queryFn: watchlistApi.getAll,
    enabled: isSignedIn,
  });

  const cloudSymbols = useMemo(
    () => (cloudList ? cloudList.map((item) => item.symbol.toUpperCase()) : []),
    [cloudList]
  );

  const activeSymbols = useMemo(() => {
    if (isSignedIn) {
      return cloudSymbols;
    }
    return guestSymbols;
  }, [isSignedIn, cloudSymbols, guestSymbols]);

  const missingFromCloud = useMemo(() => {
    if (!isSignedIn || !cloudList) return [];
    const cloudSet = new Set(cloudSymbols);
    return guestSymbols.filter((sym) => !cloudSet.has(sym.toUpperCase()));
  }, [isSignedIn, cloudList, cloudSymbols, guestSymbols]);

  // Live quotes for active watchlist symbols
  const {
    data: quotes = [],
    isLoading: quotesLoading,
    isFetching: quotesFetching,
    refetch: refetchQuotes,
  } = useQuery({
    queryKey: ["watchlist-quotes", activeSymbols],
    queryFn: () => marketsApi.watchlistQuotes(activeSymbols),
    enabled: activeSymbols.length > 0,
    staleTime: 30_000,
  });

  // Search autocomplete
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await tickersApi.search(q, 10);
        setSearchResults(res);
      } catch {
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const addMutation = useMutation({
    mutationFn: async (symbol: string) => {
      const clean = symbol.toUpperCase();
      addGuestSymbol(clean);
      if (isSignedIn) {
        try {
          await watchlistApi.add(clean);
        } catch (err: any) {
          if (err?.response?.status !== 409) throw err;
        }
      }
      return clean;
    },
    onSuccess: () => {
      setSearchQuery("");
      setSearchResults([]);
      if (isSignedIn) {
        queryClient.invalidateQueries({ queryKey: ["watchlist-cloud"] });
      }
    },
  });

  const removeMutation = useMutation({
    mutationFn: async (symbol: string) => {
      const clean = symbol.toUpperCase();
      removeGuestSymbol(clean);
      if (isSignedIn) {
        await watchlistApi.remove(clean);
      }
      return clean;
    },
    onSuccess: () => {
      if (isSignedIn) {
        queryClient.invalidateQueries({ queryKey: ["watchlist-cloud"] });
      }
    },
  });

  const syncMutation = useMutation({
    mutationFn: async (syms: string[]) => {
      for (const s of syms) {
        try {
          await watchlistApi.add(s);
        } catch (err: any) {
          if (err?.response?.status !== 409) throw err;
        }
      }
      return syms.length;
    },
    onSuccess: (count) => {
      setSyncMessage(`Synced ${count} local ticker${count > 1 ? "s" : ""} to your account.`);
      queryClient.invalidateQueries({ queryKey: ["watchlist-cloud"] });
    },
  });

  const compareHref = useMemo(() => {
    const picks = activeSymbols.slice(0, 4);
    if (picks.length === 1) picks.push("NIFTY50");
    if (picks.length === 0) return "/compare";
    return `/compare?symbols=${picks.map(encodeURIComponent).join(",")}`;
  }, [activeSymbols]);

  const dataAsOf = quotes[0]?.data_as_of ?? null;
  const isBusy = (isSignedIn && cloudLoading) || (activeSymbols.length > 0 && quotesLoading);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-wider text-muted">
            Portfolio Monitor
          </div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-ink">
            Watchlists
          </h1>
          <p className="text-xs text-muted mt-0.5">
            {isSignedIn ? (
              <>
                Cloud synced for <span className="font-mono text-ink">{user?.email || "account"}</span> ·{" "}
                {activeSymbols.length} tracked · Updated {formatIST(dataAsOf)}
              </>
            ) : (
              <>
                {activeSymbols.length} symbols in browser watchlist · Updated {formatIST(dataAsOf)}
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={compareHref}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-border bg-surface text-xs font-medium text-ink hover:border-border-strong transition-colors"
          >
            <GitCompare className="w-3.5 h-3.5 text-accent" />
            Compare top {Math.min(Math.max(activeSymbols.length, 2), 4)} →
          </Link>

          <button
            type="button"
            onClick={() => refetchQuotes()}
            disabled={quotesFetching || activeSymbols.length === 0}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-border bg-surface text-xs text-muted hover:text-ink transition-colors disabled:opacity-50"
            title="Refresh quotes"
          >
            <RefreshCw className={clsx("w-3.5 h-3.5", quotesFetching && "animate-spin")} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          <div className="inline-flex rounded border border-border bg-surface p-0.5">
            <button
              type="button"
              onClick={() => setView("table")}
              className={clsx(
                "inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors",
                view === "table" ? "bg-surface-2 text-ink" : "text-muted hover:text-ink"
              )}
            >
              <List className="w-3.5 h-3.5" /> Table
            </button>
            <button
              type="button"
              onClick={() => setView("cards")}
              className={clsx(
                "inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors",
                view === "cards" ? "bg-surface-2 text-ink" : "text-muted hover:text-ink"
              )}
            >
              <LayoutGrid className="w-3.5 h-3.5" /> Cards
            </button>
          </div>
        </div>
      </div>

      {/* Guest / Cloud Sync Banner */}
      {!isSignedIn ? (
        <div className="panel px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-surface-2/60">
          <div className="flex items-center gap-2 text-xs text-muted">
            <Star className="w-3.5 h-3.5 shrink-0" style={{ color: "#d97706" }} />
            <span>
              <strong className="text-ink font-medium">Saved in this browser</strong> · Sign in free to sync across phone &amp; laptop.
            </span>
          </div>
          <Link
            href="/auth/login?next=/watchlists"
            className="inline-flex items-center gap-1.5 self-start sm:self-auto px-3 py-1 rounded text-xs font-medium text-white shrink-0"
            style={{ backgroundColor: "var(--accent)" }}
          >
            <Lock className="w-3 h-3" /> Sign in to sync
          </Link>
        </div>
      ) : missingFromCloud.length > 0 ? (
        <div className="panel px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-surface-2/60">
          <div className="text-xs text-muted">
            Found <strong className="num text-ink">{missingFromCloud.length}</strong> browser-saved ticker
            {missingFromCloud.length > 1 ? "s" : ""} not yet in your cloud list (
            <span className="font-mono text-ink">{missingFromCloud.slice(0, 4).join(", ")}</span>
            {missingFromCloud.length > 4 ? ` +${missingFromCloud.length - 4}` : ""}).
          </div>
          <button
            type="button"
            onClick={() => syncMutation.mutate(missingFromCloud)}
            disabled={syncMutation.isPending}
            className="inline-flex items-center gap-1.5 self-start sm:self-auto px-3 py-1 rounded text-xs font-medium text-white shrink-0 disabled:opacity-60"
            style={{ backgroundColor: "var(--accent)" }}
          >
            {syncMutation.isPending
              ? "Syncing..."
              : `Sync ${missingFromCloud.length} local ticker${missingFromCloud.length > 1 ? "s" : ""} to account`}
          </button>
        </div>
      ) : null}

      {syncMessage && (
        <div
          className="px-3 py-2 rounded border text-xs font-medium"
          style={{ borderColor: "var(--gain)", color: "var(--gain)", backgroundColor: "var(--gain-soft)" }}
        >
          {syncMessage}
        </div>
      )}

      {/* Add Ticker Autocomplete */}
      <div className="relative max-w-md">
        <div className="flex items-center gap-2 px-3 py-2 rounded border border-border bg-surface focus-within:border-accent">
          <Search className="w-4 h-4 text-muted shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Add stock, ETF or index (e.g. TATAMOTORS, NIFTYBEES)..."
            className="w-full bg-transparent text-sm text-ink placeholder:text-muted outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setSearchResults([]);
              }}
              className="text-muted hover:text-ink"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {(searchResults.length > 0 || searching) && (
          <div className="absolute left-0 right-0 top-full mt-1 z-30 panel shadow-lg max-h-72 overflow-y-auto divide-y divide-border">
            {searching && searchResults.length === 0 ? (
              <div className="px-3 py-2.5 text-xs text-muted">Searching instruments...</div>
            ) : (
              searchResults.map((item) => {
                const already = activeSymbols.includes(item.symbol.toUpperCase());
                return (
                  <button
                    key={item.symbol}
                    type="button"
                    disabled={already || addMutation.isPending}
                    onClick={() => addMutation.mutate(item.symbol)}
                    className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-surface-2 transition-colors disabled:opacity-50"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-ink">{item.symbol}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-2 text-muted font-mono">
                          {item.asset_type}
                        </span>
                      </div>
                      <div className="text-[11px] text-muted truncate">{item.name}</div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <div className="num text-xs text-ink">
                          {formatPriceByAsset(item.price, item.symbol, item.asset_type)}
                        </div>
                        <div
                          className="num text-[11px]"
                          style={{
                            color:
                              item.change_1d_pct == null
                                ? "var(--muted)"
                                : item.change_1d_pct >= 0
                                ? "var(--gain)"
                                : "var(--loss)",
                          }}
                        >
                          {formatPct(item.change_1d_pct)}
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-0.5 px-2 py-1 rounded border border-border text-[11px] font-medium text-ink">
                        <Plus className="w-3 h-3" /> {already ? "Added" : "Add"}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Empty State */}
      {!isBusy && activeSymbols.length === 0 && (
        <div className="panel p-8 text-center space-y-2">
          <div className="text-sm font-medium text-ink">Your watchlist is empty</div>
          <p className="text-xs text-muted max-w-md mx-auto">
            Use the search bar above or click the star icon next to any ticker across Markets, Heatmap, or Screener.
          </p>
          <div className="pt-2">
            <Link
              href="/screener"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-border bg-surface-2 text-xs font-medium text-ink hover:border-border-strong"
            >
              Browse Screener →
            </Link>
          </div>
        </div>
      )}

      {/* Loading Skeleton */}
      {isBusy && (
        <div className="panel p-4 space-y-2">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="h-10 rounded bg-surface-2 animate-pulse" />
          ))}
        </div>
      )}

      {/* Table View */}
      {!isBusy && quotes.length > 0 && view === "table" && (
        <div className="panel overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border bg-surface-2/60 text-[11px] font-mono uppercase tracking-wider text-muted">
                  <th className="sticky left-0 z-10 bg-surface px-3 py-2.5 font-medium min-w-[140px]">
                    Ticker
                  </th>
                  <th className="px-3 py-2.5 font-medium text-right">Price</th>
                  <th className="px-3 py-2.5 font-medium text-right">1D</th>
                  <th className="px-3 py-2.5 font-medium text-right">1M</th>
                  <th className="px-3 py-2.5 font-medium text-right">1Y</th>
                  <th className="px-3 py-2.5 font-medium text-right">RSI-14</th>
                  <th className="px-3 py-2.5 font-medium text-right">Rel Vol</th>
                  <th className="px-3 py-2.5 font-medium min-w-[110px]">52W Range</th>
                  <th className="px-3 py-2.5 font-medium text-right">MTF Book</th>
                  <th className="px-3 py-2.5 font-medium text-center">30D Trend</th>
                  <th className="px-3 py-2.5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-xs">
                {quotes.map((row: GuestWatchlistItem) => {
                  const pos52 = row.range_52w_pos ?? null;
                  return (
                    <tr key={row.symbol} className="hover:bg-surface-2/40 transition-colors">
                      <td className="sticky left-0 z-10 bg-surface px-3 py-2.5">
                        <Link
                          href={`/ticker/${encodeURIComponent(row.symbol)}`}
                          className="font-mono font-semibold text-ink hover:text-accent block"
                        >
                          {row.symbol}
                        </Link>
                        <div className="text-[11px] text-muted truncate max-w-[155px]">
                          {row.sector || row.asset_type}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right num text-ink font-medium whitespace-nowrap">
                        {formatPriceByAsset(row.price, row.symbol, row.asset_type)}
                      </td>
                      <td className="px-3 py-2.5 text-right num whitespace-nowrap" style={pctStyle(row.change_1d_pct)}>
                        {formatPct(row.change_1d_pct)}
                      </td>
                      <td className="px-3 py-2.5 text-right num whitespace-nowrap" style={pctStyle(row.change_1m_pct)}>
                        {formatPct(row.change_1m_pct)}
                      </td>
                      <td className="px-3 py-2.5 text-right num whitespace-nowrap" style={pctStyle(row.change_1y_pct)}>
                        {formatPct(row.change_1y_pct)}
                      </td>
                      <td className="px-3 py-2.5 text-right num whitespace-nowrap">
                        <span
                          className="px-1.5 py-0.5 rounded text-[11px]"
                          style={
                            row.rsi_14 == null
                              ? { color: "var(--muted)" }
                              : row.rsi_14 < 30
                              ? { color: "var(--gain)", backgroundColor: "var(--gain-soft)" }
                              : row.rsi_14 > 70
                              ? { color: "var(--loss)", backgroundColor: "var(--loss-soft)" }
                              : { color: "var(--ink)" }
                          }
                        >
                          {row.rsi_14 != null ? row.rsi_14.toFixed(1) : "—"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right num text-muted whitespace-nowrap">
                        {formatRelVol(row.rel_volume)}
                      </td>
                      <td className="px-3 py-2.5">
                        {pos52 != null ? (
                          <div className="flex items-center gap-2">
                            <div className="w-14 h-1.5 rounded-full bg-surface-2 overflow-hidden shrink-0">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${Math.max(4, Math.min(100, pos52))}%`,
                                  backgroundColor:
                                    pos52 >= 80
                                      ? "var(--gain)"
                                      : pos52 <= 20
                                      ? "var(--loss)"
                                      : "var(--accent)",
                                }}
                              />
                            </div>
                            <span className="num text-[11px] text-muted">{pos52.toFixed(0)}%</span>
                          </div>
                        ) : (
                          <span className="num text-muted">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        {row.mtf_book_cr != null ? (
                          <div className="inline-flex flex-col items-end">
                            <span className="num text-ink">{formatCr(row.mtf_book_cr)}</span>
                            {row.crowding_score != null && (
                              <span className="num text-[10px] text-muted">
                                Crowd {row.crowding_score.toFixed(0)}/100
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="num text-muted">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <div className="inline-flex justify-center">
                          <Sparkline
                            data={row.sparkline_30d}
                            changePct={row.change_1m_pct ?? row.change_1d_pct}
                            width={78}
                            height={24}
                          />
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <Link
                            href={`/ticker/${encodeURIComponent(row.symbol)}`}
                            className="p-1.5 rounded border border-border text-muted hover:text-ink hover:border-border-strong"
                            title="Open Quote"
                          >
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </Link>
                          <Link
                            href={`/alerts?symbol=${encodeURIComponent(row.symbol)}`}
                            className="p-1.5 rounded border border-border text-muted hover:text-ink hover:border-border-strong"
                            title="Set Alert"
                          >
                            <Bell className="w-3.5 h-3.5" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => removeMutation.mutate(row.symbol)}
                            disabled={removeMutation.isPending}
                            className="p-1.5 rounded border border-border text-muted hover:text-ink hover:border-border-strong disabled:opacity-50"
                            title={`Remove ${row.symbol}`}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Cards View */}
      {!isBusy && quotes.length > 0 && view === "cards" && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {quotes.map((row: GuestWatchlistItem) => (
            <div key={row.symbol} className="panel p-3.5 space-y-3 flex flex-col justify-between">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/ticker/${encodeURIComponent(row.symbol)}`}
                      className="font-mono text-sm font-semibold text-ink hover:text-accent"
                    >
                      {row.symbol}
                    </Link>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-2 text-muted font-mono">
                      {row.sector || row.asset_type}
                    </span>
                  </div>
                  <div className="text-xs text-muted truncate mt-0.5">{row.name}</div>
                </div>
                <button
                  type="button"
                  onClick={() => removeMutation.mutate(row.symbol)}
                  className="p-1 rounded border border-border text-muted hover:text-ink"
                  title={`Remove ${row.symbol}`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="num text-lg font-semibold text-ink">
                    {formatPriceByAsset(row.price, row.symbol, row.asset_type)}
                  </div>
                  <div className="flex items-center gap-2 text-xs num mt-0.5">
                    <span style={pctStyle(row.change_1d_pct)}>1D {formatPct(row.change_1d_pct)}</span>
                    <span className="text-muted">·</span>
                    <span style={pctStyle(row.change_1m_pct)}>1M {formatPct(row.change_1m_pct)}</span>
                  </div>
                </div>
                <Sparkline
                  data={row.sparkline_30d}
                  changePct={row.change_1m_pct ?? row.change_1d_pct}
                  width={100}
                  height={34}
                />
              </div>

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-border text-[11px]">
                <div>
                  <div className="text-muted">RSI-14</div>
                  <div className="num text-ink font-medium">
                    {row.rsi_14 != null ? row.rsi_14.toFixed(1) : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-muted">52W Pos</div>
                  <div className="num text-ink font-medium">
                    {row.range_52w_pos != null ? `${row.range_52w_pos.toFixed(0)}%` : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-muted">MTF Book</div>
                  <div className="num text-ink font-medium">
                    {row.mtf_book_cr != null ? formatCr(row.mtf_book_cr) : "—"}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <Link
                  href={`/ticker/${encodeURIComponent(row.symbol)}`}
                  className="flex-1 text-center py-1.5 rounded border border-border text-xs font-medium text-ink hover:bg-surface-2"
                >
                  Open Quote →
                </Link>
                <Link
                  href={`/alerts?symbol=${encodeURIComponent(row.symbol)}`}
                  className="px-2.5 py-1.5 rounded border border-border text-xs text-muted hover:text-ink"
                  title="Set Alert"
                >
                  <Bell className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function pctStyle(val: number | null | undefined) {
  if (val == null) return { color: "var(--muted)" };
  return { color: val >= 0 ? "var(--gain)" : "var(--loss)" };
}
