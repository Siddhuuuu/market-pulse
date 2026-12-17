"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { marketsApi } from "@/lib/api";
import { formatCr, formatINR, formatPct } from "@/lib/format";
import { usePreferencesStore } from "@/store";
import { clsx } from "clsx";

export default function BreadthPage() {
  const [rangeMetric, setRangeMetric] = useState<"stocks" | "mcap">("stocks");
  const theme = usePreferencesStore((s) => s.theme);
  const palette = usePreferencesStore((s) => s.palette);

  const { data, isLoading } = useQuery({
    queryKey: ["markets", "breadth"],
    queryFn: marketsApi.breadth,
    refetchInterval: 300000,
  });

  if (isLoading || !data) {
    return (
      <div className="space-y-4">
        <div className="h-10 panel animate-pulse bg-surface-2" />
        <div className="h-64 panel animate-pulse bg-surface-2" />
        <div className="h-80 panel animate-pulse bg-surface-2" />
      </div>
    );
  }

  const { trailing_windows, range_52w_histogram, sector_breadth_matrix } = data;
  const maxBucketVal = Math.max(
    1,
    ...range_52w_histogram.buckets.map((b) =>
      rangeMetric === "stocks" ? b.pct_of_stocks : b.pct_of_mcap
    )
  );

  const cellStyle = (pct: number | null) => {
    if (pct === null || pct === undefined) return {};
    const isDark = theme === "terminal" || theme === "high-contrast";
    const isPos = pct >= 50;
    const strength = Math.min(1, Math.abs(pct - 50) / 50);
    if (palette === "blue-orange") {
      return {
        backgroundColor: isPos
          ? `rgba(37, 99, 235, ${(0.08 + strength * 0.34).toFixed(2)})`
          : `rgba(234, 88, 12, ${(0.08 + strength * 0.34).toFixed(2)})`,
        color: isDark ? "#ffffff" : "#111318",
      };
    }
    return {
      backgroundColor: isPos
        ? `rgba(21, 128, 61, ${(0.08 + strength * 0.34).toFixed(2)})`
        : `rgba(220, 38, 38, ${(0.08 + strength * 0.34).toFixed(2)})`,
      color: isDark ? "#ffffff" : "#111318",
    };
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-ink">Market Breadth</h1>
        <p className="text-xs text-muted">
          Nifty 500 participation across trailing timeframes, 52-week range deciles, and sector matrix
        </p>
      </div>

      {/* 1. Trailing Window Participation + 52W Range Position */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="panel p-4 space-y-3">
          <div className="border-b border-border pb-2">
            <h2 className="text-sm font-semibold text-ink">Breadth by Trailing Window</h2>
            <p className="text-[11px] text-muted">% of Nifty 500 stocks with positive return (dashed line = 50%)</p>
          </div>
          <div className="space-y-2.5">
            {trailing_windows.map((w) => {
              const isMajorityUp = w.pct_positive >= 50;
              return (
                <div key={w.window} className="grid grid-cols-[44px_1fr_110px] items-center gap-2.5 text-xs">
                  <span className="font-mono font-semibold uppercase text-ink">{w.window}</span>
                  <div className="relative h-4 bg-surface-2 rounded-sm overflow-hidden">
                    <div className="absolute left-1/2 top-0 bottom-0 w-px border-l border-dashed border-ink/50 z-10" />
                    <div
                      className="h-full rounded-sm"
                      style={{
                        width: `${w.pct_positive}%`,
                        backgroundColor: isMajorityUp ? "var(--gain)" : "var(--loss)",
                      }}
                    />
                  </div>
                  <div className="num text-right text-[11px]">
                    <span className="font-semibold text-ink">{w.pct_positive.toFixed(1)}%</span>
                    <span className="text-muted ml-1.5">({formatPct(w.median_return)})</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="panel p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
            <div>
              <h2 className="text-sm font-semibold text-ink">52-Week Range Position</h2>
              <p className="text-[11px] text-muted">
                Median stock sits at <strong className="num text-ink">{range_52w_histogram.median_pos?.toFixed(1) ?? "—"}%</strong> of 52W range
              </p>
            </div>
            <div className="inline-flex items-center rounded border border-border bg-bg p-0.5">
              <button
                type="button"
                onClick={() => setRangeMetric("stocks")}
                className={clsx(
                  "px-2 py-0.5 text-[11px] rounded-sm",
                  rangeMetric === "stocks"
                    ? "bg-surface text-ink font-semibold border border-border"
                    : "text-muted hover:text-ink"
                )}
              >
                % Stocks
              </button>
              <button
                type="button"
                onClick={() => setRangeMetric("mcap")}
                className={clsx(
                  "px-2 py-0.5 text-[11px] rounded-sm",
                  rangeMetric === "mcap"
                    ? "bg-surface text-ink font-semibold border border-border"
                    : "text-muted hover:text-ink"
                )}
              >
                % MCap
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            {range_52w_histogram.buckets.map((b) => {
              const val = rangeMetric === "stocks" ? b.pct_of_stocks : b.pct_of_mcap;
              const widthPct = (val / maxBucketVal) * 100;
              return (
                <div key={b.bucket} className="grid grid-cols-[62px_1fr_84px] items-center gap-2 text-[11px]">
                  <span className="num text-muted">{b.bucket}</span>
                  <div className="h-3 bg-surface-2 rounded-sm overflow-hidden">
                    <div
                      className="h-full rounded-sm bg-accent"
                      style={{ width: `${widthPct}%`, opacity: 0.85 }}
                    />
                  </div>
                  <span className="num text-right text-ink">
                    {val.toFixed(1)}% <span className="text-muted">({b.stock_count})</span>
                  </span>
                </div>
              );
            })}
          </div>

          {/* Near High / Low Highlights */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border text-xs">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted mb-1">
                Largest Near 52W High
              </div>
              {range_52w_histogram.top_near_high.map((s) => (
                <Link
                  key={s.symbol}
                  href={`/ticker/${encodeURIComponent(s.symbol)}`}
                  className="flex items-center justify-between py-0.5 hover:underline"
                >
                  <span className="font-mono font-semibold text-ink">{s.symbol}</span>
                  <span className="num text-[11px]" style={{ color: "var(--gain)" }}>
                    {formatINR(s.price)} · {s.range_52w_pos?.toFixed(0)}%
                  </span>
                </Link>
              ))}
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted mb-1">
                Largest Near 52W Low
              </div>
              {range_52w_histogram.top_near_low.map((s) => (
                <Link
                  key={s.symbol}
                  href={`/ticker/${encodeURIComponent(s.symbol)}`}
                  className="flex items-center justify-between py-0.5 hover:underline"
                >
                  <span className="font-mono font-semibold text-ink">{s.symbol}</span>
                  <span className="num text-[11px]" style={{ color: "var(--loss)" }}>
                    {formatINR(s.price)} · {s.range_52w_pos?.toFixed(0)}%
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* 2. Breadth by Sector Matrix */}
      <section className="panel overflow-hidden">
        <div className="p-3 sm:p-4 border-b border-border">
          <h2 className="text-sm font-semibold text-ink">Breadth by Sector (% Positive)</h2>
          <p className="text-[11px] text-muted">
            Share of sector constituents trading higher across trailing horizons
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-border bg-surface-2 text-muted text-[11px]">
                <th className="sticky left-0 z-10 bg-surface-2 text-left px-3 py-2 font-semibold min-w-[180px]">
                  Sector
                </th>
                <th className="px-3 py-2 text-right font-semibold">Stocks</th>
                <th className="px-3 py-2 text-right font-mono font-semibold">1D</th>
                <th className="px-3 py-2 text-right font-mono font-semibold">5D</th>
                <th className="px-3 py-2 text-right font-mono font-semibold">1M</th>
                <th className="px-3 py-2 text-right font-mono font-semibold">3M</th>
                <th className="px-3 py-2 text-right font-mono font-semibold">YTD</th>
                <th className="px-3 py-2 text-right font-mono font-semibold">1Y</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {sector_breadth_matrix.map((row) => (
                <tr key={row.sector} className="hover:bg-surface-2/40">
                  <td className="sticky left-0 z-10 bg-surface px-3 py-2 font-medium text-ink border-r border-border/50">
                    {row.sector}
                  </td>
                  <td className="num px-3 py-2 text-right text-muted">{row.stock_count}</td>
                  {[
                    row.pct_pos_1d,
                    row.pct_pos_5d,
                    row.pct_pos_1m,
                    row.pct_pos_3m,
                    row.pct_pos_ytd,
                    row.pct_pos_1y,
                  ].map((val, i) => (
                    <td
                      key={i}
                      className="num px-3 py-2 text-right font-medium"
                      style={cellStyle(val)}
                    >
                      {val != null ? `${val.toFixed(0)}%` : "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
