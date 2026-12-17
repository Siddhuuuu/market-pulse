"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { History, Lock, Play, Search } from "lucide-react";
import { backtestApi, createSSE, tickersApi } from "@/lib/api";
import { formatINR, formatIST, formatPct, getThemeChartColors } from "@/lib/format";
import { useAuthStore, usePreferencesStore } from "@/store";
import { BacktestHistoryItem, BacktestResult, TickerSearchItem } from "@/types/market";
import { clsx } from "clsx";

function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function getPresetDates(months: number): { start: string; end: string } {
  const end = new Date();
  const start = new Date(end);
  start.setMonth(start.getMonth() - months);
  return { start: toIsoDate(start), end: toIsoDate(end) };
}

function BacktestContent() {
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const initialSymbol = (searchParams.get("symbol") || "RELIANCE").toUpperCase();

  const { accessToken } = useAuthStore();
  const isSignedIn = Boolean(accessToken);
  const theme = usePreferencesStore((s) => s.theme);
  const palette = usePreferencesStore((s) => s.palette);
  const chartColors = getThemeChartColors(theme, palette);

  const defaults = useMemo(() => getPresetDates(12), []);
  const [symbol, setSymbol] = useState(initialSymbol);
  const [symbolInput, setSymbolInput] = useState(initialSymbol);
  const [showDropdown, setShowDropdown] = useState(false);
  const [searchResults, setSearchResults] = useState<TickerSearchItem[]>([]);

  const [strategy, setStrategy] = useState("rsi_mean_reversion");
  const [startDate, setStartDate] = useState(defaults.start);
  const [endDate, setEndDate] = useState(defaults.end);
  const [activePreset, setActivePreset] = useState<"6M" | "1Y" | "2Y" | null>("1Y");

  const [guestPrompt, setGuestPrompt] = useState(false);
  const [runningJobId, setRunningJobId] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ pct: number; message: string } | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [result, setResult] = useState<BacktestResult | null>(null);

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const sseRef = useRef<EventSource | null>(null);

  useEffect(() => {
    const paramSym = searchParams.get("symbol")?.trim().toUpperCase();
    if (paramSym) {
      setSymbol(paramSym);
      setSymbolInput(paramSym);
    }
  }, [searchParams]);

  const { data: strategies = [] } = useQuery({
    queryKey: ["backtest-strategies"],
    queryFn: backtestApi.strategies,
    staleTime: 300_000,
  });

  const { data: history = [] } = useQuery({
    queryKey: ["backtest-history"],
    queryFn: backtestApi.history,
    enabled: isSignedIn,
  });

  useEffect(() => {
    const q = symbolInput.trim();
    if (!showDropdown || !q) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await tickersApi.search(q, 8);
        setSearchResults(res);
      } catch {
        setSearchResults([]);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [symbolInput, showDropdown]);

  // Cleanup SSE and poll timers on unmount
  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
      if (sseRef.current) sseRef.current.close();
    };
  }, []);

  const stopTrackers = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (sseRef.current) {
      sseRef.current.close();
      sseRef.current = null;
    }
  };

  const trackJob = (jobId: string) => {
    stopTrackers();
    setRunningJobId(jobId);
    setProgress({ pct: 10, message: "Queued backtest job..." });

    if (accessToken) {
      const es = createSSE(`/stream/backtest/${encodeURIComponent(jobId)}`, accessToken);
      sseRef.current = es;
      es.addEventListener("progress", (evt: MessageEvent) => {
        try {
          const data = JSON.parse(evt.data);
          setProgress({
            pct: Number(data.pct ?? 0),
            message: String(data.message || "Running..."),
          });
        } catch {
          // ignore
        }
      });
    }

    const checkOnce = async () => {
      try {
        const job = await backtestApi.getResult(jobId);
        if (job.status === "done" || job.status === "completed") {
          stopTrackers();
          setRunningJobId(null);
          setProgress(null);
          if (job.result?.error) {
            setRunError(job.result.error);
          } else if (job.result) {
            setResult(job.result);
          }
          queryClient.invalidateQueries({ queryKey: ["backtest-history"] });
        } else if (job.status === "failed") {
          stopTrackers();
          setRunningJobId(null);
          setProgress(null);
          setRunError(job.result?.error || "Backtest job failed.");
          queryClient.invalidateQueries({ queryKey: ["backtest-history"] });
        }
      } catch {
        // Keep polling transiently
      }
    };

    checkOnce();
    pollRef.current = setInterval(checkOnce, 900);
  };

  const handleRun = async () => {
    if (!isSignedIn) {
      setGuestPrompt(true);
      return;
    }
    setGuestPrompt(false);
    setRunError(null);

    try {
      const res = await backtestApi.run({
        symbol: symbol.trim().toUpperCase(),
        strategy,
        start_date: startDate,
        end_date: endDate,
      });
      trackJob(res.job_id);
    } catch (err: any) {
      setRunError(err?.response?.data?.detail || "Could not start backtest.");
    }
  };

  const loadHistoryJob = async (item: BacktestHistoryItem) => {
    setRunError(null);
    if (item.status === "queued" || item.status === "running") {
      trackJob(item.id);
      return;
    }
    try {
      const job = await backtestApi.getResult(item.id);
      if (job.result?.error) {
        setRunError(job.result.error);
      } else if (job.result) {
        setResult(job.result);
      }
    } catch {
      setRunError("Failed to load backtest result.");
    }
  };

  const chartData = useMemo(() => {
    if (!result?.equity_curve?.length) return [];
    const bench = result.benchmark_curve || result.spy_curve || [];
    const benchMap = new Map<string, number>();
    for (const pt of bench) {
      benchMap.set(pt.date, pt.value);
    }
    return result.equity_curve.map((pt) => ({
      date: pt.date,
      strategy: pt.value,
      benchmark: benchMap.get(pt.date) ?? null,
    }));
  }, [result]);

  const selectedStrategyObj = strategies.find((s) => s.id === strategy);
  const benchmarkRet = result ? (result.benchmark_return_pct ?? result.spy_return_pct ?? 0) : 0;
  const benchmarkLabel = result?.benchmark_symbol || "NIFTY50";
  const nextLoginHref = `/auth/login?next=${encodeURIComponent(`/backtest?symbol=${symbol}`)}`;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-wider text-muted">
            Quantitative Lab
          </div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-ink">
            Strategy Backtester
          </h1>
          <p className="text-xs text-muted mt-0.5">
            O(n) vectorized backtests against daily NSE OHLCV history benchmarked vs{" "}
            <span className="font-mono text-ink">NIFTY 50</span>.
          </p>
        </div>
      </div>

      {/* Config Bar */}
      <div className="panel p-3.5 sm:p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          {/* Symbol picker */}
          <div className="lg:col-span-3 relative">
            <label className="text-[11px] font-medium text-muted block mb-1">Ticker</label>
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-border bg-bg focus-within:border-accent">
              <Search className="w-3.5 h-3.5 text-muted shrink-0" />
              <input
                type="text"
                value={symbolInput}
                onFocus={() => setShowDropdown(true)}
                onChange={(e) => {
                  const val = e.target.value.toUpperCase();
                  setSymbolInput(val);
                  setSymbol(val);
                  setShowDropdown(true);
                }}
                placeholder="RELIANCE"
                className="w-full bg-transparent font-mono text-xs text-ink outline-none"
              />
            </div>

            {showDropdown && searchResults.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1 z-30 panel shadow-lg max-h-56 overflow-y-auto divide-y divide-border">
                {searchResults.map((item) => (
                  <button
                    key={item.symbol}
                    type="button"
                    onClick={() => {
                      setSymbol(item.symbol);
                      setSymbolInput(item.symbol);
                      setShowDropdown(false);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-surface-2 flex items-center justify-between gap-2"
                  >
                    <span className="font-mono text-xs font-semibold text-ink">{item.symbol}</span>
                    <span className="text-[11px] text-muted truncate">{item.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Strategy */}
          <div className="lg:col-span-3">
            <label className="text-[11px] font-medium text-muted block mb-1">Strategy</label>
            <select
              value={strategy}
              onChange={(e) => setStrategy(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded border border-border bg-bg text-xs text-ink outline-none focus:border-accent"
            >
              {strategies.length > 0 ? (
                strategies.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))
              ) : (
                <option value="rsi_mean_reversion">RSI Mean Reversion</option>
              )}
            </select>
          </div>

          {/* Date Range + Quick Presets */}
          <div className="lg:col-span-4 grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] font-medium text-muted block mb-1">Start Date</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setActivePreset(null);
                }}
                className="w-full px-2 py-1.5 rounded border border-border bg-bg font-mono text-xs text-ink outline-none focus:border-accent"
              />
            </div>
            <div>
              <label className="text-[11px] font-medium text-muted block mb-1">End Date</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setActivePreset(null);
                }}
                className="w-full px-2 py-1.5 rounded border border-border bg-bg font-mono text-xs text-ink outline-none focus:border-accent"
              />
            </div>
          </div>

          {/* Run button */}
          <div className="lg:col-span-2 flex items-center gap-2">
            <button
              type="button"
              disabled={Boolean(runningJobId)}
              onClick={handleRun}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded text-xs font-medium text-white disabled:opacity-60"
              style={{ backgroundColor: "var(--accent)" }}
            >
              <Play className="w-3.5 h-3.5" />
              {runningJobId ? "Running..." : "Run Backtest"}
            </button>
          </div>
        </div>

        {/* Presets & Strategy description */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-border">
          <div className="text-[11px] text-muted">
            {selectedStrategyObj ? (
              <>
                <span className="font-medium text-ink">{selectedStrategyObj.name}:</span>{" "}
                {selectedStrategyObj.description}
              </>
            ) : (
              "Select a quantitative rule set and timeframe."
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[11px] text-muted">Range:</span>
            {([
              { label: "6M", months: 6 },
              { label: "1Y", months: 12 },
              { label: "2Y", months: 24 },
            ] as const).map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  const range = getPresetDates(p.months);
                  setStartDate(range.start);
                  setEndDate(range.end);
                  setActivePreset(p.label);
                }}
                className={clsx(
                  "px-2 py-0.5 rounded border text-[11px] font-mono transition-colors",
                  activePreset === p.label
                    ? "border-accent bg-accent-soft text-accent font-semibold"
                    : "border-border text-muted hover:text-ink"
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Guest prompt when clicking Run */}
      {guestPrompt && !isSignedIn && (
        <div className="panel p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-surface-2/60">
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-ink">
              Sign in free to run Nifty 50 backtests
            </div>
            <div className="text-[11px] text-muted">
              Free accounts store unlimited strategy runs and equity curve comparisons.
            </div>
          </div>
          <Link
            href={nextLoginHref}
            className="inline-flex items-center gap-1.5 self-start sm:self-auto px-3.5 py-1.5 rounded text-xs font-medium text-white shrink-0"
            style={{ backgroundColor: "var(--accent)" }}
          >
            <Lock className="w-3.5 h-3.5" /> Sign in free →
          </Link>
        </div>
      )}

      {/* Progress Bar */}
      {progress && (
        <div className="panel p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-ink font-medium">{progress.message}</span>
            <span className="num text-muted">{progress.pct}%</span>
          </div>
          <div className="h-1.5 rounded-full bg-surface-2 overflow-hidden">
            <div
              className="h-full transition-all duration-300"
              style={{
                width: `${Math.max(8, Math.min(100, progress.pct))}%`,
                backgroundColor: "var(--accent)",
              }}
            />
          </div>
        </div>
      )}

      {runError && (
        <div
          className="px-3.5 py-2.5 rounded border text-xs font-medium"
          style={{ borderColor: "var(--loss)", color: "var(--loss)", backgroundColor: "var(--loss-soft)" }}
        >
          {runError}
        </div>
      )}

      {/* Public Strategies Reference when no result loaded yet */}
      {!result && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {strategies.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStrategy(s.id)}
              className={clsx(
                "panel p-3.5 text-left transition-colors hover:border-border-strong",
                strategy === s.id && "border-accent bg-accent-soft/40"
              )}
            >
              <div className="text-xs font-semibold text-ink">{s.name}</div>
              <div className="text-[11px] text-muted mt-1">{s.description}</div>
              <div className="mt-2 font-mono text-[10px] text-accent">
                {strategy === s.id ? "Selected" : "Click to select →"}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Results Dashboard */}
      {result && (
        <div className="space-y-4">
          {/* 6-Metric KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <KpiCard
              label="Total Return"
              value={formatPct(result.total_return_pct)}
              tone={result.total_return_pct >= 0 ? "gain" : "loss"}
            />
            <KpiCard
              label={`${benchmarkLabel} Return`}
              value={formatPct(benchmarkRet)}
              tone={benchmarkRet >= 0 ? "gain" : "loss"}
            />
            <KpiCard
              label={`Alpha vs ${benchmarkLabel}`}
              value={formatPct(result.alpha)}
              tone={result.alpha >= 0 ? "gain" : "loss"}
            />
            <KpiCard
              label="Sharpe Ratio"
              value={result.sharpe_ratio.toFixed(2)}
              tone={result.sharpe_ratio >= 1 ? "gain" : "neutral"}
            />
            <KpiCard
              label="Max Drawdown"
              value={formatPct(result.max_drawdown_pct)}
              tone="loss"
            />
            <KpiCard
              label="Win Rate"
              value={`${result.win_rate.toFixed(1)}%`}
              subtitle={`${result.total_trades} trades`}
              tone={result.win_rate >= 50 ? "gain" : "neutral"}
            />
          </div>

          {/* Equity Curve */}
          <div className="panel p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  Equity Curve —{" "}
                  <span className="font-mono">{result.symbol}</span> ({result.start_date} to {result.end_date})
                </h2>
                <p className="text-[11px] text-muted">Initial capital ₹10,000 compared against {benchmarkLabel}</p>
              </div>
              <div className="flex items-center gap-4 text-[11px] font-mono">
                <span className="inline-flex items-center gap-1.5 text-ink">
                  <span className="w-2.5 h-0.5 inline-block" style={{ backgroundColor: chartColors.accent }} />
                  Strategy ({formatPct(result.total_return_pct)})
                </span>
                <span className="inline-flex items-center gap-1.5 text-muted">
                  <span className="w-2.5 h-0.5 inline-block bg-amber-500" />
                  {benchmarkLabel} ({formatPct(benchmarkRet)})
                </span>
              </div>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                  <CartesianGrid stroke={chartColors.grid} strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: chartColors.text, fontSize: 11 }}
                    tickLine={false}
                    axisLine={{ stroke: chartColors.border }}
                    minTickGap={32}
                  />
                  <YAxis
                    tick={{ fill: chartColors.text, fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => `₹${Math.round(Number(v)).toLocaleString("en-IN")}`}
                    width={64}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: chartColors.bg,
                      borderColor: chartColors.border,
                      borderRadius: "6px",
                      fontSize: "12px",
                    }}
                    formatter={(val: any, name: string) => [
                      formatINR(Number(val)),
                      name === "strategy" ? `${result.symbol} Strategy` : benchmarkLabel,
                    ]}
                  />
                  <Line
                    type="monotone"
                    dataKey="strategy"
                    stroke={chartColors.accent}
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="benchmark"
                    stroke="#d97706"
                    strokeWidth={1.6}
                    strokeDasharray="4 4"
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Trade Log */}
          <div className="panel overflow-hidden">
            <div className="px-4 py-2.5 border-b border-border flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted">
                Trade Log ({result.trades.length})
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
                {result.best_trade && (
                  <span style={{ color: "var(--gain)" }}>
                    Best {formatPct(result.best_trade.pnl_pct)}
                  </span>
                )}
                {result.worst_trade && (
                  <span style={{ color: "var(--loss)" }}>
                    Worst {formatPct(result.worst_trade.pnl_pct)}
                  </span>
                )}
              </div>
            </div>

            {result.trades.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted">
                No completed round-trip trades triggered during this window.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-border bg-surface-2/60 text-[11px] font-mono uppercase tracking-wider text-muted">
                      <th className="px-3 py-2 font-medium">Entry Date</th>
                      <th className="px-3 py-2 font-medium">Exit Date</th>
                      <th className="px-3 py-2 font-medium text-right">Entry Price</th>
                      <th className="px-3 py-2 font-medium text-right">Exit Price</th>
                      <th className="px-3 py-2 font-medium text-right">Return %</th>
                      <th className="px-3 py-2 font-medium text-right">Hold Days</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {result.trades.map((tr, idx) => {
                      const holdDays =
                        tr.exit_date && tr.entry_date
                          ? Math.max(
                              1,
                              Math.round(
                                (new Date(tr.exit_date).getTime() -
                                  new Date(tr.entry_date).getTime()) /
                                  86_400_000
                              )
                            )
                          : null;
                      return (
                        <tr key={`${tr.entry_date}-${idx}`} className="hover:bg-surface-2/40">
                          <td className="px-3 py-2 num text-ink whitespace-nowrap">{tr.entry_date}</td>
                          <td className="px-3 py-2 num text-muted whitespace-nowrap">
                            {tr.exit_date || "Open"}
                          </td>
                          <td className="px-3 py-2 num text-right text-ink whitespace-nowrap">
                            {formatINR(tr.entry_price)}
                          </td>
                          <td className="px-3 py-2 num text-right text-ink whitespace-nowrap">
                            {formatINR(tr.exit_price)}
                          </td>
                          <td
                            className="px-3 py-2 num text-right font-medium whitespace-nowrap"
                            style={{ color: tr.pnl_pct >= 0 ? "var(--gain)" : "var(--loss)" }}
                          >
                            {formatPct(tr.pnl_pct)}
                          </td>
                          <td className="px-3 py-2 num text-right text-muted whitespace-nowrap">
                            {holdDays != null ? `${holdDays}d` : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* History */}
      {isSignedIn && history.length > 0 && (
        <div className="panel overflow-hidden">
          <div className="px-4 py-2.5 border-b border-border flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
            <History className="w-3.5 h-3.5" /> Recent Backtest History
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border bg-surface-2/60 text-[11px] font-mono uppercase tracking-wider text-muted">
                  <th className="px-3 py-2 font-medium">Ticker</th>
                  <th className="px-3 py-2 font-medium">Strategy</th>
                  <th className="px-3 py-2 font-medium">Window</th>
                  <th className="px-3 py-2 font-medium text-right">Return</th>
                  <th className="px-3 py-2 font-medium text-right">NIFTY 50</th>
                  <th className="px-3 py-2 font-medium text-right">Status</th>
                  <th className="px-3 py-2 font-medium text-right">Run At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {history.map((item) => (
                  <tr
                    key={item.id}
                    onClick={() => loadHistoryJob(item)}
                    className="hover:bg-surface-2/50 cursor-pointer transition-colors"
                  >
                    <td className="px-3 py-2 font-mono font-semibold text-ink">{item.symbol}</td>
                    <td className="px-3 py-2 text-ink">{item.strategy}</td>
                    <td className="px-3 py-2 num text-muted whitespace-nowrap">
                      {item.start_date} → {item.end_date}
                    </td>
                    <td
                      className="px-3 py-2 num text-right whitespace-nowrap"
                      style={{
                        color:
                          item.total_return_pct == null
                            ? "var(--muted)"
                            : item.total_return_pct >= 0
                            ? "var(--gain)"
                            : "var(--loss)",
                      }}
                    >
                      {formatPct(item.total_return_pct)}
                    </td>
                    <td className="px-3 py-2 num text-right text-muted whitespace-nowrap">
                      {formatPct(item.benchmark_return_pct)}
                    </td>
                    <td className="px-3 py-2 font-mono text-right text-muted">{item.status}</td>
                    <td className="px-3 py-2 num text-right text-muted whitespace-nowrap">
                      {formatIST(item.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function KpiCard({
  label,
  value,
  subtitle,
  tone,
}: {
  label: string;
  value: string;
  subtitle?: string;
  tone: "gain" | "loss" | "neutral";
}) {
  const color =
    tone === "gain" ? "var(--gain)" : tone === "loss" ? "var(--loss)" : "var(--ink)";
  return (
    <div className="panel p-3 space-y-0.5">
      <div className="text-[11px] text-muted truncate">{label}</div>
      <div className="num text-base font-semibold" style={{ color }}>
        {value}
      </div>
      {subtitle && <div className="num text-[10px] text-muted">{subtitle}</div>}
    </div>
  );
}

export default function BacktestPage() {
  return (
    <Suspense fallback={<div className="panel p-6 text-xs text-muted">Loading Backtester...</div>}>
      <BacktestContent />
    </Suspense>
  );
}
