"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Plus, Search, X } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { marketsApi, tickersApi } from "@/lib/api";
import { ChartRange, TickerSearchItem } from "@/types/market";
import {
  formatCr,
  formatINR,
  formatPct,
  formatPriceByAsset,
  getThemeChartColors,
} from "@/lib/format";
import { usePreferencesStore } from "@/store";
import { clsx } from "clsx";

const RANGES: ChartRange[] = ["1M", "3M", "6M", "YTD", "1Y", "2Y", "ALL"];
const SERIES_COLORS = ["#2563eb", "#d97706", "#16a34a", "#9333ea"];

const PRESETS = [
  { label: "RELIANCE vs TCS vs HDFCBANK", symbols: "RELIANCE,TCS,HDFCBANK" },
  { label: "NIFTYBEES vs JUNIORBEES vs MID150BEES", symbols: "NIFTYBEES,JUNIORBEES,MID150BEES" },
  { label: "NIFTY50 vs BANKNIFTY vs NIFTYIT", symbols: "NIFTY50,BANKNIFTY,NIFTYIT" },
  { label: "NIFTYBEES vs GOLDBEES vs SILVERBEES", symbols: "NIFTYBEES,GOLDBEES,SILVERBEES" },
  { label: "INFY vs TCS vs HCLTECH vs WIPRO", symbols: "INFY,TCS,HCLTECH,WIPRO" },
];

function CompareContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const theme = usePreferencesStore((s) => s.theme);
  const palette = usePreferencesStore((s) => s.palette);
  const colors = getThemeChartColors(theme, palette);

  const rawSymbols = searchParams.get("symbols") || "RELIANCE,TCS,NIFTY50";
  const range = (searchParams.get("range") as ChartRange) || "1Y";

  const symbols = useMemo(() => {
    const list = Array.from(
      new Set(
        rawSymbols
          .split(",")
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean)
      )
    ).slice(0, 4);
    return list.length >= 2 ? list : ["RELIANCE", "TCS", "NIFTY50"];
  }, [rawSymbols]);

  const [mode, setMode] = useState<"pct" | "growth">("pct");
  const [searchOpen, setSearchOpen] = useState(false);
  const [addQuery, setAddQuery] = useState("");
  const [searchResults, setSearchResults] = useState<TickerSearchItem[]>([]);

  useEffect(() => {
    if (!searchOpen || !addQuery.trim()) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await tickersApi.search(addQuery.trim(), 8);
        setSearchResults(res.filter((r) => !symbols.includes(r.symbol)));
      } catch {
        setSearchResults([]);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [addQuery, searchOpen, symbols]);

  const updateParams = (newSyms: string[], newRange: ChartRange = range) => {
    const params = new URLSearchParams();
    params.set("symbols", newSyms.join(","));
    params.set("range", newRange);
    router.replace(`/compare?${params.toString()}`, { scroll: false });
  };

  const { data, isLoading, isError } = useQuery({
    queryKey: ["markets", "compare", symbols.join(","), range],
    queryFn: () => marketsApi.compare(symbols, range),
  });

  const chartData = useMemo(() => {
    if (!data?.rebased_series) return [];
    return data.rebased_series.map((pt) => {
      const row: Record<string, string | number> = { date: pt.date };
      for (const sym of data.symbols) {
        row[sym] =
          mode === "pct"
            ? Number(((pt.values[sym] ?? 100) - 100).toFixed(2))
            : Number((pt.growth_10k[sym] ?? 10000).toFixed(0));
      }
      return row;
    });
  }, [data, mode]);

  const bestReturn = useMemo(() => {
    if (!data?.metrics?.length) return null;
    const vals = data.metrics.map((m) => m.period_return_pct).filter((v): v is number => v != null);
    return vals.length ? Math.max(...vals) : null;
  }, [data]);

  const bestSharpe = useMemo(() => {
    if (!data?.metrics?.length) return null;
    const vals = data.metrics.map((m) => m.sharpe_ratio).filter((v): v is number => v != null);
    return vals.length ? Math.max(...vals) : null;
  }, [data]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-ink">Compare Tickers</h1>
        <p className="text-xs text-muted">
          Side-by-side normalized return, ₹10,000 growth, volatility, drawdown, and Sharpe (6.5% Rf)
        </p>
      </div>

      {/* 1. Ticker Picker + Presets */}
      <section className="panel p-3 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {symbols.map((sym, idx) => (
            <span
              key={sym}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-border bg-bg text-xs font-mono font-semibold text-ink"
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
              />
              <Link href={`/ticker/${encodeURIComponent(sym)}`} className="hover:underline">
                {sym}
              </Link>
              {symbols.length > 2 && (
                <button
                  type="button"
                  onClick={() => updateParams(symbols.filter((s) => s !== sym))}
                  className="text-muted hover:text-ink"
                  aria-label={`Remove ${sym}`}
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </span>
          ))}

          {symbols.length < 4 && (
            <div className="relative">
              {!searchOpen ? (
                <button
                  type="button"
                  onClick={() => setSearchOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-dashed border-border-strong text-xs text-muted hover:text-ink"
                >
                  <Plus className="w-3.5 h-3.5" /> Add ticker ({4 - symbols.length} left)
                </button>
              ) : (
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded border border-accent bg-bg w-52">
                  <Search className="w-3.5 h-3.5 text-muted shrink-0" />
                  <input
                    autoFocus
                    value={addQuery}
                    onChange={(e) => setAddQuery(e.target.value)}
                    placeholder="Add symbol…"
                    className="w-full bg-transparent text-xs text-ink outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setSearchOpen(false);
                      setAddQuery("");
                    }}
                    className="text-muted hover:text-ink"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

              {searchOpen && searchResults.length > 0 && (
                <div className="absolute left-0 mt-1 w-64 bg-surface border border-border-strong rounded-md py-1 z-30 max-h-56 overflow-y-auto">
                  {searchResults.map((r) => (
                    <button
                      key={r.symbol}
                      type="button"
                      onClick={() => {
                        updateParams([...symbols, r.symbol]);
                        setSearchOpen(false);
                        setAddQuery("");
                      }}
                      className="w-full px-3 py-1.5 text-left hover:bg-surface-2 flex items-center justify-between text-xs"
                    >
                      <span className="font-mono font-semibold text-ink">{r.symbol}</span>
                      <span className="text-muted truncate max-w-[140px]">{r.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
          {PRESETS.map((p) => (
            <button
              key={p.symbols}
              type="button"
              onClick={() => updateParams(p.symbols.split(","))}
              className={clsx(
                "shrink-0 px-2.5 py-1 rounded border text-[11px] font-mono transition-colors",
                symbols.join(",") === p.symbols
                  ? "border-accent bg-surface-2 text-ink font-semibold"
                  : "border-border bg-bg text-muted hover:text-ink"
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
      </section>

      {/* 2. Chart Panel */}
      <section className="panel p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center rounded border border-border bg-bg p-0.5">
            {RANGES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => updateParams(symbols, r)}
                className={clsx(
                  "px-2.5 py-1 text-xs font-mono rounded-sm",
                  range === r
                    ? "bg-surface text-ink font-semibold border border-border"
                    : "text-muted hover:text-ink"
                )}
              >
                {r}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center rounded border border-border bg-bg p-0.5">
            <button
              type="button"
              onClick={() => setMode("pct")}
              className={clsx(
                "px-2.5 py-1 text-xs rounded-sm",
                mode === "pct"
                  ? "bg-surface text-ink font-semibold border border-border"
                  : "text-muted hover:text-ink"
              )}
            >
              Rebased Return (%)
            </button>
            <button
              type="button"
              onClick={() => setMode("growth")}
              className={clsx(
                "px-2.5 py-1 text-xs rounded-sm",
                mode === "growth"
                  ? "bg-surface text-ink font-semibold border border-border"
                  : "text-muted hover:text-ink"
              )}
            >
              Growth of ₹10,000
            </button>
          </div>
        </div>

        {/* End-of-Period Summary Pills */}
        {data?.metrics && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            {data.metrics.map((m, idx) => {
              const lastPt = chartData.length ? chartData[chartData.length - 1] : null;
              const endVal = lastPt ? Number(lastPt[m.symbol]) : null;
              const isPos = (m.period_return_pct ?? 0) >= 0;
              return (
                <div key={m.symbol} className="p-2.5 rounded border border-border bg-bg flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                      />
                      <span className="font-mono text-xs font-semibold text-ink truncate">
                        {m.symbol}
                      </span>
                    </div>
                    <div className="text-[10px] text-muted truncate">{m.name}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className="num text-xs font-semibold"
                      style={{ color: isPos ? "var(--gain)" : "var(--loss)" }}
                    >
                      {formatPct(m.period_return_pct)}
                    </div>
                    {mode === "growth" && endVal != null && (
                      <div className="num text-[10px] text-muted">
                        {formatINR(endVal, 0)}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {isLoading ? (
          <div className="h-[340px] rounded bg-surface-2 animate-pulse" />
        ) : isError || !data || chartData.length === 0 ? (
          <div className="h-[340px] flex items-center justify-center text-xs text-muted border border-border rounded">
            Unable to compare selected symbols. Ensure all tickers have overlapping daily history.
          </div>
        ) : (
          <div className="h-[340px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                <CartesianGrid stroke={colors.grid} strokeDasharray="2 2" />
                <XAxis
                  dataKey="date"
                  tick={{ fill: colors.text, fontSize: 11 }}
                  tickLine={false}
                  axisLine={{ stroke: colors.border }}
                  minTickGap={32}
                />
                <YAxis
                  tick={{ fill: colors.text, fontSize: 11 }}
                  tickLine={false}
                  axisLine={{ stroke: colors.border }}
                  width={60}
                  tickFormatter={(v) =>
                    mode === "pct" ? `${v > 0 ? "+" : ""}${v}%` : `₹${(v / 1000).toFixed(1)}k`
                  }
                />
                <ReferenceLine
                  y={mode === "pct" ? 0 : 10000}
                  stroke={colors.border}
                  strokeDasharray="3 3"
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: colors.bg,
                    borderColor: colors.border,
                    borderRadius: 6,
                    fontSize: 12,
                  }}
                  formatter={(value: number, name: string) => [
                    mode === "pct" ? formatPct(value) : formatINR(value, 0),
                    name,
                  ]}
                />
                {data.symbols.map((sym, idx) => (
                  <Line
                    key={sym}
                    type="monotone"
                    dataKey={sym}
                    stroke={SERIES_COLORS[idx % SERIES_COLORS.length]}
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* 3. Side-by-Side Metrics Matrix */}
      {data?.metrics && (
        <section className="panel overflow-hidden">
          <div className="p-3 border-b border-border">
            <h2 className="text-sm font-semibold text-ink">Side-by-Side Metrics</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-border bg-surface-2 text-muted text-[11px]">
                  <th className="sticky left-0 z-10 bg-surface-2 text-left px-3 py-2 font-semibold min-w-[155px]">
                    Metric
                  </th>
                  {data.metrics.map((m, idx) => (
                    <th key={m.symbol} className="px-3 py-2 text-right font-mono font-semibold text-ink">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                        />
                        {m.symbol}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {[
                  {
                    label: "Current Price",
                    render: (m: (typeof data.metrics)[number]) =>
                      formatPriceByAsset(m.price, m.symbol, m.asset_type || undefined),
                  },
                  {
                    label: `${range} Period Return`,
                    render: (m: (typeof data.metrics)[number]) => formatPct(m.period_return_pct),
                    colorize: (m: (typeof data.metrics)[number]) => m.period_return_pct,
                    highlightBest: (m: (typeof data.metrics)[number]) =>
                      bestReturn !== null && m.period_return_pct === bestReturn,
                  },
                  {
                    label: "1D / 1M / YTD",
                    render: (m: (typeof data.metrics)[number]) =>
                      `${formatPct(m.change_1d_pct)} / ${formatPct(m.change_1m_pct)} / ${formatPct(m.change_ytd_pct)}`,
                  },
                  {
                    label: "1Y / 5Y Return",
                    render: (m: (typeof data.metrics)[number]) =>
                      `${formatPct(m.change_1y_pct)} / ${formatPct(m.change_5y_pct)}`,
                  },
                  {
                    label: "Annualized Volatility",
                    render: (m: (typeof data.metrics)[number]) =>
                      m.annualized_vol_pct != null ? `${m.annualized_vol_pct.toFixed(2)}%` : "—",
                  },
                  {
                    label: "Max Drawdown",
                    render: (m: (typeof data.metrics)[number]) =>
                      m.max_drawdown_pct != null ? `${m.max_drawdown_pct.toFixed(2)}%` : "—",
                    colorize: (m: (typeof data.metrics)[number]) => m.max_drawdown_pct,
                  },
                  {
                    label: "Sharpe Ratio (6.5% Rf)",
                    render: (m: (typeof data.metrics)[number]) =>
                      m.sharpe_ratio != null ? m.sharpe_ratio.toFixed(2) : "—",
                    highlightBest: (m: (typeof data.metrics)[number]) =>
                      bestSharpe !== null && m.sharpe_ratio === bestSharpe,
                  },
                  {
                    label: "RSI (14)",
                    render: (m: (typeof data.metrics)[number]) =>
                      m.rsi_14 != null ? m.rsi_14.toFixed(1) : "—",
                  },
                  {
                    label: "52W Range Position",
                    render: (m: (typeof data.metrics)[number]) =>
                      m.range_52w_pos != null ? `${m.range_52w_pos.toFixed(1)}%` : "—",
                  },
                  {
                    label: "Market Cap",
                    render: (m: (typeof data.metrics)[number]) => formatCr(m.market_cap_cr),
                  },
                  {
                    label: "P/E · P/B",
                    render: (m: (typeof data.metrics)[number]) =>
                      `${m.pe_ratio != null ? `${m.pe_ratio.toFixed(1)}x` : "—"} · ${
                        m.pb_ratio != null ? `${m.pb_ratio.toFixed(1)}x` : "—"
                      }`,
                  },
                  {
                    label: "Div Yield / Expense",
                    render: (m: (typeof data.metrics)[number]) =>
                      m.expense_ratio != null
                        ? `${m.expense_ratio.toFixed(2)}% ER`
                        : m.div_yield != null
                        ? `${m.div_yield.toFixed(2)}% Div`
                        : "—",
                  },
                ].map((row) => (
                  <tr key={row.label} className="hover:bg-surface-2/30">
                    <td className="sticky left-0 z-10 bg-surface px-3 py-2 font-medium text-muted border-r border-border/50">
                      {row.label}
                    </td>
                    {data.metrics.map((m) => {
                      const cVal = row.colorize ? row.colorize(m) : undefined;
                      const best = row.highlightBest ? row.highlightBest(m) : false;
                      return (
                        <td
                          key={m.symbol}
                          className={clsx(
                            "num px-3 py-2 text-right",
                            best ? "font-bold bg-surface-2/80" : "font-medium"
                          )}
                          style={{
                            color:
                              cVal !== undefined && cVal !== null
                                ? cVal >= 0
                                  ? "var(--gain)"
                                  : "var(--loss)"
                                : "var(--ink)",
                          }}
                        >
                          {row.render(m)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

export default function ComparePage() {
  return (
    <Suspense fallback={<div className="h-[500px] panel animate-pulse bg-surface-2" />}>
      <CompareContent />
    </Suspense>
  );
}
