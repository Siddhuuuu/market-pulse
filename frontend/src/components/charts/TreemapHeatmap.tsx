"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { X, ArrowUpRight } from "lucide-react";
import { HeatmapSectorGroup, HeatmapTileItem, HeatmapTimeframe } from "@/types/market";
import { formatCr, formatINR, formatPct, getHeatmapTileColor } from "@/lib/format";
import { usePreferencesStore } from "@/store";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface LayoutNode<T> extends Rect {
  data: T;
  value: number;
}

function squarify<T>(
  items: { data: T; value: number }[],
  rect: Rect
): LayoutNode<T>[] {
  const valid = items
    .filter((i) => i.value > 0)
    .sort((a, b) => b.value - a.value);

  if (valid.length === 0 || rect.w <= 0 || rect.h <= 0) return [];

  const totalValue = valid.reduce((acc, i) => acc + i.value, 0);
  const totalArea = rect.w * rect.h;
  const scaled = valid.map((i) => ({
    ...i,
    area: (i.value / totalValue) * totalArea,
  }));

  const out: LayoutNode<T>[] = [];

  function worstAspect(row: { area: number }[], shortSide: number): number {
    if (row.length === 0 || shortSide <= 0) return Infinity;
    const sum = row.reduce((s, r) => s + r.area, 0);
    const maxA = Math.max(...row.map((r) => r.area));
    const minA = Math.min(...row.map((r) => r.area));
    const s2 = shortSide * shortSide;
    return Math.max((s2 * maxA) / (sum * sum), (sum * sum) / (s2 * minA));
  }

  function layoutRow(row: typeof scaled, box: Rect): Rect {
    const sumArea = row.reduce((s, r) => s + r.area, 0);
    if (box.w >= box.h) {
      const stripW = box.h > 0 ? sumArea / box.h : 0;
      let cy = box.y;
      for (const item of row) {
        const ih = stripW > 0 ? item.area / stripW : 0;
        out.push({ x: box.x, y: cy, w: stripW, h: ih, data: item.data, value: item.value });
        cy += ih;
      }
      return { x: box.x + stripW, y: box.y, w: Math.max(0, box.w - stripW), h: box.h };
    } else {
      const stripH = box.w > 0 ? sumArea / box.w : 0;
      let cx = box.x;
      for (const item of row) {
        const iw = stripH > 0 ? item.area / stripH : 0;
        out.push({ x: cx, y: box.y, w: iw, h: stripH, data: item.data, value: item.value });
        cx += iw;
      }
      return { x: box.x, y: box.y + stripH, w: box.w, h: Math.max(0, box.h - stripH) };
    }
  }

  let remaining = [...scaled];
  let currentRow: typeof scaled = [];
  let box = { ...rect };

  while (remaining.length > 0) {
    const shortSide = Math.min(box.w, box.h);
    const candidate = remaining[0];
    if (
      currentRow.length === 0 ||
      worstAspect([...currentRow, candidate], shortSide) <= worstAspect(currentRow, shortSide)
    ) {
      currentRow.push(candidate);
      remaining.shift();
    } else {
      box = layoutRow(currentRow, box);
      currentRow = [];
    }
  }

  if (currentRow.length > 0) {
    layoutRow(currentRow, box);
  }

  return out;
}

interface TreemapHeatmapProps {
  sectors: HeatmapSectorGroup[];
  timeframe: HeatmapTimeframe;
  height?: number;
  highlightedSymbol?: string | null;
  onHoverSymbol?: (symbol: string | null) => void;
  filterQuery?: string;
  compact?: boolean;
}

interface HoveredTile {
  item: HeatmapTileItem;
  sector: string;
  clientX: number;
  clientY: number;
}

