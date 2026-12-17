"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  Bell,
  ChevronRight,
  Flame,
  GitCompareArrows,
  LineChart as LineChartIcon,
  Star,
} from "lucide-react";
import { tickersApi } from "@/lib/api";
import { ChartRange } from "@/types/market";
import {
  formatCr,
  formatINR,
  formatIST,
  formatPct,
  formatPlainNumber,
  formatPriceByAsset,
  formatRelVol,
} from "@/lib/format";
import { useWatchlistStore } from "@/store";
import { QuoteChart } from "@/components/charts/QuoteChart";
import { clsx } from "clsx";

export default function TickerQuotePage() {
  const params = useParams<{ symbol: string }>();
  const symbol = decodeURIComponent(params.symbol || "").toUpperCase();
  const [range, setRange] = useState<ChartRange>("1Y");

  const isWatched = useWatchlistStore((s) => s.symbols.includes(symbol));
  const toggleSymbol = useWatchlistStore((s) => s.toggleSymbol);

  const { data: snapshot, isLoading: snapLoading, isError } = useQuery({
    queryKey: ["ticker", "snapshot", symbol],
    queryFn: () => tickersApi.snapshot(symbol),
    enabled: Boolean(symbol),
    refetchInterval: 60000,
  });

  const { data: barsData, isLoading: barsLoading } = useQuery({
    queryKey: ["ticker", "bars", symbol, range],
    queryFn: () => tickersApi.bars(symbol, range, true),
    enabled: Boolean(symbol),
  });

  if (snapLoading) {
    return (
      <div className="space-y-4">
        <div className="h-24 panel animate-pulse bg-surface-2" />
        <div className="h-[420px] panel animate-pulse bg-surface-2" />
      </div>
    );
  }

  if (isError || !snapshot) {
    return (
      <div className="panel p-8 text-center space-y-2 max-w-lg mx-auto mt-6">
        <h1 className="text-base font-semibold text-ink">Symbol &ldquo;{symbol}&rdquo; not found</h1>
        <p className="text-xs text-muted">
          Try searching the Indian NSE/BSE catalog with `/` or browse the Screener.
        </p>
        <div className="pt-2 flex justify-center gap-2">
          <Link href="/" className="px-3 py-1.5 rounded border border-border text-xs text-ink">
            Markets Home
          </Link>
          <Link href="/screener" className="px-3 py-1.5 rounded bg-accent text-white text-xs">
            Open Screener
          </Link>
        </div>
      </div>
    );
  }

  const changeAbs =
    snapshot.price != null && snapshot.prev_close != null
      ? snapshot.price - snapshot.prev_close
      : null;
  const isUp = (snapshot.change_1d_pct ?? 0) >= 0;

  const returnCells = [
    { label: "1D", val: snapshot.change_1d_pct },
    { label: "5D", val: snapshot.change_5d_pct },
    { label: "1M", val: snapshot.change_1m_pct },
    { label: "3M", val: snapshot.change_3m_pct },
    { label: "YTD", val: snapshot.change_ytd_pct },
    { label: "1Y", val: snapshot.change_1y_pct },
    { label: "5Y", val: snapshot.change_5y_pct },
  ];

  const rsiZone =
    snapshot.rsi_14 == null
      ? "—"
      : snapshot.rsi_14 < 30
      ? "Oversold"
      : snapshot.rsi_14 > 70
      ? "Overbought"
      : "Neutral";

  const macdTrend =
    snapshot.macd != null && snapshot.macd_signal != null
      ? snapshot.macd > snapshot.macd_signal
        ? "Bullish (Above Signal)"
        : "Bearish (Below Signal)"
      : "—";

  const bbStatus =
    snapshot.price != null && snapshot.bb_upper != null && snapshot.bb_lower != null
      ? snapshot.price > snapshot.bb_upper
        ? "Above Upper Band"
        : snapshot.price < snapshot.bb_lower
        ? "Below Lower Band"
        : "Inside Bands"
      : "—";

  return (
    <div className="space-y-4">
      {/* 1. Quote Header */}
      <section className="panel p-3.5 sm:p-4 space-y-3">
        <div className="flex items-center gap-1 text-[11px] text-muted flex-wrap">
          <Link href="/" className="hover:text-ink">Markets</Link>
          <ChevronRight className="w-3 h-3" />
          {snapshot.sector && (
            <>
              <Link
                href={`/screener?sector=${encodeURIComponent(snapshot.sector)}`}
                className="hover:text-ink"
              >
                {snapshot.sector}
              </Link>
              <ChevronRight className="w-3 h-3" />
            </>
          )}
          <span className="font-mono font-semibold text-ink">{snapshot.symbol}</span>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-mono text-xl sm:text-2xl font-bold tracking-tight text-ink">
                {snapshot.symbol}
              </h1>
              <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-surface-2 border border-border text-muted">
                {snapshot.exchange} · {snapshot.asset_type}
              </span>
              {snapshot.is_nifty50 && (
                <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-surface-2 border border-border text-ink">
                  Nifty 50
                </span>
              )}
              {snapshot.is_fno && (
                <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-surface-2 border border-border text-muted">
                  F&amp;O
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-muted mt-0.5">{snapshot.name}</p>

            <div className="flex flex-wrap items-baseline gap-2.5 mt-2">
              <span className="num text-2xl sm:text-3xl font-bold text-ink">
                {formatPriceByAsset(snapshot.price, snapshot.symbol, snapshot.asset_type)}
              </span>
              <span
                className="num text-xs sm:text-sm font-semibold px-2 py-0.5 rounded"
                style={{
                  color: isUp ? "var(--gain)" : "var(--loss)",
                  backgroundColor: isUp ? "var(--gain-soft)" : "var(--loss-soft)",
                }}
              >
                {changeAbs != null && `${changeAbs >= 0 ? "+" : ""}${changeAbs.toFixed(2)} (`}
                {formatPct(snapshot.change_1d_pct)}
                {changeAbs != null && ")"}
              </span>
              {snapshot.data_as_of && (
                <span className="text-[11px] text-muted num">
                  Data as of {formatIST(snapshot.data_as_of)}
                </span>
              )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => toggleSymbol(snapshot.symbol)}
              className={clsx(
                "inline-flex items-center gap-1.5 px-3 py-1.5 rounded border text-xs font-medium transition-colors",
                isWatched
                  ? "border-accent bg-surface-2 text-ink"
                  : "border-border bg-bg text-ink hover:border-border-strong"
              )}
            >
              <Star
                className="w-3.5 h-3.5"
                fill={isWatched ? "currentColor" : "none"}
                style={isWatched ? { color: "#d97706" } : undefined}
              />
              {isWatched ? "Watchlisted" : "Watchlist"}
            </button>
            <Link
              href={`/compare?symbols=${encodeURIComponent(`${snapshot.symbol},NIFTY50`)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-border bg-bg hover:border-border-strong text-xs font-medium text-ink"
            >
              <GitCompareArrows className="w-3.5 h-3.5 text-muted" />
              Compare
            </Link>
            <Link
              href={`/backtest?symbol=${encodeURIComponent(snapshot.symbol)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-border bg-bg hover:border-border-strong text-xs font-medium text-ink"
            >
              <LineChartIcon className="w-3.5 h-3.5 text-muted" />
              Backtest
            </Link>
            <Link
              href={`/alerts?symbol=${encodeURIComponent(snapshot.symbol)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-border bg-bg hover:border-border-strong text-xs font-medium text-ink"
            >
              <Bell className="w-3.5 h-3.5 text-muted" />
              Set Alert
            </Link>
          </div>
        </div>
      </section>

      {/* 2. Interactive Chart */}
      <QuoteChart
        data={barsData}
        isLoading={barsLoading}
        range={range}
        onRangeChange={setRange}
        symbol={snapshot.symbol}
      />

      {/* 3. Trailing Returns Strip */}
      <section className="grid grid-cols-4 sm:grid-cols-7 gap-2">
        {returnCells.map((c) => {
          const pos = (c.val ?? 0) >= 0;
          return (
            <div key={c.label} className="panel p-2.5 text-center">
              <div className="text-[10px] font-mono uppercase text-muted">{c.label}</div>
              <div
                className="num text-xs sm:text-sm font-semibold mt-0.5"
                style={{
                  color:
                    c.val == null ? "var(--muted)" : pos ? "var(--gain)" : "var(--loss)",
                }}
              >
                {formatPct(c.val)}
              </div>
            </div>
          );
        })}
      </section>

      {/* 4. Detail Sections: Key Metrics + Technical & MTF */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Key Metrics & 52W Range */}
        <div className="panel p-4 space-y-4">
          <h2 className="text-sm font-semibold text-ink border-b border-border pb-2">
            Key Metrics &amp; 52-Week Range
          </h2>

          {snapshot.week_52_low != null && snapshot.week_52_high != null && (
            <div className="space-y-1.5 bg-surface-2/60 p-3 rounded border border-border/60">
              <div className="flex items-center justify-between text-xs">
                <span className="num text-muted">
                  52W Low <strong className="text-ink">{formatINR(snapshot.week_52_low)}</strong>
                </span>
                <span className="num text-[11px] font-semibold text-accent">
                  {snapshot.range_52w_pos != null ? `${snapshot.range_52w_pos.toFixed(1)}% of range` : ""}
                </span>
                <span className="num text-muted">
                  52W High <strong className="text-ink">{formatINR(snapshot.week_52_high)}</strong>
                </span>
              </div>
              <div className="relative h-2 bg-bg border border-border rounded-sm">
                <div
                  className="h-full bg-accent/35"
                  style={{ width: `${Math.min(100, Math.max(0, snapshot.range_52w_pos ?? 0))}%` }}
                />
                {snapshot.range_52w_pos != null && (
                  <div
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-3.5 rounded-sm bg-ink"
                    style={{ left: `${Math.min(100, Math.max(0, snapshot.range_52w_pos))}%` }}
                  />
                )}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2.5 text-xs">
            {[
              { label: "Open", val: formatPriceByAsset(snapshot.open, snapshot.symbol, snapshot.asset_type) },
              { label: "Prev Close", val: formatPriceByAsset(snapshot.prev_close, snapshot.symbol, snapshot.asset_type) },
              { label: "Day Range", val: `${formatPlainNumber(snapshot.low)} – ${formatPlainNumber(snapshot.high)}` },
              { label: "Volume", val: snapshot.volume != null ? snapshot.volume.toLocaleString("en-IN") : "—" },
              { label: "30D Avg Vol", val: snapshot.avg_vol_30d != null ? snapshot.avg_vol_30d.toLocaleString("en-IN") : "—" },
              { label: "Rel Volume", val: formatRelVol(snapshot.rel_volume) },
              { label: "Turnover", val: formatCr(snapshot.turnover_cr) },
              { label: "Market Cap", val: formatCr(snapshot.market_cap_cr) },
              { label: "P/E Ratio", val: snapshot.pe_ratio != null ? `${snapshot.pe_ratio.toFixed(2)}x` : "—" },
              { label: "P/B Ratio", val: snapshot.pb_ratio != null ? `${snapshot.pb_ratio.toFixed(2)}x` : "—" },
              { label: "Div Yield", val: snapshot.div_yield != null ? `${snapshot.div_yield.toFixed(2)}%` : "—" },
              { label: "ISIN", val: snapshot.isin || "—" },
            ].map((m) => (
              <div key={m.label} className="border-b border-border/50 pb-1.5">
                <div className="text-[10px] text-muted">{m.label}</div>
                <div className="num font-medium text-ink truncate">{m.val}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Right: Technical Pulse + MTF Margin Card */}
        <div className="space-y-4">
          <div className="panel p-4 space-y-3">
            <h2 className="text-sm font-semibold text-ink border-b border-border pb-2">
              Technical Pulse
            </h2>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-2.5 rounded border border-border bg-bg">
                <div className="text-[10px] text-muted">RSI (14)</div>
                <div className="flex items-center justify-between mt-0.5">
                  <span className="num text-base font-semibold text-ink">
                    {snapshot.rsi_14 != null ? snapshot.rsi_14.toFixed(1) : "—"}
                  </span>
                  <span
                    className="text-[10px] font-medium px-1.5 py-0.5 rounded"
                    style={{
                      color:
                        rsiZone === "Oversold"
                          ? "var(--gain)"
                          : rsiZone === "Overbought"
                          ? "var(--loss)"
                          : "var(--muted)",
                      backgroundColor: "var(--surface-2)",
                    }}
                  >
                    {rsiZone}
                  </span>
                </div>
              </div>

              <div className="p-2.5 rounded border border-border bg-bg">
                <div className="text-[10px] text-muted">Volume Z-Score</div>
                <div className="num text-base font-semibold text-ink mt-0.5">
                  {snapshot.volume_zscore != null
                    ? `${snapshot.volume_zscore > 0 ? "+" : ""}${snapshot.volume_zscore.toFixed(2)}σ`
                    : "—"}
                </div>
              </div>

              <div className="p-2.5 rounded border border-border bg-bg">
                <div className="text-[10px] text-muted">MACD Trend</div>
                <div className="text-xs font-medium text-ink mt-0.5">{macdTrend}</div>
                <div className="num text-[10px] text-muted mt-0.5">
                  {snapshot.macd != null ? `${snapshot.macd.toFixed(2)} / ${snapshot.macd_signal?.toFixed(2) ?? "—"}` : "—"}
                </div>
              </div>

              <div className="p-2.5 rounded border border-border bg-bg">
                <div className="text-[10px] text-muted">Bollinger Position</div>
                <div className="text-xs font-medium text-ink mt-0.5">{bbStatus}</div>
                <div className="num text-[10px] text-muted mt-0.5">
                  {snapshot.bb_lower != null ? `${formatPlainNumber(snapshot.bb_lower)} – ${formatPlainNumber(snapshot.bb_upper)}` : "—"}
                </div>
              </div>
            </div>
          </div>

          {snapshot.mtf && (
            <div className="panel p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-border pb-2">
                <div className="flex items-center gap-1.5">
                  <Flame className="w-4 h-4 text-accent" />
                  <h2 className="text-sm font-semibold text-ink">
                    NSE MTF Margin Book · {snapshot.mtf.trade_date}
                  </h2>
                </div>
                <Link href="/mtf" className="text-xs text-accent hover:underline">
                  Full MTF →
                </Link>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <div className="text-[10px] text-muted">MTF Book</div>
                  <div className="num font-semibold text-ink">{formatCr(snapshot.mtf.mtf_book_cr)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-muted">1D Change</div>
                  <div
                    className="num font-semibold"
                    style={{
                      color:
                        (snapshot.mtf.change_1d_cr ?? 0) >= 0 ? "var(--gain)" : "var(--loss)",
                    }}
                  >
                    {snapshot.mtf.change_1d_cr != null
                      ? `${snapshot.mtf.change_1d_cr >= 0 ? "+" : ""}${formatCr(snapshot.mtf.change_1d_cr)} (${formatPct(snapshot.mtf.change_1d_pct)})`
                      : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-muted">20D Z-Score</div>
                  <div className="num font-semibold text-ink">
                    {snapshot.mtf.zscore_20d != null
                      ? `${snapshot.mtf.zscore_20d > 0 ? "+" : ""}${snapshot.mtf.zscore_20d.toFixed(2)}σ`
                      : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-muted">% of Market Cap</div>
                  <div className="num font-semibold text-ink">
                    {snapshot.mtf.pct_of_mcap != null ? `${snapshot.mtf.pct_of_mcap.toFixed(3)}%` : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-muted">Days to Cover</div>
                  <div className="num font-semibold text-ink">
                    {snapshot.mtf.days_to_cover != null ? `${snapshot.mtf.days_to_cover.toFixed(2)}d` : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-muted">Crowding Score</div>
                  <div className="num font-semibold text-ink">
                    {snapshot.mtf.crowding_score != null ? `${snapshot.mtf.crowding_score.toFixed(1)} / 100` : "—"}
                  </div>
                </div>
              </div>

              {snapshot.mtf.crowding_score != null && (
                <div className="h-2 w-full bg-surface-2 rounded-sm overflow-hidden border border-border/60">
                  <div
                    className="h-full"
                    style={{
                      width: `${Math.min(100, Math.max(0, snapshot.mtf.crowding_score))}%`,
                      backgroundColor:
                        snapshot.mtf.crowding_score >= 75 ? "var(--loss)" : "var(--accent)",
                    }}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
