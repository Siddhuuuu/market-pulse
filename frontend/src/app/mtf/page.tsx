"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Flame } from "lucide-react";
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { marketsApi } from "@/lib/api";
import { MTFStockRankItem } from "@/types/market";
import { formatCr, formatINR, formatPct, getThemeChartColors } from "@/lib/format";
import { usePreferencesStore } from "@/store";
import { TickerBadge } from "@/components/charts/TickerBadge";
import { clsx } from "clsx";

type MTFTableTab =
  | "unusual_activity"
  | "most_crowded"
  | "most_funded"
  | "most_leveraged"
  | "biggest_movers_1d";

const RANK_TABS: { id: MTFTableTab; label: string }[] = [
  { id: "unusual_activity", label: "Unusual Activity (σ)" },
  { id: "most_crowded", label: "Crowding / Squeeze Risk" },
  { id: "most_funded", label: "Most Funded" },
  { id: "most_leveraged", label: "Most Leveraged" },
  { id: "biggest_movers_1d", label: "Biggest 1D Movers" },
];

export default function MTFPage() {
  const theme = usePreferencesStore((s) => s.theme);
  const palette = usePreferencesStore((s) => s.palette);
  const colors = getThemeChartColors(theme, palette);

  const [fundedRatioPct, setFundedRatioPct] = useState(70);
  const [brokerRatePct, setBrokerRatePct] = useState(16);
  const [activeTab, setActiveTab] = useState<MTFTableTab>("unusual_activity");

  const { data, isLoading } = useQuery({
    queryKey: ["markets", "mtf"],
    queryFn: marketsApi.mtf,
    refetchInterval: 300000,
  });

  if (isLoading || !data) {
    return (
      <div className="space-y-4">
        <div className="h-32 panel animate-pulse bg-surface-2" />
        <div className="h-72 panel animate-pulse bg-surface-2" />
        <div className="h-80 panel animate-pulse bg-surface-2" />
      </div>
    );
  }

  if (!data.latest) {
    return (
      <div className="panel p-8 text-center space-y-2">
        <h1 className="text-base font-semibold text-ink">NSE MTF Disclosure Data Unavailable</h1>
        <p className="text-xs text-muted">
          Run `python -m app.jobs.sync_market --mode mtf --days 35` to load official NSE MTF filings.
        </p>
      </div>
    );
  }

  const { latest, history, sector_breakdown } = data;
  const totalBookCr = latest.total_book_cr ?? 0;
  const fundedPrincipalCr = totalBookCr * (fundedRatioPct / 100);
  const annualInterestCr = fundedPrincipalCr * (brokerRatePct / 100);
  const dailyCarryCr = annualInterestCr / 365;

  const chartSeries = history.map((h) => ({
    trade_date: h.trade_date.slice(5),
    full_date: h.trade_date,
    total_book_k_cr: h.total_book_cr != null ? Number((h.total_book_cr / 1000).toFixed(2)) : 0,
    total_book_cr: h.total_book_cr ?? 0,
    net_flow_cr: h.net_flow_cr ?? 0,
    fresh_buy_cr: h.fresh_buy_cr ?? 0,
    liquidated_cr: h.liquidated_cr ?? 0,
  }));

  const maxSectorBook = Math.max(1, ...sector_breakdown.map((s) => s.total_book_cr));
  const activeRows: MTFStockRankItem[] = data[activeTab] || [];

  return (
    <div className="space-y-5">
      {/* 1. Editorial Hero Banner */}
      <section className="panel p-4 space-y-4">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-muted">
              <Flame className="w-3.5 h-3.5 text-accent" />
              NSE Official Margin Trade Funding (MTF) Disclosure · {latest.trade_date}
            </div>
            <div className="flex flex-wrap items-baseline gap-3 mt-1">
              <h1 className="num text-2xl sm:text-3xl font-bold text-ink">
                {formatCr(latest.total_book_cr)}
              </h1>
              {latest.book_change_cr != null && (
                <span
                  className="num text-xs font-semibold px-2 py-0.5 rounded"
                  style={{
                    color: latest.book_change_cr >= 0 ? "var(--gain)" : "var(--loss)",
                    backgroundColor:
                      latest.book_change_cr >= 0 ? "var(--gain-soft)" : "var(--loss-soft)",
                  }}
                >
                  {latest.book_change_cr >= 0 ? "▲ +" : "▼ "}
                  {formatCr(latest.book_change_cr)} ({formatPct(latest.book_change_pct)})
                </span>
              )}
              <span className="text-xs text-muted num">
                across {latest.securities_count.toLocaleString("en-IN")} funded securities
              </span>
            </div>
          </div>

          <div className="text-[11px] text-muted num flex gap-4">
            <span>High: <strong className="text-ink">{formatCr(latest.high_record.total_book_cr)}</strong> ({latest.high_record.trade_date})</span>
            <span>Low: <strong className="text-ink">{formatCr(latest.low_record.total_book_cr)}</strong> ({latest.low_record.trade_date})</span>
          </div>
        </div>

        {/* Today's Flow Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-border">
          <div className="p-2.5 rounded border border-border bg-bg">
            <div className="text-[10px] uppercase tracking-wider text-muted">Fresh Margin Buying</div>
            <div className="num text-base font-semibold mt-0.5" style={{ color: "var(--gain)" }}>
              {formatCr(latest.fresh_buy_cr)}
            </div>
          </div>
          <div className="p-2.5 rounded border border-border bg-bg">
            <div className="text-[10px] uppercase tracking-wider text-muted">Positions Liquidated</div>
            <div className="num text-base font-semibold mt-0.5" style={{ color: "var(--loss)" }}>
              {formatCr(latest.liquidated_cr)}
            </div>
          </div>
          <div className="p-2.5 rounded border border-border bg-bg">
            <div className="text-[10px] uppercase tracking-wider text-muted">Net Daily Flow</div>
            <div
              className="num text-base font-semibold mt-0.5"
              style={{
                color: (latest.net_flow_cr ?? 0) >= 0 ? "var(--gain)" : "var(--loss)",
              }}
            >
              {latest.net_flow_cr != null && latest.net_flow_cr > 0 ? "+" : ""}
              {formatCr(latest.net_flow_cr)}
            </div>
          </div>
          <div className="p-2.5 rounded border border-border bg-bg">
            <div className="text-[10px] uppercase tracking-wider text-muted">Avg Daily Net Flow</div>
            <div className="num text-base font-semibold text-ink mt-0.5">
              {latest.avg_30d_net_flow_cr != null && latest.avg_30d_net_flow_cr > 0 ? "+" : ""}
              {formatCr(latest.avg_30d_net_flow_cr)}
            </div>
          </div>
        </div>
      </section>

      {/* 2. MTF Book & Flow Chart + Cost of Carry Estimator */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 panel p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <div>
              <h2 className="text-sm font-semibold text-ink">
                NSE MTF Book &amp; Daily Net Flow
              </h2>
              <p className="text-[11px] text-muted">
                Bars = Net Daily Flow (₹ Cr) · Line = Total Outstanding Book (₹ K Cr)
              </p>
            </div>
          </div>
          <div className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartSeries} margin={{ top: 8, right: 8, left: 4, bottom: 4 }}>
                <CartesianGrid stroke={colors.grid} strokeDasharray="2 2" />
                <XAxis
                  dataKey="trade_date"
                  tick={{ fill: colors.text, fontSize: 11 }}
                  tickLine={false}
                  axisLine={{ stroke: colors.border }}
                />
                <YAxis
                  yAxisId="flow"
                  tick={{ fill: colors.text, fontSize: 11 }}
                  tickLine={false}
                  axisLine={{ stroke: colors.border }}
                  width={56}
                  tickFormatter={(v) => `${v > 0 ? "+" : ""}${v}`}
                />
                <YAxis
                  yAxisId="book"
                  orientation="right"
                  domain={["auto", "auto"]}
                  tick={{ fill: colors.text, fontSize: 11 }}
                  tickLine={false}
                  axisLine={{ stroke: colors.border }}
                  width={56}
                  tickFormatter={(v) => `₹${v}k`}
                />
                <ReferenceLine yAxisId="flow" y={0} stroke={colors.border} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: colors.bg,
                    borderColor: colors.border,
                    borderRadius: 6,
                    fontSize: 12,
                  }}
                  formatter={(value: number, name: string) => {
                    if (name === "Total Book") return [`₹${value} K Cr`, name];
                    return [formatCr(value), name];
                  }}
                  labelFormatter={(_, payload) =>
                    payload?.[0]?.payload?.full_date || ""
                  }
                />
                <Bar yAxisId="flow" dataKey="net_flow_cr" name="Net Flow" radius={[2, 2, 0, 0]}>
                  {chartSeries.map((entry, idx) => (
                    <Cell
                      key={idx}
                      fill={entry.net_flow_cr >= 0 ? colors.gain : colors.loss}
                      fillOpacity={0.85}
                    />
                  ))}
                </Bar>
                <Line
                  yAxisId="book"
                  type="monotone"
                  dataKey="total_book_k_cr"
                  name="Total Book"
                  stroke={colors.accent}
                  strokeWidth={2}
                  dot={{ r: 2 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Interactive Cost of Carry Calculator */}
        <div className="panel p-4 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="border-b border-border pb-2">
              <h2 className="text-sm font-semibold text-ink">Cost of Carry Estimator</h2>
              <p className="text-[11px] text-muted">
                Estimated interest paid by retail &amp; HNI margin borrowers
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-muted">Funded Portion of Book</span>
                <span className="num font-semibold text-ink">{fundedRatioPct}%</span>
              </div>
              <input
                type="range"
                min={50}
                max={80}
                step={1}
                value={fundedRatioPct}
                onChange={(e) => setFundedRatioPct(Number(e.target.value))}
                className="w-full accent-[var(--accent)] cursor-pointer"
              />
              <div className="flex justify-between text-[10px] text-muted num">
                <span>50%</span>
                <span>65%</span>
                <span>80%</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-muted">Avg Broker MTF Rate</span>
                <span className="num font-semibold text-ink">{brokerRatePct.toFixed(1)}% p.a.</span>
              </div>
              <input
                type="range"
                min={8}
                max={24}
                step={0.5}
                value={brokerRatePct}
                onChange={(e) => setBrokerRatePct(Number(e.target.value))}
                className="w-full accent-[var(--accent)] cursor-pointer"
              />
              <div className="flex justify-between text-[10px] text-muted num">
                <span>8%</span>
                <span>16%</span>
                <span>24%</span>
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-border">
            <div className="p-2.5 rounded border border-border bg-bg flex items-baseline justify-between">
              <span className="text-xs text-muted">Annual Interest Bill</span>
              <span className="num text-base font-bold text-ink">{formatCr(annualInterestCr)}/yr</span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2 rounded border border-border bg-bg">
                <div className="text-[10px] text-muted">Daily Carry Cost</div>
                <div className="num font-semibold text-ink">{formatCr(dailyCarryCr)}/day</div>
              </div>
              <div className="p-2 rounded border border-border bg-bg">
                <div className="text-[10px] text-muted">Funded Principal</div>
                <div className="num font-semibold text-ink">{formatCr(fundedPrincipalCr)}</div>
              </div>
            </div>
            <p className="text-[10px] text-muted leading-snug">
              Methodology: Total NSE MTF book × funded margin ratio × annualized broker financing rate ÷ 365.
            </p>
          </div>
        </div>
      </section>

      {/* 3. Sector MTF Breakdown + Tabbed Rankings */}
      <section className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        {/* Sector Breakdown */}
        <div className="panel p-4 space-y-2.5">
          <h2 className="text-sm font-semibold text-ink border-b border-border pb-2">
            MTF Exposure by Sector
          </h2>
          <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
            {sector_breakdown.map((s) => (
              <div key={s.sector} className="space-y-0.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-ink">{s.sector}</span>
                  <span className="num text-[11px] text-muted shrink-0">
                    {formatCr(s.total_book_cr)} ({s.pct_share.toFixed(1)}%)
                  </span>
                </div>
                <div className="h-1.5 w-full bg-surface-2 rounded-sm overflow-hidden">
                  <div
                    className="h-full bg-accent"
                    style={{ width: `${(s.total_book_cr / maxSectorBook) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Tabbed Intelligence Rankings */}
        <div className="lg:col-span-3 panel overflow-hidden">
          <div className="p-2.5 border-b border-border flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {RANK_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={clsx(
                  "px-2.5 py-1.5 rounded text-xs font-medium shrink-0 transition-colors",
                  activeTab === t.id
                    ? "bg-surface-2 text-ink font-semibold border border-border"
                    : "text-muted hover:text-ink"
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-border bg-surface-2 text-muted text-[11px]">
                  <th className="px-3 py-2 text-left font-semibold">#</th>
                  <th className="px-3 py-2 text-left font-semibold">Stock</th>
                  <th className="px-3 py-2 text-right font-semibold">LTP</th>
                  <th className="px-3 py-2 text-right font-semibold">MTF Book</th>
                  <th className="px-3 py-2 text-right font-semibold">1D Δ (₹ Cr)</th>
                  <th className="px-3 py-2 text-right font-semibold">1D Δ %</th>
                  <th className="px-3 py-2 text-right font-semibold">% MCap</th>
                  <th className="px-3 py-2 text-right font-semibold">Days Cover</th>
                  <th className="px-3 py-2 text-right font-semibold">20D σ</th>
                  <th className="px-3 py-2 text-right font-semibold">Crowding</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {activeRows.map((row, idx) => (
                  <tr key={row.symbol} className="hover:bg-surface-2/40">
                    <td className="num px-3 py-2 text-muted">{idx + 1}</td>
                    <td className="px-3 py-2 max-w-[180px]">
                      <TickerBadge symbol={row.symbol} />
                      <div className="text-[10px] text-muted truncate pl-5">{row.sector}</div>
                    </td>
                    <td className="num px-3 py-2 text-right text-ink">{formatINR(row.price)}</td>
                    <td className="num px-3 py-2 text-right font-semibold text-ink whitespace-nowrap">
                      {formatCr(row.mtf_book_cr)}
                    </td>
                    <td
                      className="num px-3 py-2 text-right whitespace-nowrap"
                      style={{
                        color:
                          row.change_1d_cr == null
                            ? "var(--muted)"
                            : row.change_1d_cr >= 0
                            ? "var(--gain)"
                            : "var(--loss)",
                      }}
                    >
                      {row.change_1d_cr != null
                        ? `${row.change_1d_cr >= 0 ? "+" : ""}${row.change_1d_cr.toFixed(2)}`
                        : "—"}
                    </td>
                    <td
                      className="num px-3 py-2 text-right"
                      style={{
                        color:
                          row.change_1d_pct == null
                            ? "var(--muted)"
                            : row.change_1d_pct >= 0
                            ? "var(--gain)"
                            : "var(--loss)",
                      }}
                    >
                      {formatPct(row.change_1d_pct)}
                    </td>
                    <td className="num px-3 py-2 text-right text-ink">
                      {row.pct_of_mcap != null ? `${row.pct_of_mcap.toFixed(2)}%` : "—"}
                    </td>
                    <td className="num px-3 py-2 text-right text-ink">
                      {row.days_to_cover != null ? `${row.days_to_cover.toFixed(1)}d` : "—"}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {row.zscore_20d != null ? (
                        <span
                          className="num text-[11px] font-semibold px-1.5 py-0.5 rounded"
                          style={{
                            color: row.direction === "building" ? "var(--gain)" : "var(--loss)",
                            backgroundColor:
                              row.direction === "building" ? "var(--gain-soft)" : "var(--loss-soft)",
                          }}
                        >
                          {row.zscore_20d > 0 ? "+" : ""}
                          {row.zscore_20d.toFixed(1)}σ
                        </span>
                      ) : (
                        <span className="num text-muted">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right min-w-[100px]">
                      {row.crowding_score != null ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <div className="w-12 h-1.5 bg-surface-2 rounded-sm overflow-hidden">
                            <div
                              className="h-full"
                              style={{
                                width: `${Math.min(100, Math.max(0, row.crowding_score))}%`,
                                backgroundColor:
                                  row.crowding_score >= 75 ? "var(--loss)" : "var(--accent)",
                              }}
                            />
                          </div>
                          <span className="num text-[11px] font-semibold text-ink w-8">
                            {row.crowding_score.toFixed(0)}
                          </span>
                        </div>
                      ) : (
                        <span className="num text-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <div className="md:hidden divide-y divide-border/70">
            {activeRows.map((row, idx) => (
              <Link
                key={row.symbol}
                href={`/ticker/${encodeURIComponent(row.symbol)}`}
                className="block p-3 space-y-1.5 hover:bg-surface-2/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="num text-[11px] text-muted">#{idx + 1}</span>
                    <span className="font-mono font-semibold text-sm text-ink">{row.symbol}</span>
                  </div>
                  <span className="num text-xs font-semibold text-ink">
                    {formatCr(row.mtf_book_cr)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-muted num">
                  <span>
                    1D Δ:{" "}
                    <strong
                      style={{
                        color:
                          (row.change_1d_cr ?? 0) >= 0 ? "var(--gain)" : "var(--loss)",
                      }}
                    >
                      {formatPct(row.change_1d_pct)}
                    </strong>
                  </span>
                  <span>
                    DTC: <strong className="text-ink">{row.days_to_cover != null ? `${row.days_to_cover.toFixed(1)}d` : "—"}</strong>
                  </span>
                  <span>
                    Crowd: <strong className="text-ink">{row.crowding_score != null ? row.crowding_score.toFixed(0) : "—"}</strong>
                  </span>
                  {row.zscore_20d != null && (
                    <span
                      className="font-semibold"
                      style={{
                        color: row.direction === "building" ? "var(--gain)" : "var(--loss)",
                      }}
                    >
                      {row.zscore_20d > 0 ? "+" : ""}
                      {row.zscore_20d.toFixed(1)}σ
                    </span>
                  )}
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
