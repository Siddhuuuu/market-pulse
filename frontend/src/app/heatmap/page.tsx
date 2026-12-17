"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { marketsApi } from "@/lib/api";
import { HeatmapSizeBy, HeatmapTimeframe, HeatmapUniverse } from "@/types/market";
import { TreemapHeatmap } from "@/components/charts/TreemapHeatmap";
import { getHeatmapScaleMax, getHeatmapTileColor } from "@/lib/format";
import { usePreferencesStore } from "@/store";
import { clsx } from "clsx";

const UNIVERSES: { id: HeatmapUniverse; label: string }[] = [
  { id: "nifty500", label: "Nifty 500" },
  { id: "nifty50", label: "Nifty 50" },
  { id: "etfs", label: "Indian ETFs" },
];

const TIMEFRAMES: { id: HeatmapTimeframe; label: string }[] = [
  { id: "1d", label: "1D" },
  { id: "5d", label: "5D" },
  { id: "1m", label: "1M" },
  { id: "3m", label: "3M" },
  { id: "ytd", label: "YTD" },
  { id: "1y", label: "1Y" },
];

const QUAD_TFS: HeatmapTimeframe[] = ["1d", "5d", "1m", "ytd"];

function HeatmapContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const theme = usePreferencesStore((s) => s.theme);
  const palette = usePreferencesStore((s) => s.palette);

  const universe = (searchParams.get("universe") as HeatmapUniverse) || "nifty500";
  const timeframe = (searchParams.get("timeframe") as HeatmapTimeframe) || "1d";
  const sizeBy = (searchParams.get("size_by") as HeatmapSizeBy) || "market_cap";
  const layout = (searchParams.get("layout") as "single" | "quad") || "single";

  const [filterQuery, setFilterQuery] = useState("");
  const [hoverSymbol, setHoverSymbol] = useState<string | null>(null);

  const updateParam = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set(key, value);
    router.replace(`/heatmap?${params.toString()}`, { scroll: false });
  };

  const singleQuery = useQuery({
    queryKey: ["markets", "heatmap", universe, timeframe, sizeBy],
    queryFn: () => marketsApi.heatmap({ universe, timeframe, size_by: sizeBy }),
    enabled: layout === "single",
    refetchInterval: 60000,
  });

  const quad1d = useQuery({
    queryKey: ["markets", "heatmap", universe, "1d", sizeBy],
    queryFn: () => marketsApi.heatmap({ universe, timeframe: "1d", size_by: sizeBy }),
    enabled: layout === "quad",
  });
  const quad5d = useQuery({
    queryKey: ["markets", "heatmap", universe, "5d", sizeBy],
    queryFn: () => marketsApi.heatmap({ universe, timeframe: "5d", size_by: sizeBy }),
    enabled: layout === "quad",
  });
  const quad1m = useQuery({
    queryKey: ["markets", "heatmap", universe, "1m", sizeBy],
    queryFn: () => marketsApi.heatmap({ universe, timeframe: "1m", size_by: sizeBy }),
    enabled: layout === "quad",
  });
  const quadYtd = useQuery({
    queryKey: ["markets", "heatmap", universe, "ytd", sizeBy],
    queryFn: () => marketsApi.heatmap({ universe, timeframe: "ytd", size_by: sizeBy }),
    enabled: layout === "quad",
  });

  const quadQueries = [
    { tf: "1d" as HeatmapTimeframe, label: "1D", q: quad1d },
    { tf: "5d" as HeatmapTimeframe, label: "5D", q: quad5d },
    { tf: "1m" as HeatmapTimeframe, label: "1M", q: quad1m },
    { tf: "ytd" as HeatmapTimeframe, label: "YTD", q: quadYtd },
  ];

  const scaleMax = getHeatmapScaleMax(timeframe);
  const legendStops = [-scaleMax, -scaleMax / 2, 0, scaleMax / 2, scaleMax];

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-ink">Market Heatmap</h1>
          <p className="text-xs text-muted">
            Interactive squarified treemap grouped by NSE sector · Click any tile to open full quote
          </p>
        </div>
        <div className="flex items-center gap-1.5 text-xs">
          {legendStops.map((val) => {
            const c = getHeatmapTileColor(val, timeframe, theme, palette);
            return (
              <span
                key={val}
                className="num px-1.5 py-0.5 rounded text-[10px] font-medium"
                style={{ backgroundColor: c.bg, color: c.text }}
              >
                {val > 0 ? `+${val}%` : `${val}%`}
              </span>
            );
          })}
        </div>
      </div>

      {/* Controls Bar */}
      <div className="panel p-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {/* Universe */}
          <div className="inline-flex items-center rounded border border-border bg-bg p-0.5">
            {UNIVERSES.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => updateParam("universe", u.id)}
                className={clsx(
                  "px-2.5 py-1 text-xs rounded-sm transition-colors",
                  universe === u.id
                    ? "bg-surface text-ink font-semibold border border-border"
                    : "text-muted hover:text-ink"
                )}
              >
                {u.label}
              </button>
            ))}
          </div>

          {/* Timeframe (only in Single layout) */}
          {layout === "single" && (
            <div className="inline-flex items-center rounded border border-border bg-bg p-0.5">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => updateParam("timeframe", tf.id)}
                  className={clsx(
                    "px-2 py-1 text-xs font-mono rounded-sm transition-colors",
                    timeframe === tf.id
                      ? "bg-surface text-ink font-semibold border border-border"
                      : "text-muted hover:text-ink"
                  )}
                >
                  {tf.label}
                </button>
              ))}
            </div>
          )}

          {/* Size by */}
          <div className="inline-flex items-center rounded border border-border bg-bg p-0.5">
            {(
              [
                { id: "market_cap", label: "MCap" },
                { id: "turnover", label: "Turnover" },
              ] as { id: HeatmapSizeBy; label: string }[]
            ).map((sb) => (
              <button
                key={sb.id}
                type="button"
                onClick={() => updateParam("size_by", sb.id)}
                className={clsx(
                  "px-2.5 py-1 text-xs rounded-sm transition-colors",
                  sizeBy === sb.id
                    ? "bg-surface text-ink font-semibold border border-border"
                    : "text-muted hover:text-ink"
                )}
              >
                {sb.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
          {/* Quick filter */}
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded border border-border bg-bg w-full sm:w-48">
            <Search className="w-3.5 h-3.5 text-muted shrink-0" />
            <input
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Highlight ticker/sector…"
              className="w-full bg-transparent text-xs text-ink placeholder:text-muted outline-none"
            />
          </div>

          {/* Layout toggle */}
          <div className="inline-flex items-center rounded border border-border bg-bg p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => updateParam("layout", "single")}
              className={clsx(
                "px-2.5 py-1 text-xs rounded-sm",
                layout === "single"
                  ? "bg-surface text-ink font-semibold border border-border"
                  : "text-muted hover:text-ink"
              )}
            >
              Single
            </button>
            <button
              type="button"
              onClick={() => updateParam("layout", "quad")}
              className={clsx(
                "px-2.5 py-1 text-xs rounded-sm",
                layout === "quad"
                  ? "bg-surface text-ink font-semibold border border-border"
                  : "text-muted hover:text-ink"
              )}
            >
              4 Maps
            </button>
          </div>
        </div>
      </div>

      {/* Map Body */}
      {layout === "single" ? (
        singleQuery.isLoading || !singleQuery.data ? (
          <div className="h-[460px] md:h-[680px] panel animate-pulse bg-surface-2" />
        ) : (
          <div className="panel p-2">
            <div className="hidden md:block">
              <TreemapHeatmap
                sectors={singleQuery.data.sectors}
                timeframe={timeframe}
                height={680}
                filterQuery={filterQuery}
              />
            </div>
            <div className="md:hidden">
              <TreemapHeatmap
                sectors={singleQuery.data.sectors}
                timeframe={timeframe}
                height={480}
                filterQuery={filterQuery}
                compact
              />
            </div>
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {quadQueries.map(({ tf, label, q }) => (
            <div key={tf} className="panel p-2.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono font-semibold text-ink">{label} Performance</span>
                {hoverSymbol && (
                  <span className="font-mono text-[11px] text-accent">
                    Focused: {hoverSymbol}
                  </span>
                )}
              </div>
              {q.isLoading || !q.data ? (
                <div className="h-[340px] rounded border border-border bg-surface-2 animate-pulse" />
              ) : (
                <TreemapHeatmap
                  sectors={q.data.sectors}
                  timeframe={tf}
                  height={340}
                  highlightedSymbol={hoverSymbol}
                  onHoverSymbol={setHoverSymbol}
                  filterQuery={filterQuery}
                  compact
                />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function HeatmapPage() {
  return (
    <Suspense fallback={<div className="h-[600px] panel animate-pulse bg-surface-2" />}>
      <HeatmapContent />
    </Suspense>
  );
}
