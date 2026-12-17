"use client";

import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { watchlistApi } from "@/lib/api";
import { useMarketStore, useAlertStore, useUIStore } from "@/store";
import { useMarketStream } from "@/hooks/useMarketStream";
import { WatchlistItem } from "@/types";
import { clsx } from "clsx";
import { formatDistanceToNow } from "date-fns";

export default function DashboardPage() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const { setWatchlist, livePrices, flashState } = useMarketStore();
  const { alerts } = useAlertStore();
  const { addToast } = useUIStore();
  const [addingSymbol, setAddingSymbol] = useState("");

  const { data: watchlist = [], isLoading } = useQuery({
    queryKey: ["watchlist"],
    queryFn: () => watchlistApi.getAll().then((r) => r.data as WatchlistItem[]),
    refetchInterval: 60000,
  });

  useEffect(() => {
    if (watchlist.length) setWatchlist(watchlist);
  }, [watchlist, setWatchlist]);

  const symbols = watchlist.map((i) => i.symbol);
  useMarketStream(symbols);

  const removeMutation = useMutation({
    mutationFn: (symbol: string) => watchlistApi.remove(symbol),
    onSuccess: (_, symbol) => {
      queryClient.invalidateQueries({ queryKey: ["watchlist"] });
      addToast({ message: `${symbol} removed`, type: "info" });
    },
  });

  const addMutation = useMutation({
    mutationFn: (symbol: string) => watchlistApi.add(symbol),
    onSuccess: (_, symbol) => {
      queryClient.invalidateQueries({ queryKey: ["watchlist"] });
      addToast({ message: `${symbol} added to watchlist`, type: "success" });
      setAddingSymbol("");
    },
    onError: (err: any) => {
      addToast({ message: err?.response?.data?.detail || "Failed to add ticker", type: "error" });
    },
  });

  const handleAddTicker = (e: React.FormEvent) => {
    e.preventDefault();
    if (addingSymbol.trim()) addMutation.mutate(addingSymbol.trim().toUpperCase());
  };

  return (
    <div className="space-y-6">
      {/* Market status bar */}
      <div className="flex items-center justify-between py-2 px-4 bg-surface border border-border rounded text-xs">
        <div className="flex items-center gap-4 text-text-secondary">
          <span className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-accent-green inline-block" />
            NYSE Open
          </span>
          <span className="text-text-muted">|</span>
          <span>SPY live via provider chain</span>
        </div>
        <span className="text-text-muted">
          {watchlist.length > 0
            ? `Last data: ${formatDistanceToNow(new Date(), { addSuffix: true })}`
            : "No tickers tracked"}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Watchlist */}
        <div className="lg:col-span-2 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Watchlist</h2>
            <form onSubmit={handleAddTicker} className="flex items-center gap-2">
              <input
                value={addingSymbol}
                onChange={(e) => setAddingSymbol(e.target.value.toUpperCase())}
                placeholder="Add ticker…"
                className="bg-surface border border-border rounded px-3 py-1.5 text-sm text-text-primary placeholder:text-text-muted outline-none focus:border-accent-blue transition-colors w-28"
              />
              <button
                type="submit"
                disabled={addMutation.isPending}
                className="px-3 py-1.5 bg-accent-blue text-white text-sm rounded hover:bg-accent-blue/90 transition-colors disabled:opacity-50"
              >
                {addMutation.isPending ? "…" : "+ Add"}
              </button>
            </form>
          </div>

          {isLoading ? (
            <WatchlistSkeleton />
          ) : watchlist.length === 0 ? (
            <div className="card text-center py-12">
              <p className="text-text-secondary text-sm">No tickers yet</p>
              <p className="text-text-muted text-xs mt-1">
                Search with ⌘K or type a symbol above to get started
              </p>
            </div>
          ) : (
            <div className="card p-0 overflow-hidden">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-border">
                    {["Symbol", "Price", "Change", "RSI", "Vol σ", ""].map((h) => (
                      <th key={h} className="px-4 py-2.5 text-left text-2xs text-text-muted font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {watchlist.map((item) => {
                    const live = livePrices[item.symbol];
                    const flash = flashState[item.symbol];
                    const price = live?.price ?? item.price;
                    const rsi = live?.rsi_14 ?? item.indicators?.rsi_14;
                    const volZ = live?.volume_zscore ?? item.indicators?.volume_zscore;
                    const changePct = item.change_pct;

                    return (
                      <tr
                        key={item.symbol}
                        onClick={() => router.push(`/ticker/${item.symbol}`)}
                        className={clsx(
                          "border-b border-border last:border-0 cursor-pointer transition-colors group",
                          flash === "up" && "flash-up",
                          flash === "down" && "flash-down",
                          "hover:bg-surface-high"
                        )}
                      >
                        <td className="px-4 py-3">
                          <span className="price font-semibold text-sm">{item.symbol}</span>
                        </td>
                        <td className="px-4 py-3">
                          <span className="price text-sm">
                            {price != null ? `$${price.toFixed(2)}` : "—"}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {changePct != null ? (
                            <span
                              className={clsx(
                                "price text-xs font-medium",
                                changePct >= 0 ? "text-accent-green" : "text-accent-red"
                              )}
                            >
                              {changePct >= 0 ? "+" : ""}
                              {changePct.toFixed(2)}%
                            </span>
                          ) : (
                            <span className="text-text-muted text-xs">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {rsi != null ? (
                            <RSIBadge value={rsi} />
                          ) : (
                            <span className="text-text-muted text-xs">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {volZ != null ? (
                            <span
                              className={clsx(
                                "price text-xs",
                                Math.abs(volZ) > 2 ? "text-accent-amber" : "text-text-secondary"
                              )}
                            >
                              {volZ > 0 ? "+" : ""}{volZ.toFixed(1)}σ
                            </span>
                          ) : (
                            <span className="text-text-muted text-xs">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                            <span className="text-xs text-accent-blue">View →</span>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                removeMutation.mutate(item.symbol);
                              }}
                              className="text-xs text-text-muted hover:text-accent-red transition-colors"
                            >
                              Remove
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Recent Alerts */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Recent Alerts</h2>
            <a href="/alerts" className="text-xs text-accent-blue hover:underline">
              View all →
            </a>
          </div>

          {alerts.length === 0 ? (
            <div className="card text-center py-8">
              <p className="text-text-secondary text-sm">No alerts yet</p>
              <p className="text-text-muted text-xs mt-1">Set rules on any ticker to start receiving alerts</p>
            </div>
          ) : (
            <div className="space-y-2">
              {alerts.slice(0, 6).map((alert) => (
                <div
                  key={alert.id}
                  className="card p-3 flex items-start gap-3 hover:border-border/80 transition-colors"
                >
                  <AlertDot composite={alert.composite} signalType={alert.signal_type} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="price text-sm font-semibold">{alert.symbol}</span>
                      <span className="text-2xs text-text-muted">
                        {formatSignalType(alert.signal_type)}
                      </span>
                    </div>
                    <p className="text-2xs text-text-muted mt-0.5">
                      {formatDistanceToNow(new Date(alert.triggered_at), { addSuffix: true })}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function RSIBadge({ value }: { value: number }) {
  const color =
    value < 30 ? "text-accent-green" : value > 70 ? "text-accent-red" : "text-text-secondary";
  return <span className={clsx("price text-xs font-medium", color)}>{value.toFixed(1)}</span>;
}

function AlertDot({ composite, signalType }: { composite: boolean; signalType: string }) {
  const color = composite
    ? "bg-accent-purple"
    : signalType.includes("oversold") || signalType.includes("low")
    ? "bg-accent-green"
    : signalType.includes("overbought") || signalType.includes("high")
    ? "bg-accent-red"
    : "bg-accent-amber";
  return <span className={clsx("w-2 h-2 rounded-full mt-1 shrink-0", color)} />;
}

function formatSignalType(type: string): string {
  const map: Record<string, string> = {
    rsi_oversold: "RSI Oversold",
    rsi_overbought: "RSI Overbought",
    volume_spike: "Volume Spike",
    macd_cross: "MACD Cross",
    bb_breakout: "BB Breakout",
    week_52_hl: "52W High/Low",
  };
  return type.split("+").map((t) => map[t] || t).join(" + ");
}

function WatchlistSkeleton() {
  return (
    <div className="card p-0">
      {[1, 2, 3].map((i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-3 border-b border-border last:border-0">
          <div className="skeleton w-12 h-4" />
          <div className="skeleton w-20 h-4" />
          <div className="skeleton w-12 h-4" />
        </div>
      ))}
    </div>
  );
}