export function TreemapHeatmap({
  sectors,
  timeframe,
  height = 480,
  highlightedSymbol = null,
  onHoverSymbol,
  filterQuery = "",
  compact = false,
}: TreemapHeatmapProps) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number>(960);
  const [hovered, setHovered] = useState<HoveredTile | null>(null);
  const [selectedMobile, setSelectedMobile] = useState<{ item: HeatmapTileItem; sector: string } | null>(null);

  const theme = usePreferencesStore((s) => s.theme);
  const palette = usePreferencesStore((s) => s.palette);
  const showHoverPreviews = usePreferencesStore((s) => s.showHoverPreviews);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setWidth(el.clientWidth || 960);
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          setWidth(entry.contentRect.width);
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const layoutSectors = useMemo(() => {
    if (!sectors.length || width <= 0 || height <= 0) return [];

    const sectorNodes = squarify(
      sectors.map((s) => ({ data: s, value: Math.max(s.total_size, 1) })),
      { x: 0, y: 0, w: width, h: height }
    );

    return sectorNodes.map((secNode) => {
      const showHeader = secNode.w >= 72 && secNode.h >= 40;
      const headerH = showHeader ? (compact ? 15 : 18) : 0;
      const pad = 1.5;
      const innerRect: Rect = {
        x: secNode.x + pad,
        y: secNode.y + headerH + pad,
        w: Math.max(0, secNode.w - pad * 2),
        h: Math.max(0, secNode.h - headerH - pad * 2),
      };
      const tileNodes = squarify(
        secNode.data.items.map((item) => ({ data: item, value: Math.max(item.size_value, 1) })),
        innerRect
      );
      return {
        sector: secNode.data,
        box: { x: secNode.x, y: secNode.y, w: secNode.w, h: secNode.h },
        showHeader,
        headerH,
        tiles: tileNodes,
      };
    });
  }, [sectors, width, height, compact]);

  const cleanFilter = filterQuery.trim().toLowerCase();

  const handleTileClick = (item: HeatmapTileItem, sector: string) => {
    const isTouchOrSmall = typeof window !== "undefined" && window.innerWidth < 768;
    if (isTouchOrSmall) {
      setSelectedMobile({ item, sector });
    } else {
      router.push(`/ticker/${encodeURIComponent(item.symbol)}`);
    }
  };

  return (
    <div className="relative select-none" ref={containerRef}>
      <div
        className="relative w-full overflow-hidden rounded border border-border bg-surface-2"
        style={{ height }}
        onMouseLeave={() => {
          setHovered(null);
          onHoverSymbol?.(null);
        }}
      >
        {layoutSectors.map(({ sector, box, showHeader, headerH, tiles }) => (
          <div
            key={sector.sector}
            className="absolute overflow-hidden border border-bg/70"
            style={{
              left: box.x,
              top: box.y,
              width: box.w,
              height: box.h,
            }}
          >
            {showHeader && (
              <div
                className="flex items-center justify-between px-1.5 bg-surface text-ink border-b border-border/70 truncate"
                style={{ height: headerH }}
              >
                <span className="text-[10px] font-semibold uppercase tracking-wider truncate">
                  {sector.sector}
                </span>
                {box.w > 120 && sector.avg_change_pct !== null && (
                  <span
                    className="num text-[10px] font-medium ml-1 shrink-0"
                    style={{
                      color:
                        sector.avg_change_pct >= 0 ? "var(--gain)" : "var(--loss)",
                    }}
                  >
                    {formatPct(sector.avg_change_pct)}
                  </span>
                )}
              </div>
            )}

            {tiles.map((tile) => {
              const item = tile.data;
              const colors = getHeatmapTileColor(item.change_pct, timeframe, theme, palette);
              const isHighlighted = highlightedSymbol === item.symbol;
              const matchesFilter =
                !cleanFilter ||
                item.symbol.toLowerCase().includes(cleanFilter) ||
                item.name.toLowerCase().includes(cleanFilter) ||
                sector.sector.toLowerCase().includes(cleanFilter);

              const showSymbol = tile.w > 38 && tile.h > 22;
              const showPct = tile.w > 44 && tile.h > 34;
              const showPrice = !compact && tile.w > 88 && tile.h > 54;

              return (
                <button
                  key={item.symbol}
                  type="button"
                  onClick={() => handleTileClick(item, sector.sector)}
                  onMouseEnter={(e) => {
                    onHoverSymbol?.(item.symbol);
                    if (showHoverPreviews) {
                      setHovered({
                        item,
                        sector: sector.sector,
                        clientX: e.clientX,
                        clientY: e.clientY,
                      });
                    }
                  }}
                  onMouseMove={(e) => {
                    if (showHoverPreviews) {
                      setHovered({
                        item,
                        sector: sector.sector,
                        clientX: e.clientX,
                        clientY: e.clientY,
                      });
                    }
                  }}
                  style={{
                    left: tile.x - box.x,
                    top: tile.y - box.y,
                    width: Math.max(0, tile.w - 1),
                    height: Math.max(0, tile.h - 1),
                    backgroundColor: colors.bg,
                    color: colors.text,
                    opacity: matchesFilter ? 1 : 0.18,
                    outline: isHighlighted ? "2px solid var(--ink)" : undefined,
                    zIndex: isHighlighted ? 20 : undefined,
                  }}
                  className="absolute flex flex-col items-center justify-center overflow-hidden p-0.5 text-center transition-opacity cursor-pointer hover:brightness-105"
                >
                  {showSymbol && (
                    <span
                      className="font-mono font-bold leading-tight truncate max-w-full"
                      style={{
                        fontSize: tile.w > 90 && tile.h > 55 ? "12px" : "10px",
                      }}
                    >
                      {item.symbol}
                    </span>
                  )}
                  {showPct && (
                    <span
                      className="num leading-tight font-medium truncate max-w-full"
                      style={{
                        fontSize: tile.w > 90 && tile.h > 55 ? "11px" : "9.5px",
                      }}
                    >
                      {formatPct(item.change_pct)}
                    </span>
                  )}
                  {showPrice && (
                    <span className="num text-[9.5px] opacity-85 truncate max-w-full mt-0.5">
                      {formatINR(item.price)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {/* Desktop Hover Inspector */}
      {hovered && showHoverPreviews && (
        <div
          className="hidden md:block fixed z-50 pointer-events-none w-60 bg-surface border border-border-strong rounded-md p-2.5 shadow-sm"
          style={{
            left: Math.min(
              hovered.clientX + 14,
              typeof window !== "undefined" ? window.innerWidth - 260 : hovered.clientX
            ),
            top: Math.min(
              hovered.clientY + 14,
              typeof window !== "undefined" ? window.innerHeight - 180 : hovered.clientY
            ),
          }}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="font-mono font-bold text-xs text-ink">{hovered.item.symbol}</div>
              <div className="text-[11px] text-muted truncate">{hovered.item.name}</div>
            </div>
            <span
              className="num text-xs font-semibold shrink-0"
              style={{
                color:
                  (hovered.item.change_pct ?? 0) >= 0 ? "var(--gain)" : "var(--loss)",
              }}
            >
              {formatPct(hovered.item.change_pct)}
            </span>
          </div>
          <div className="text-[10px] text-muted mt-0.5 mb-2">{hovered.sector}</div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] border-t border-border pt-1.5">
            <div className="text-muted">Price</div>
            <div className="num text-right text-ink">{formatINR(hovered.item.price)}</div>
            <div className="text-muted">
              {hovered.item.market_cap_cr != null ? "MCap" : "Turnover"}
            </div>
            <div className="num text-right text-ink">
              {hovered.item.market_cap_cr != null
                ? formatCr(hovered.item.market_cap_cr)
                : formatCr(hovered.item.turnover_cr)}
            </div>
            {hovered.item.pe_ratio != null && (
              <>
                <div className="text-muted">P/E</div>
                <div className="num text-right text-ink">{hovered.item.pe_ratio.toFixed(1)}x</div>
              </>
            )}
          </div>
          {hovered.item.range_52w_pos != null && (
            <div className="mt-2">
              <div className="flex justify-between text-[10px] text-muted mb-0.5">
                <span>52W Range</span>
                <span className="num">{hovered.item.range_52w_pos.toFixed(0)}%</span>
              </div>
              <div className="h-1.5 w-full bg-surface-2 rounded-sm overflow-hidden">
                <div
                  className="h-full bg-accent"
                  style={{ width: `${Math.min(100, Math.max(0, hovered.item.range_52w_pos))}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Mobile Tap Inspector Bar */}
      {selectedMobile && (
        <div className="md:hidden fixed bottom-14 left-0 right-0 z-40 bg-surface border-t border-border-strong p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-sm text-ink">
                  {selectedMobile.item.symbol}
                </span>
                <span
                  className="num text-xs font-semibold"
                  style={{
                    color:
                      (selectedMobile.item.change_pct ?? 0) >= 0
                        ? "var(--gain)"
                        : "var(--loss)",
                  }}
                >
                  {formatPct(selectedMobile.item.change_pct)}
                </span>
              </div>
              <p className="text-xs text-muted truncate">
                {selectedMobile.item.name} · {selectedMobile.sector}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedMobile(null)}
              className="p-1 text-muted hover:text-ink"
              aria-label="Close inspector"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center justify-between gap-3 mt-2 pt-2 border-t border-border text-xs">
            <div className="flex gap-3">
              <span>
                <span className="text-muted">LTP </span>
                <span className="num font-medium">{formatINR(selectedMobile.item.price)}</span>
              </span>
              <span>
                <span className="text-muted">
                  {selectedMobile.item.market_cap_cr != null ? "MCap " : "Turn "}
                </span>
                <span className="num font-medium">
                  {selectedMobile.item.market_cap_cr != null
                    ? formatCr(selectedMobile.item.market_cap_cr)
                    : formatCr(selectedMobile.item.turnover_cr)}
                </span>
              </span>
            </div>
            <Link
              href={`/ticker/${encodeURIComponent(selectedMobile.item.symbol)}`}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-accent text-white text-xs font-medium shrink-0"
            >
              Open Quote <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
