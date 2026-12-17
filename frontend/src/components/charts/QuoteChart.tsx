"use client";

import { useEffect, useRef, useState } from "react";
import type { IChartApi, ISeriesApi, SeriesMarker, Time } from "lightweight-charts";
import { ChartRange, OHLCVBarItem, TickerBarsResponse } from "@/types/market";
import { formatCr, formatPlainNumber, getThemeChartColors } from "@/lib/format";
import { usePreferencesStore } from "@/store";
import { clsx } from "clsx";

const RANGES: ChartRange[] = ["1M", "3M", "6M", "YTD", "1Y", "2Y", "ALL"];

interface QuoteChartProps {
  data: TickerBarsResponse | undefined;
  isLoading: boolean;
  range: ChartRange;
  onRangeChange: (r: ChartRange) => void;
  symbol: string;
}

export function QuoteChart({ data, isLoading, range, onRangeChange, symbol }: QuoteChartProps) {
  const theme = usePreferencesStore((s) => s.theme);
  const palette = usePreferencesStore((s) => s.palette);
  const globalTurningPoints = usePreferencesStore((s) => s.showTurningPoints);

  const [chartType, setChartType] = useState<"candles" | "line">("candles");
  const [showSma20, setShowSma20] = useState(true);
  const [showSma50, setShowSma50] = useState(true);
  const [showSma200, setShowSma200] = useState(false);
  const [showBollinger, setShowBollinger] = useState(false);
  const [showVolume, setShowVolume] = useState(true);
  const [showRsi, setShowRsi] = useState(true);
  const [showMacd, setShowMacd] = useState(false);
  const [showTurning, setShowTurning] = useState(globalTurningPoints);

  const [hoverBar, setHoverBar] = useState<OHLCVBarItem | null>(null);

  const mainContainerRef = useRef<HTMLDivElement>(null);
  const rsiContainerRef = useRef<HTMLDivElement>(null);
  const macdContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setShowTurning(globalTurningPoints);
  }, [globalTurningPoints]);

  useEffect(() => {
    const bars = data?.bars || [];
    const overlays = data?.overlays;
    const turningPoints = data?.turning_points || [];
    if (!mainContainerRef.current || bars.length === 0) return;

    let disposed = false;
    const charts: IChartApi[] = [];
    const cleanups: (() => void)[] = [];

    const renderCharts = async () => {
      const LWC = await import("lightweight-charts");
      if (disposed || !mainContainerRef.current) return;

      const colors = getThemeChartColors(theme, palette);
      const commonOpts = {
        layout: {
          background: { color: colors.bg },
          textColor: colors.text,
          fontFamily: "var(--font-mono), monospace",
          fontSize: 11,
        },
        grid: {
          vertLines: { color: colors.grid },
          horzLines: { color: colors.grid },
        },
        crosshair: { mode: 1 },
        rightPriceScale: { borderColor: colors.border },
        timeScale: { borderColor: colors.border, timeVisible: false },
      };

      const mainHeight = typeof window !== "undefined" && window.innerWidth < 768 ? 290 : 370;
      const mainChart = LWC.createChart(mainContainerRef.current, {
        ...commonOpts,
        width: mainContainerRef.current.clientWidth,
        height: mainHeight,
      });
      charts.push(mainChart);

      // Primary series
      let primarySeries: ISeriesApi<"Candlestick"> | ISeriesApi<"Line">;
      if (chartType === "candles") {
        const cs = mainChart.addCandlestickSeries({
          upColor: colors.gain,
          downColor: colors.loss,
          borderVisible: false,
          wickUpColor: colors.gain,
          wickDownColor: colors.loss,
        });
        cs.setData(
          bars.map((b) => ({
            time: b.time as Time,
            open: b.open,
            high: b.high,
            low: b.low,
            close: b.close,
          }))
        );
        primarySeries = cs;
      } else {
        const ls = mainChart.addLineSeries({
          color: colors.accent,
          lineWidth: 2,
          priceLineVisible: true,
        });
        ls.setData(bars.map((b) => ({ time: b.time as Time, value: b.close })));
        primarySeries = ls;
      }

      // Turning Point markers (sorted strictly ascending & deduped on time)
      if (showTurning && turningPoints.length > 0) {
        const seen = new Set<number>();
        const markers: SeriesMarker<Time>[] = [];
        for (const tp of [...turningPoints].sort((a, b) => a.time - b.time)) {
          if (seen.has(tp.time)) continue;
          seen.add(tp.time);
          const isHigh = tp.type === "high";
          markers.push({
            time: tp.time as Time,
            position: isHigh ? "aboveBar" : "belowBar",
            color: isHigh ? colors.loss : colors.gain,
            shape: isHigh ? "arrowDown" : "arrowUp",
            text: `${tp.pct_move > 0 ? "+" : ""}${tp.pct_move.toFixed(1)}%`,
          });
        }
        primarySeries.setMarkers(markers);
      }

      // Overlay line helper
      const addOverlayLine = (
        vals: (number | null)[] | undefined,
        color: string,
        lineWidth: 1 | 2 | 3 | 4 = 1,
        lineStyle = 0
      ) => {
        if (!vals) return;
        const pts = bars
          .map((b, i) => (vals[i] != null ? { time: b.time as Time, value: vals[i] as number } : null))
          .filter((x): x is { time: Time; value: number } => x !== null);
        if (pts.length === 0) return;
        const s = mainChart.addLineSeries({
          color,
          lineWidth,
          lineStyle,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
        s.setData(pts);
      };

      if (overlays) {
        if (showSma20) addOverlayLine(overlays.sma_20, "#d97706");
        if (showSma50) addOverlayLine(overlays.sma_50, "#2563eb");
        if (showSma200) addOverlayLine(overlays.sma_200, "#9333ea");
        if (showBollinger) {
          addOverlayLine(overlays.bb_upper, colors.text, 1, 2);
          addOverlayLine(overlays.bb_lower, colors.text, 1, 2);
        }
      }

      // Volume histogram
      if (showVolume) {
        const volSeries = mainChart.addHistogramSeries({
          priceFormat: { type: "volume" },
          priceScaleId: "vol",
        });
        mainChart.priceScale("vol").applyOptions({
          scaleMargins: { top: 0.82, bottom: 0 },
        });
        volSeries.setData(
          bars.map((b) => ({
            time: b.time as Time,
            value: b.volume,
            color:
              b.close >= b.open
                ? `${colors.gain}44`
                : `${colors.loss}44`,
          }))
        );
      }

      mainChart.timeScale().fitContent();

      // Crosshair hover OHLCV legend
      const byTime = new Map<number, OHLCVBarItem>(bars.map((b) => [b.time, b]));
      mainChart.subscribeCrosshairMove((param) => {
        if (!param.time) {
          setHoverBar(null);
          return;
        }
        const bar = byTime.get(Number(param.time));
        if (bar) setHoverBar(bar);
      });

      // Lower RSI Pane
      let rsiChart: IChartApi | null = null;
      if (showRsi && rsiContainerRef.current && overlays?.rsi_14) {
        rsiChart = LWC.createChart(rsiContainerRef.current, {
          ...commonOpts,
          width: rsiContainerRef.current.clientWidth,
          height: 112,
        });
        charts.push(rsiChart);
        const rsiLine = rsiChart.addLineSeries({
          color: colors.accent,
          lineWidth: 2,
          priceLineVisible: false,
        });
        const pts = bars
          .map((b, i) =>
            overlays.rsi_14[i] != null ? { time: b.time as Time, value: overlays.rsi_14[i] as number } : null
          )
          .filter((x): x is { time: Time; value: number } => x !== null);
        rsiLine.setData(pts);
        rsiLine.createPriceLine({ price: 70, color: colors.loss, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: "70" });
        rsiLine.createPriceLine({ price: 30, color: colors.gain, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: "30" });
        rsiChart.timeScale().fitContent();
      }

      // Lower MACD Pane
      let macdChart: IChartApi | null = null;
      if (showMacd && macdContainerRef.current && overlays?.macd) {
        macdChart = LWC.createChart(macdContainerRef.current, {
          ...commonOpts,
          width: macdContainerRef.current.clientWidth,
          height: 118,
        });
        charts.push(macdChart);
        const histSeries = macdChart.addHistogramSeries({ priceLineVisible: false });
        histSeries.setData(
          bars
            .map((b, i) => {
              const v = overlays.macd_hist[i];
              if (v == null) return null;
              return { time: b.time as Time, value: v, color: v >= 0 ? `${colors.gain}99` : `${colors.loss}99` };
            })
            .filter((x): x is { time: Time; value: number; color: string } => x !== null)
        );
        const macdLine = macdChart.addLineSeries({ color: colors.accent, lineWidth: 1, priceLineVisible: false });
        macdLine.setData(
          bars
            .map((b, i) => (overlays.macd[i] != null ? { time: b.time as Time, value: overlays.macd[i] as number } : null))
            .filter((x): x is { time: Time; value: number } => x !== null)
        );
        const sigLine = macdChart.addLineSeries({ color: "#d97706", lineWidth: 1, priceLineVisible: false });
        sigLine.setData(
          bars
            .map((b, i) => (overlays.macd_signal[i] != null ? { time: b.time as Time, value: overlays.macd_signal[i] as number } : null))
            .filter((x): x is { time: Time; value: number } => x !== null)
        );
        macdChart.timeScale().fitContent();
      }

      // Sync visible time range across panes
      let syncing = false;
      const syncFrom = (source: IChartApi, targets: (IChartApi | null)[]) => {
        source.timeScale().subscribeVisibleLogicalRangeChange((logicalRange) => {
          if (syncing || !logicalRange) return;
          syncing = true;
          for (const t of targets) {
            t?.timeScale().setVisibleLogicalRange(logicalRange);
          }
          syncing = false;
        });
      };
      syncFrom(mainChart, [rsiChart, macdChart]);
      if (rsiChart) syncFrom(rsiChart, [mainChart, macdChart]);
      if (macdChart) syncFrom(macdChart, [mainChart, rsiChart]);

      // Resize observer
      const ro = new ResizeObserver(() => {
        if (mainContainerRef.current) {
          mainChart.applyOptions({ width: mainContainerRef.current.clientWidth });
        }
        if (rsiChart && rsiContainerRef.current) {
          rsiChart.applyOptions({ width: rsiContainerRef.current.clientWidth });
        }
        if (macdChart && macdContainerRef.current) {
          macdChart.applyOptions({ width: macdContainerRef.current.clientWidth });
        }
      });
      ro.observe(mainContainerRef.current);
      cleanups.push(() => ro.disconnect());
    };

    renderCharts();

    return () => {
      disposed = true;
      cleanups.forEach((fn) => fn());
      charts.forEach((c) => {
        try {
          c.remove();
        } catch {}
      });
    };
  }, [data, theme, palette, chartType, showSma20, showSma50, showSma200, showBollinger, showVolume, showRsi, showMacd, showTurning]);

  const activeBar = hoverBar || (data?.bars?.length ? data.bars[data.bars.length - 1] : null);

  return (
    <div className="panel p-3 sm:p-4 space-y-2.5">
      {/* Controls Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          <div className="inline-flex items-center rounded border border-border bg-bg p-0.5">
            {RANGES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => onRangeChange(r)}
                className={clsx(
                  "px-2 py-1 text-[11px] font-mono rounded-sm transition-colors",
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
            {(["candles", "line"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setChartType(t)}
                className={clsx(
                  "px-2 py-1 text-[11px] capitalize rounded-sm transition-colors",
                  chartType === t
                    ? "bg-surface text-ink font-semibold border border-border"
                    : "text-muted hover:text-ink"
                )}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        {/* Overlay Chips */}
        <div className="flex flex-wrap items-center gap-1">
          {[
            { label: "SMA 20", active: showSma20, toggle: () => setShowSma20((v) => !v), dot: "#d97706" },
            { label: "SMA 50", active: showSma50, toggle: () => setShowSma50((v) => !v), dot: "#2563eb" },
            { label: "SMA 200", active: showSma200, toggle: () => setShowSma200((v) => !v), dot: "#9333ea" },
            { label: "Bollinger", active: showBollinger, toggle: () => setShowBollinger((v) => !v) },
            { label: "Volume", active: showVolume, toggle: () => setShowVolume((v) => !v) },
            { label: "RSI", active: showRsi, toggle: () => setShowRsi((v) => !v) },
            { label: "MACD", active: showMacd, toggle: () => setShowMacd((v) => !v) },
            { label: "Turning Points", active: showTurning, toggle: () => setShowTurning((v) => !v) },
          ].map((c) => (
            <button
              key={c.label}
              type="button"
              onClick={c.toggle}
              className={clsx(
                "inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] transition-colors",
                c.active
                  ? "border-accent bg-surface-2 text-ink font-medium"
                  : "border-border text-muted hover:text-ink"
              )}
            >
              {c.dot && <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: c.dot }} />}
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {/* OHLCV Hover Legend */}
      {activeBar && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] num text-muted border-b border-border/60 pb-1.5">
          <span className="font-semibold text-ink">{symbol}</span>
          <span>{activeBar.ts.slice(0, 10)}</span>
          <span>
            O <strong className="text-ink">{formatPlainNumber(activeBar.open)}</strong>
          </span>
          <span>
            H <strong className="text-ink">{formatPlainNumber(activeBar.high)}</strong>
          </span>
          <span>
            L <strong className="text-ink">{formatPlainNumber(activeBar.low)}</strong>
          </span>
          <span>
            C <strong className="text-ink">{formatPlainNumber(activeBar.close)}</strong>
          </span>
          {activeBar.volume > 0 && (
            <span>
              Vol <strong className="text-ink">{activeBar.volume.toLocaleString("en-IN")}</strong>{" "}
              <span className="text-[10px]">({formatCr((activeBar.close * activeBar.volume) / 1e7)})</span>
            </span>
          )}
        </div>
      )}

      {/* Main Chart Container */}
      {isLoading ? (
        <div className="h-[290px] md:h-[370px] rounded bg-surface-2 animate-pulse" />
      ) : !data?.bars?.length ? (
        <div className="h-[290px] md:h-[370px] flex items-center justify-center text-xs text-muted border border-border rounded">
          No historical OHLCV bars available for {symbol}.
        </div>
      ) : (
        <div className="space-y-1.5">
          <div ref={mainContainerRef} className="w-full" />
          {showRsi && (
            <div className="border-t border-border/60 pt-1">
              <div className="text-[10px] font-mono text-muted px-1 mb-0.5">RSI (14) · 30 / 70</div>
              <div ref={rsiContainerRef} className="w-full" />
            </div>
          )}
          {showMacd && (
            <div className="border-t border-border/60 pt-1">
              <div className="text-[10px] font-mono text-muted px-1 mb-0.5">MACD (12, 26, 9)</div>
              <div ref={macdContainerRef} className="w-full" />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
