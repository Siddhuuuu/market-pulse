"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Flame } from "lucide-react";
import { marketsApi } from "@/lib/api";
import { useWatchlistStore } from "@/store";
import {
  formatCr,
  formatINR,
  formatPct,
  formatPriceByAsset,
  formatRelVol,
} from "@/lib/format";
import { HeatmapTimeframe, MoverItem } from "@/types/market";
import { Sparkline } from "@/components/charts/Sparkline";
import { TreemapHeatmap } from "@/components/charts/TreemapHeatmap";
import { TickerBadge } from "@/components/charts/TickerBadge";
import { clsx } from "clsx";

const HEATMAP_TFS: { id: HeatmapTimeframe; label: string }[] = [
  { id: "1d", label: "1D" },
  { id: "5d", label: "5D" },
  { id: "1m", label: "1M" },
  { id: "3m", label: "3M" },
  { id: "ytd", label: "YTD" },
  { id: "1y", label: "1Y" },
];

type SectorTf = "1d" | "5d" | "1m" | "ytd" | "1y";
type Top10Tf = "1d" | "ytd" | "1y";
type MacroTf = "1d" | "5d" | "1m" | "ytd";

export default function MarketsHomePage() {
  const [heatmapTf, setHeatmapTf] = useState<HeatmapTimeframe>("1d");
  const [moverTab, setMoverTab] = useState<"gainers" | "losers" | "volume_leaders">("gainers");
  const [sectorTf, setSectorTf] = useState<SectorTf>("1d");
  const [top10Tf, setTop10Tf] = useState<Top10Tf>("ytd");
  const [macroTf, setMacroTf] = useState<MacroTf>("1d");

  const watchlistSymbols = useWatchlistStore((s) => s.symbols);

  const { data: overview, isLoading: overviewLoading } = useQuery({
    queryKey: ["markets", "overview"],
    queryFn: marketsApi.overview,
    refetchInterval: 60000,
  });

  const { data: heatmapData, isLoading: heatmapLoading } = useQuery({
    queryKey: ["markets", "heatmap", "nifty500", heatmapTf, "market_cap"],
    queryFn: () =>
      marketsApi.heatmap({ universe: "nifty500", timeframe: heatmapTf, size_by: "market_cap" }),
    refetchInterval: 60000,
  });

  const { data: watchlistQuotes = [] } = useQuery({
    queryKey: ["markets", "watchlist-quotes", watchlistSymbols.join(",")],
    queryFn: () => marketsApi.watchlistQuotes(watchlistSymbols),
    enabled: watchlistSymbols.length > 0,
    refetchInterval: 60000,
  });

  if (overviewLoading || !overview) {
    return (
      <div className="space-y-4">
        <div className="h-9 panel animate-pulse bg-surface-2" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 panel animate-pulse bg-surface-2" />
          ))}
        </div>
        <div className="h-[420px] panel animate-pulse bg-surface-2" />
      </div>
    );
  }

  const {
    market_status,
    hero_indices,
    breadth_summary,
    sector_indices,
    movers,
    macro_strip,
    top_10_vs_nifty,
    mtf_highlight,
  } = overview;

  const activeMovers: MoverItem[] = movers[moverTab].slice(0, 10);
  const maxDistCount = Math.max(
    1,
    ...(breadth_summary.return_distribution?.map((b) => b.count) || [1])
  );
  const advPct =
    breadth_summary.total > 0
      ? (breadth_summary.advancers / breadth_summary.total) * 100
      : 50;

  const sectorChange = (s: (typeof sector_indices)[number]) => {
    if (sectorTf === "5d") return s.change_5d_pct;
    if (sectorTf === "1m") return s.change_1m_pct;
    if (sectorTf === "ytd") return s.change_ytd_pct;
    if (sectorTf === "1y") return s.change_1y_pct;
    return s.change_1d_pct;
  };
  const maxSectorAbs = Math.max(
    1,
    ...sector_indices.map((s) => Math.abs(sectorChange(s) ?? 0))
  );

  const top10Val = (t: (typeof top_10_vs_nifty)[number]) => {
    if (top10Tf === "1d") return t.change_1d_pct;
    if (top10Tf === "1y") return t.change_1y_pct;
    return t.change_ytd_pct;
  };
  const niftyBench = top_10_vs_nifty.find((t) => t.is_benchmark);
  const niftyBenchVal = niftyBench ? top10Val(niftyBench) : null;
  const maxTop10Abs = Math.max(1, ...top_10_vs_nifty.map((t) => Math.abs(top10Val(t) ?? 0)));

  const macroVal = (m: (typeof macro_strip)[number]) => {
    if (macroTf === "5d") return m.change_5d_pct;
    if (macroTf === "1m") return m.change_1m_pct;
    if (macroTf === "ytd") return m.change_ytd_pct;
    return m.change_1d_pct;
  };

  return (
    <div className="space-y-5">
      {/* 1. Session Status Strip */}
      <div className="panel px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 font-medium text-ink">
            <span
              className="w-2 h-2 rounded-full"
              style={{
                backgroundColor: market_status.is_open ? "var(--gain)" : "var(--muted)",
              }}
            />
            {market_status.session_label}
          </span>
          <span className="text-border-strong">|</span>
          <span className="num text-muted">{market_status.current_time_ist}</span>
          <span className="hidden sm:inline text-border-strong">·</span>
          <span className="hidden sm:inline text-muted">{market_status.next_event_label}</span>
        </div>
        {market_status.data_as_of && (
          <div className="text-[11px] text-muted num">
            Data as of {market_status.data_as_of}
          </div>
        )}
      </div>

      {/* 2. Hero Indices Grid */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        {hero_indices.map((idx) => {
          const isUp = (idx.change_1d_pct ?? 0) >= 0;
          return (
            <Link
              key={idx.symbol}
              href={`/ticker/${encodeURIComponent(idx.symbol)}`}
              className="panel p-3 hover:border-border-strong transition-colors flex flex-col justify-between gap-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-ink truncate">{idx.name}</div>
                  <div className="font-mono text-[10px] text-muted">{idx.symbol}</div>
                </div>
                <Sparkline
                  data={idx.sparkline_30d}
                  prevClose={idx.prev_close}
                  changePct={idx.change_1d_pct}
                  width={70}
                  height={24}
                  className="shrink-0"
                />
              </div>

              <div className="flex items-baseline justify-between gap-2">
                <span className="num text-base sm:text-lg font-semibold text-ink">
                  {formatPriceByAsset(idx.price, idx.symbol, "INDEX")}
                </span>
                <span
                  className="num text-xs font-semibold px-1.5 py-0.5 rounded"
                  style={{
                    color: isUp ? "var(--gain)" : "var(--loss)",
                    backgroundColor: isUp ? "var(--gain-soft)" : "var(--loss-soft)",
                  }}
                >
                  {formatPct(idx.change_1d_pct)}
                </span>
              </div>

              <div className="flex items-center justify-between text-[10px] text-muted num border-t border-border/60 pt-1.5">
                <span>O {formatPriceByAsset(idx.open, idx.symbol, "INDEX")}</span>
                <span>H {formatPriceByAsset(idx.high, idx.symbol, "INDEX")}</span>
                <span>L {formatPriceByAsset(idx.low, idx.symbol, "INDEX")}</span>
              </div>
            </Link>
          );
        })}
      </section>

      {/* 3. Guest Watchlist Strip */}
      <section className="panel px-3 py-2.5">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">
              Your Watchlist
            </h2>
            <span className="num text-[10px] px-1.5 py-0.2 rounded bg-surface-2 border border-border text-muted">
              {watchlistSymbols.length}
            </span>
          </div>
          <Link
            href="/watchlists"
            className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
          >
            Manage <ArrowRight className="w-3 h-3" />
          </Link>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          {watchlistQuotes.length === 0 ? (
            <span className="text-xs text-muted py-1">
              No watchlist symbols yet — star any ticker or open Watchlists.
            </span>
          ) : (
            watchlistQuotes.map((item) => {
              const isUp = (item.change_1d_pct ?? 0) >= 0;
              return (
                <Link
                  key={item.symbol}
                  href={`/ticker/${encodeURIComponent(item.symbol)}`}
                  className="shrink-0 flex items-center gap-2.5 px-2.5 py-1.5 rounded border border-border bg-bg hover:border-border-strong transition-colors"
                >
                  <div>
                    <div className="font-mono text-xs font-semibold text-ink">{item.symbol}</div>
                    <div className="num text-[11px] text-muted">
                      {formatPriceByAsset(item.price, item.symbol, item.asset_type)}
                    </div>
                  </div>
                  <Sparkline
                    data={item.sparkline_30d}
                    changePct={item.change_1d_pct}
                    width={46}
                    height={18}
                  />
                  <span
                    className="num text-xs font-semibold"
                    style={{ color: isUp ? "var(--gain)" : "var(--loss)" }}
                  >
                    {formatPct(item.change_1d_pct)}
                  </span>
                </Link>
              );
            })
          )}
        </div>
      </section>

      {/* 4. Embedded Nifty 500 Market Heatmap */}
      <section className="panel p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-ink">
              Nifty 500 Market Heatmap
            </h2>
            <p className="text-[11px] text-muted">
              {heatmapData ? `${heatmapData.total_count} constituents grouped by sector` : "Loading map…"}
            </p>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            <div className="inline-flex items-center rounded border border-border bg-bg p-0.5">
              {HEATMAP_TFS.map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => setHeatmapTf(tf.id)}
                  className={clsx(
                    "px-2 py-1 text-[11px] font-mono rounded-sm transition-colors",
                    heatmapTf === tf.id
                      ? "bg-surface text-ink font-semibold border border-border"
                      : "text-muted hover:text-ink"
                  )}
                >
                  {tf.label}
                </button>
              ))}
            </div>
            <Link
              href={`/heatmap?timeframe=${heatmapTf}`}
              className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline whitespace-nowrap"
            >
              Full map <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
        </div>

        {heatmapLoading || !heatmapData ? (
          <div className="h-[360px] md:h-[460px] rounded border border-border bg-surface-2 animate-pulse" />
        ) : (
          <>
            <div className="hidden md:block">
              <TreemapHeatmap
                sectors={heatmapData.sectors}
                timeframe={heatmapTf}
                height={460}
              />
            </div>
            <div className="md:hidden">
              <TreemapHeatmap
                sectors={heatmapData.sectors}
                timeframe={heatmapTf}
                height={360}
                compact
              />
            </div>
          </>
        )}
      </section>

      {/* 5. Mid Section: Session Movers + Breadth & Return Distribution */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Session Movers */}
        <div className="panel p-3 sm:p-4 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-border">
            <div className="inline-flex items-center rounded border border-border bg-bg p-0.5">
              {(
                [
                  { id: "gainers", label: "Gainers" },
                  { id: "losers", label: "Losers" },
                  { id: "volume_leaders", label: "Vol Leaders" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setMoverTab(t.id)}
                  className={clsx(
                    "px-2.5 py-1 text-xs rounded-sm font-medium transition-colors",
                    moverTab === t.id
                      ? "bg-surface text-ink font-semibold border border-border"
                      : "text-muted hover:text-ink"
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <Link
              href="/movers"
              className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
            >
              All movers <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          <div className="divide-y divide-border/60 mt-1">
            {activeMovers.map((m) => {
              const isUp = (m.change_1d_pct ?? 0) >= 0;
              return (
                <div
                  key={m.symbol}
                  className="py-2 flex items-center justify-between gap-2 text-xs hover:bg-surface-2/50 px-1 rounded"
                >
                  <div className="min-w-0 flex-1">
                    <TickerBadge symbol={m.symbol} />
                    <div className="text-[11px] text-muted truncate pl-5">{m.name}</div>
                  </div>
                  <Sparkline
                    data={m.sparkline_30d}
                    changePct={m.change_1d_pct}
                    width={62}
                    height={22}
                    className="hidden sm:block shrink-0"
                  />
                  <div className="text-right shrink-0 w-20">
                    <div className="num font-medium text-ink">{formatINR(m.price)}</div>
                    <div className="num text-[10px] text-muted">
                      {m.rel_volume != null ? `${formatRelVol(m.rel_volume)} vol` : formatCr(m.turnover_cr)}
                    </div>
                  </div>
                  <div
                    className="num font-semibold text-right w-16 shrink-0"
                    style={{ color: isUp ? "var(--gain)" : "var(--loss)" }}
                  >
                    {formatPct(m.change_1d_pct)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Nifty 500 Breadth + Return Distribution */}
        <div className="panel p-3 sm:p-4 space-y-3.5">
          <div className="flex items-center justify-between border-b border-border pb-2.5">
            <div>
              <h2 className="text-sm font-semibold text-ink">
                Nifty 500 Breadth &amp; Distribution
              </h2>
              <p className="text-[11px] text-muted">
                {breadth_summary.total} active stocks · {breadth_summary.near_52w_high} near 52W high · {breadth_summary.near_52w_low} near 52W low
              </p>
            </div>
            <Link
              href="/breadth"
              className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
            >
              Details <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          {/* Advancers vs Decliners bar */}
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="num font-semibold" style={{ color: "var(--gain)" }}>
                Advancers {breadth_summary.advancers} ({advPct.toFixed(0)}%)
              </span>
              <span className="num text-muted text-[11px]">
                Unch {breadth_summary.unchanged}
              </span>
              <span className="num font-semibold" style={{ color: "var(--loss)" }}>
                Decliners {breadth_summary.decliners} ({(100 - advPct).toFixed(0)}%)
              </span>
            </div>
            <div className="h-2.5 w-full rounded-sm overflow-hidden flex bg-surface-2 border border-border">
              <div
                style={{ width: `${advPct}%`, backgroundColor: "var(--gain)" }}
                className="h-full"
              />
              <div
                style={{ width: `${100 - advPct}%`, backgroundColor: "var(--loss)" }}
                className="h-full"
              />
            </div>
          </div>

          {/* Histogram of Daily Return Buckets */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-muted">Daily Return Distribution</div>
            {breadth_summary.return_distribution.map((b) => {
              const isPos = b.bucket.startsWith("0%") || b.bucket.startsWith("1%") || b.bucket.startsWith("2.5%") || b.bucket.startsWith(">");
              const pctW = (b.count / maxDistCount) * 100;
              return (
                <div key={b.bucket} className="grid grid-cols-[92px_1fr_36px] items-center gap-2 text-[11px]">
                  <span className="num text-muted text-right">{b.bucket}</span>
                  <div className="h-3 bg-surface-2 rounded-sm overflow-hidden">
                    <div
                      className="h-full rounded-sm"
                      style={{
                        width: `${pctW}%`,
                        backgroundColor: isPos ? "var(--gain)" : "var(--loss)",
                        opacity: 0.85,
                      }}
                    />
                  </div>
                  <span className="num text-ink text-right">{b.count}</span>
                </div>
              );
            })}
          </div>

          {/* Summary Stats */}
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-2 border-t border-border text-[11px]">
            <div>
              <div className="text-muted">Median</div>
              <div className="num font-semibold text-ink">{formatPct(breadth_summary.median_change_1d)}</div>
            </div>
            <div>
              <div className="text-muted">Mean</div>
              <div className="num font-semibold text-ink">{formatPct(breadth_summary.avg_change_1d)}</div>
            </div>
            <div>
              <div className="text-muted">Cap-Wt</div>
              <div className="num font-semibold text-ink">{formatPct(breadth_summary.cap_weighted_1d)}</div>
            </div>
            <div>
              <div className="text-muted">Dispersion</div>
              <div className="num font-semibold text-ink">
                {breadth_summary.dispersion_std != null ? `${breadth_summary.dispersion_std.toFixed(2)}%` : "—"}
              </div>
            </div>
            <div>
              <div className="text-muted">Best</div>
              <div className="num font-semibold truncate" style={{ color: "var(--gain)" }}>
                {breadth_summary.best_stock
                  ? `${breadth_summary.best_stock.symbol} ${formatPct(breadth_summary.best_stock.change_1d_pct)}`
                  : "—"}
              </div>
            </div>
            <div>
              <div className="text-muted">Worst</div>
              <div className="num font-semibold truncate" style={{ color: "var(--loss)" }}>
                {breadth_summary.worst_stock
                  ? `${breadth_summary.worst_stock.symbol} ${formatPct(breadth_summary.worst_stock.change_1d_pct)}`
                  : "—"}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6. MTF Leverage Highlight Banner */}
      {mtf_highlight && (
        <section className="panel p-3 sm:p-4 bg-surface">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Flame className="w-4 h-4 text-accent" />
                <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                  NSE Margin Trade Funding (MTF) Book · {mtf_highlight.trade_date}
                </span>
              </div>
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <span className="num text-xl font-bold text-ink">
                  {formatCr(mtf_highlight.total_book_cr)}
                </span>
                {mtf_highlight.book_change_cr != null && (
                  <span
                    className="num text-xs font-semibold"
                    style={{
                      color: mtf_highlight.book_change_cr >= 0 ? "var(--gain)" : "var(--loss)",
                    }}
                  >
                    {mtf_highlight.book_change_cr >= 0 ? "+" : ""}
                    {formatCr(mtf_highlight.book_change_cr)} ({formatPct(mtf_highlight.book_change_pct)}) 1D
                  </span>
                )}
                {mtf_highlight.net_flow_cr != null && (
                  <span className="num text-xs text-muted">
                    Net intraday flow: <strong className="text-ink">{formatCr(mtf_highlight.net_flow_cr)}</strong> · {mtf_highlight.securities_count} stocks
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {mtf_highlight.unusual_movers.slice(0, 4).map((u) => (
                <Link
                  key={u.symbol}
                  href={`/ticker/${encodeURIComponent(u.symbol)}`}
                  className="px-2.5 py-1.5 rounded border border-border bg-bg hover:border-border-strong text-xs flex items-center gap-2"
                >
                  <span className="font-mono font-semibold text-ink">{u.symbol}</span>
                  <span
                    className="num text-[11px] font-semibold"
                    style={{
                      color: u.direction === "building" ? "var(--gain)" : "var(--loss)",
                    }}
                  >
                    {u.zscore_20d != null ? `${u.zscore_20d > 0 ? "+" : ""}${u.zscore_20d.toFixed(1)}σ` : "—"}
                  </span>
                </Link>
              ))}
              <Link
                href="/mtf"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-accent text-white text-xs font-medium hover:opacity-95"
              >
                Open MTF Intelligence <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* 7. Lower Section: Sectoral Indices + Top 10 Heavyweights vs NIFTY 50 */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Sectoral Indices */}
        <div className="panel p-3 sm:p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
            <h2 className="text-sm font-semibold text-ink">Sectoral Indices</h2>
            <div className="inline-flex items-center rounded border border-border bg-bg p-0.5">
              {(["1d", "5d", "1m", "ytd", "1y"] as SectorTf[]).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setSectorTf(tf)}
                  className={clsx(
                    "px-2 py-0.5 text-[11px] font-mono uppercase rounded-sm",
                    sectorTf === tf
                      ? "bg-surface text-ink font-semibold border border-border"
                      : "text-muted hover:text-ink"
                  )}
                >
                  {tf}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            {sector_indices.map((s) => {
              const val = sectorChange(s);
              const isPos = (val ?? 0) >= 0;
              const barPct = val != null ? (Math.abs(val) / maxSectorAbs) * 50 : 0;
              return (
                <Link
                  key={s.symbol}
                  href={`/ticker/${encodeURIComponent(s.symbol)}`}
                  className="grid grid-cols-[120px_1fr_58px_58px] sm:grid-cols-[140px_1fr_64px_64px] items-center gap-2 text-xs hover:bg-surface-2/60 px-1 py-0.5 rounded"
                >
                  <span className="truncate font-medium text-ink">{s.name.replace("Nifty ", "")}</span>
                  {/* Diverging bar around 50% center */}
                  <div className="relative h-3 bg-surface-2 rounded-sm overflow-hidden">
                    <div className="absolute left-1/2 top-0 bottom-0 w-px bg-border-strong" />
                    {val != null && (
                      <div
                        className="absolute top-0.5 bottom-0.5 rounded-sm"
                        style={{
                          left: isPos ? "50%" : `${50 - barPct}%`,
                          width: `${barPct}%`,
                          backgroundColor: isPos ? "var(--gain)" : "var(--loss)",
                        }}
                      />
                    )}
                  </div>
                  <div className="hidden sm:flex justify-end">
                    <Sparkline data={s.sparkline_30d} changePct={val} width={52} height={18} />
                  </div>
                  <span
                    className="num text-right font-semibold"
                    style={{ color: isPos ? "var(--gain)" : "var(--loss)" }}
                  >
                    {formatPct(val)}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>

        {/* Top 10 Heavyweights vs NIFTY 50 */}
        <div className="panel p-3 sm:p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
            <div>
              <h2 className="text-sm font-semibold text-ink">Top 10 Heavyweights vs NIFTY 50</h2>
              {niftyBenchVal != null && (
                <p className="text-[11px] text-muted num">
                  NIFTY 50 ({top10Tf.toUpperCase()}): {formatPct(niftyBenchVal)}
                </p>
              )}
            </div>
            <div className="inline-flex items-center rounded border border-border bg-bg p-0.5">
              {(["1d", "ytd", "1y"] as Top10Tf[]).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTop10Tf(tf)}
                  className={clsx(
                    "px-2 py-0.5 text-[11px] font-mono uppercase rounded-sm",
                    top10Tf === tf
                      ? "bg-surface text-ink font-semibold border border-border"
                      : "text-muted hover:text-ink"
                  )}
                >
                  {tf}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 relative">
            {top_10_vs_nifty.map((item) => {
              const val = top10Val(item);
              const isPos = (val ?? 0) >= 0;
              const barPct = val != null ? (Math.abs(val) / maxTop10Abs) * 50 : 0;
              const benchLeft =
                niftyBenchVal != null
                  ? 50 + (niftyBenchVal / maxTop10Abs) * 50
                  : null;

              return (
                <Link
                  key={item.symbol}
                  href={`/ticker/${encodeURIComponent(item.symbol)}`}
                  className={clsx(
                    "grid grid-cols-[100px_1fr_62px] items-center gap-2 text-xs px-1 py-0.5 rounded hover:bg-surface-2/60",
                    item.is_benchmark && "bg-surface-2 font-semibold border border-border"
                  )}
                >
                  <div className="truncate font-mono text-ink">{item.symbol}</div>
                  <div className="relative h-3.5 bg-surface-2 rounded-sm overflow-hidden">
                    <div className="absolute left-1/2 top-0 bottom-0 w-px bg-border-strong" />
                    {benchLeft !== null && (
                      <div
                        className="absolute top-0 bottom-0 w-0 border-l border-dashed border-ink/60 z-10"
                        style={{ left: `${Math.min(98, Math.max(2, benchLeft))}%` }}
                      />
                    )}
                    {val != null && (
                      <div
                        className="absolute top-0.5 bottom-0.5 rounded-sm"
                        style={{
                          left: isPos ? "50%" : `${50 - barPct}%`,
                          width: `${barPct}%`,
                          backgroundColor: item.is_benchmark
                            ? "var(--accent)"
                            : isPos
                            ? "var(--gain)"
                            : "var(--loss)",
                        }}
                      />
                    )}
                  </div>
                  <span
                    className="num text-right font-semibold"
                    style={{
                      color: item.is_benchmark
                        ? "var(--accent)"
                        : isPos
                        ? "var(--gain)"
                        : "var(--loss)",
                    }}
                  >
                    {formatPct(val)}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* 8. Global & Macro Strip */}
      <section className="panel p-3 sm:p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink">India Volatility, FX &amp; Global Macro</h2>
          <div className="inline-flex items-center rounded border border-border bg-bg p-0.5">
            {(["1d", "5d", "1m", "ytd"] as MacroTf[]).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setMacroTf(tf)}
                className={clsx(
                  "px-2 py-0.5 text-[11px] font-mono uppercase rounded-sm",
                  macroTf === tf
                    ? "bg-surface text-ink font-semibold border border-border"
                    : "text-muted hover:text-ink"
                )}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9 gap-2">
          {macro_strip.map((m) => {
            const val = macroVal(m);
            const isUp = (val ?? 0) >= 0;
            return (
              <Link
                key={m.symbol}
                href={`/ticker/${encodeURIComponent(m.symbol)}`}
                className="p-2.5 rounded border border-border bg-bg hover:border-border-strong transition-colors space-y-1.5"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-[11px] font-semibold text-ink truncate">
                    {m.symbol}
                  </span>
                  <span
                    className="num text-[11px] font-semibold"
                    style={{ color: isUp ? "var(--gain)" : "var(--loss)" }}
                  >
                    {formatPct(val)}
                  </span>
                </div>
                <div className="num text-xs font-medium text-ink">
                  {formatPriceByAsset(m.price, m.symbol, m.asset_type)}
                </div>
                <Sparkline data={m.sparkline_30d} changePct={val} width={88} height={22} className="w-full" />
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
