"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { watchlistApi, alertsApi } from "@/lib/api";
import { useMarketStore, useUIStore } from "@/store";
import { useMarketStream } from "@/hooks/useMarketStream";
import { AlertRule } from "@/types";
import { clsx } from "clsx";

const PERIODS = ["1W", "1M", "3M", "6M", "1Y", "2Y"] as const;

export default function TickerPage() {
  const { symbol } = useParams<{ symbol: string }>();
  const sym = symbol?.toUpperCase() ?? "";
  const router = useRouter();
  const queryClient = useQueryClient();
  const { addToast } = useUIStore();
  const { livePrices } = useMarketStore();
  const [period, setPeriod] = useState<typeof PERIODS[number]>("3M");
  const chartRef = useRef<HTMLDivElement>(null);
  const chartInstance = useRef<any>(null);

  useMarketStream([sym]);
  const liveData = livePrices[sym];

  const { data: snapshot } = useQuery({
    queryKey: ["snapshot", sym],
    queryFn: () => watchlistApi.snapshot(sym).then((r) => r.data),
    refetchInterval: 30000,
  });

  const { data: bars = [] } = useQuery({
    queryKey: ["bars", sym, period],
    queryFn: () => watchlistApi.bars(sym, period).then((r) => r.data),
  });

  const { data: rule } = useQuery({
    queryKey: ["alert-rule", sym],
    queryFn: () => alertsApi.getRule(sym).then((r) => r.data as AlertRule),
  });

  const [localRule, setLocalRule] = useState<AlertRule | null>(null);
  useEffect(() => {
    if (rule && !localRule) setLocalRule(rule);
  }, [rule]);

  const saveRuleMutation = useMutation({
    mutationFn: (data: AlertRule) => alertsApi.saveRule(sym, data),
    onSuccess: () => {
      addToast({ message: "Alert rules saved", type: "success" });
      queryClient.invalidateQueries({ queryKey: ["alert-rule", sym] });
    },
    onError: () => addToast({ message: "Failed to save rules", type: "error" }),
  });

  // lightweight-charts v4 API
  useEffect(() => {
    if (!chartRef.current || bars.length === 0) return;

    const init = async () => {
      const LWC = await import("lightweight-charts");
      if (chartInstance.current) {
        chartInstance.current.remove();
        chartInstance.current = null;
      }

      const chart = LWC.createChart(chartRef.current!, {
        width: chartRef.current!.clientWidth,
        height: 320,
        layout: { background: { color: "#111118" }, textColor: "#8888AA" },
        grid: { vertLines: { color: "#2A2A3A" }, horzLines: { color: "#2A2A3A" } },
        crosshair: { mode: 1 },
        rightPriceScale: { borderColor: "#2A2A3A" },
        timeScale: { borderColor: "#2A2A3A", timeVisible: true },
      });

      // v4 API: addCandlestickSeries (not addSeries)
      const cSeries = chart.addCandlestickSeries({
        upColor: "#22C55E",
        downColor: "#EF4444",
        borderVisible: false,
        wickUpColor: "#22C55E",
        wickDownColor: "#EF4444",
      });

      cSeries.setData(bars);
      chart.timeScale().fitContent();
      chartInstance.current = chart;

      const ro = new ResizeObserver(() => {
        if (chartRef.current && chartInstance.current) {
          chartInstance.current.resize(chartRef.current.clientWidth, 320);
        }
      });
      ro.observe(chartRef.current!);
      return () => ro.disconnect();
    };

    init();
    return () => {
      if (chartInstance.current) {
        chartInstance.current.remove();
        chartInstance.current = null;
      }
    };
  }, [bars]);

  const price = liveData?.price ?? snapshot?.price;
  const ind = snapshot?.indicators;
  const rsiColor = ind?.rsi_14 == null ? "text-text-secondary"
    : ind.rsi_14 < 30 ? "text-accent-green"
    : ind.rsi_14 > 70 ? "text-accent-red"
    : "text-text-secondary";

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <button onClick={() => router.back()} className="text-xs text-text-muted hover:text-text-secondary mb-2 flex items-center gap-1 transition-colors">
            ← Back
          </button>
          <h1 className="text-xl font-bold">{sym}</h1>
          <div className="flex items-center gap-3 mt-1">
            {price != null && <span className="price text-2xl font-bold">${price.toFixed(2)}</span>}
            {snapshot?.source && <span className="badge bg-surface-high text-text-muted text-2xs">via {snapshot.source}</span>}
          </div>
        </div>
        <button
          onClick={() => watchlistApi.add(sym).then(() => addToast({ message: `${sym} added`, type: "success" }))}
          className="px-3 py-1.5 border border-border rounded text-sm text-text-secondary hover:text-text-primary hover:border-text-secondary transition-colors"
        >
          + Watchlist
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-4 gap-6">
        <div className="xl:col-span-3 space-y-3">
          <div className="flex gap-1 bg-surface border border-border rounded p-1 w-fit">
            {PERIODS.map((p) => (
              <button key={p} onClick={() => setPeriod(p)}
                className={clsx("px-3 py-1 text-xs rounded transition-colors",
                  period === p ? "bg-surface-high text-text-primary" : "text-text-muted hover:text-text-secondary"
                )}>
                {p}
              </button>
            ))}
          </div>
          <div className="card p-0 overflow-hidden">
            {bars.length === 0
              ? <div className="h-80 flex items-center justify-center text-text-muted text-sm">Loading chart…</div>
              : <div ref={chartRef} className="w-full" />
            }
          </div>
        </div>

        <div className="space-y-3">
          <div className="card">
            <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-3">Indicators</h3>
            <div className="space-y-2.5">
              <IndicatorRow label="RSI 14" value={ind?.rsi_14?.toFixed(1)} colorClass={rsiColor} />
              <IndicatorRow label="MACD" value={ind?.macd?.toFixed(4)} />
              <IndicatorRow label="BB Upper" value={ind?.bb_upper ? `$${ind.bb_upper.toFixed(2)}` : null} />
              <IndicatorRow label="BB Lower" value={ind?.bb_lower ? `$${ind.bb_lower.toFixed(2)}` : null} />
              <IndicatorRow label="Vol Z-score" value={ind?.volume_zscore ? `${ind.volume_zscore > 0 ? "+" : ""}${ind.volume_zscore.toFixed(2)}σ` : null}
                colorClass={ind?.volume_zscore && Math.abs(ind.volume_zscore) > 2 ? "text-accent-amber" : undefined} />
              <div className="divider my-2" />
              <IndicatorRow label="52W High" value={ind?.week_52_high ? `$${ind.week_52_high.toFixed(2)}` : null} />
              <IndicatorRow label="52W Low" value={ind?.week_52_low ? `$${ind.week_52_low.toFixed(2)}` : null} />
            </div>
          </div>
        </div>
      </div>

      {localRule && (
        <div className="card">
          <h3 className="text-sm font-semibold mb-4">Alert Rules</h3>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-4">
            {ALERT_CONDITIONS.map(({ key, label }) => (
              <label key={key} className="flex items-center gap-2 cursor-pointer group">
                <input type="checkbox" checked={!!localRule[key as keyof AlertRule]}
                  onChange={(e) => setLocalRule({ ...localRule, [key]: e.target.checked })}
                  className="w-3.5 h-3.5 accent-accent-blue" />
                <span className="text-xs text-text-secondary group-hover:text-text-primary transition-colors">{label}</span>
              </label>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-text-muted">Trigger when</span>
            <select value={localRule.composite_mode}
              onChange={(e) => setLocalRule({ ...localRule, composite_mode: e.target.value as "ANY" | "ALL" })}
              className="bg-surface-high border border-border rounded px-2 py-1 text-xs text-text-secondary outline-none">
              <option value="ANY">ANY condition met</option>
              <option value="ALL">ALL conditions met</option>
            </select>
            <button onClick={() => saveRuleMutation.mutate(localRule)} disabled={saveRuleMutation.isPending}
              className="ml-auto px-4 py-1.5 bg-accent-blue text-white text-xs rounded hover:bg-accent-blue/90 transition-colors disabled:opacity-50">
              {saveRuleMutation.isPending ? "Saving…" : "Save Rules"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const ALERT_CONDITIONS = [
  { key: "rsi_oversold", label: "RSI Oversold (< 30)" },
  { key: "rsi_overbought", label: "RSI Overbought (> 70)" },
  { key: "volume_spike", label: "Volume Spike (> 2σ)" },
  { key: "macd_cross", label: "MACD Crossover" },
  { key: "bb_breakout", label: "BB Breakout" },
  { key: "week_52_hl", label: "Near 52W High/Low" },
];

function IndicatorRow({ label, value, colorClass }: { label: string; value: string | null | undefined; colorClass?: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-xs text-text-muted">{label}</span>
      <span className={clsx("price text-xs font-medium", colorClass ?? "text-text-primary")}>{value ?? "—"}</span>
    </div>
  );
}
