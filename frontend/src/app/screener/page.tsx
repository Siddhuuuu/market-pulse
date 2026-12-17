"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Filter,
  LayoutGrid,
  RotateCcw,
  Search,
  Table as TableIcon,
  X,
} from "lucide-react";
import { marketsApi } from "@/lib/api";
import { ScreenerItem } from "@/types/market";
import {
  formatCr,
  formatINR,
  formatPct,
  formatRelVol,
} from "@/lib/format";
import { Sparkline } from "@/components/charts/Sparkline";
import { TickerBadge } from "@/components/charts/TickerBadge";
import { clsx } from "clsx";

const UNIVERSES = [
  { id: "nifty500", label: "Nifty 500" },
  { id: "nifty50", label: "Nifty 50" },
  { id: "etfs", label: "ETFs" },
  { id: "all", label: "All" },
];

const RANGE_KEYS = [
  "min_mcap",
  "max_mcap",
  "min_pe",
  "max_pe",
  "min_div_yield",
  "min_1d",
  "max_1d",
  "min_1m",
  "max_1m",
  "min_ytd",
  "max_ytd",
  "min_1y",
  "max_1y",
  "min_rsi",
  "max_rsi",
  "min_rel_vol",
  "min_52w_pos",
  "max_52w_pos",
] as const;

const SORT_OPTIONS = [
  { id: "market_cap_cr", label: "Market Cap" },
  { id: "turnover_cr", label: "Turnover" },
  { id: "change_1d_pct", label: "1D %" },
  { id: "change_1m_pct", label: "1M %" },
  { id: "change_ytd_pct", label: "YTD %" },
  { id: "change_1y_pct", label: "1Y %" },
  { id: "rel_volume", label: "Rel Volume" },
  { id: "rsi_14", label: "RSI-14" },
  { id: "range_52w_pos", label: "52W Position" },
  { id: "pe_ratio", label: "P/E" },
  { id: "crowding_score", label: "MTF Crowding" },
  { id: "symbol", label: "Symbol" },
];

function ScreenerContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [desktopFiltersOpen, setDesktopFiltersOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const universe = searchParams.get("universe") || "nifty500";
  const sector = searchParams.get("sector") || "";
  const preset = searchParams.get("preset") || "";
  const q = searchParams.get("q") || "";
  const sortBy = searchParams.get("sort_by") || "market_cap_cr";
  const sortDir = (searchParams.get("sort_dir") as "asc" | "desc") || "desc";
  const page = Math.max(1, Number(searchParams.get("page") || "1") || 1);
  const view = (searchParams.get("view") as "table" | "cards") || "table";

  const apiParams = useMemo(() => {
    const p: Record<string, string | number | undefined> = {
      universe,
      sort_by: sortBy,
      sort_dir: sortDir,
      page,
      page_size: 50,
    };
    if (sector) p.sector = sector;
    if (preset) p.preset = preset;
    if (q) p.q = q;
    for (const k of RANGE_KEYS) {
      const v = searchParams.get(k);
      if (v !== null && v !== "") p[k] = v;
    }
    return p;
  }, [universe, sector, preset, q, sortBy, sortDir, page, searchParams]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (sector) count++;
    if (preset) count++;
    if (q) count++;
    for (const k of RANGE_KEYS) {
      if (searchParams.get(k)) count++;
    }
    return count;
  }, [sector, preset, q, searchParams]);

  const { data, isLoading } = useQuery({
    queryKey: ["markets", "screener", apiParams],
    queryFn: () => marketsApi.screener(apiParams),
    refetchInterval: 60000,
  });

  const setParams = (updates: Record<string, string | null>, resetPage = true) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(updates)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    if (resetPage && !("page" in updates)) {
      next.delete("page");
    }
    router.replace(`/screener?${next.toString()}`, { scroll: false });
  };

  const resetAllFilters = () => {
    const next = new URLSearchParams();
    next.set("universe", universe);
    next.set("view", view);
    router.replace(`/screener?${next.toString()}`, { scroll: false });
  };

  const toggleSort = (col: string) => {
    if (sortBy === col) {
      setParams({ sort_dir: sortDir === "desc" ? "asc" : "desc" });
    } else {
      setParams({ sort_by: col, sort_dir: col === "symbol" ? "asc" : "desc" });
    }
  };

  const copyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  const RangePair = ({
    label,
    minKey,
    maxKey,
    chips,
  }: {
    label: string;
    minKey: string;
    maxKey?: string;
    chips?: { label: string; min?: string; max?: string }[];
  }) => {
    const minVal = searchParams.get(minKey) || "";
    const maxVal = maxKey ? searchParams.get(maxKey) || "" : "";

    return (
      <div className="space-y-1.5 pb-3 border-b border-border/70">
        <div className="text-[11px] font-semibold text-ink">{label}</div>
        {chips && (
          <div className="flex flex-wrap gap-1">
            {chips.map((c) => {
              const active =
                (c.min ?? "") === minVal && (!maxKey || (c.max ?? "") === maxVal);
              return (
                <button
                  key={c.label}
                  type="button"
                  onClick={() =>
                    setParams({
                      [minKey]: active ? null : c.min ?? null,
                      ...(maxKey ? { [maxKey]: active ? null : c.max ?? null } : {}),
                    })
                  }
                  className={clsx(
                    "px-1.5 py-0.5 rounded border text-[10px] font-mono transition-colors",
                    active
                      ? "border-accent bg-surface-2 text-ink font-semibold"
                      : "border-border text-muted hover:text-ink"
                  )}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
        )}
        <div className="flex items-center gap-1.5">
          <input
            type="number"
            step="any"
            value={minVal}
            onChange={(e) => setParams({ [minKey]: e.target.value || null })}
            placeholder="Min"
            className="w-full px-2 py-1 rounded border border-border bg-bg text-xs num text-ink outline-none focus:border-accent"
          />
          {maxKey && (
            <>
              <span className="text-muted text-xs">–</span>
              <input
                type="number"
                step="any"
                value={maxVal}
                onChange={(e) => setParams({ [maxKey]: e.target.value || null })}
                placeholder="Max"
                className="w-full px-2 py-1 rounded border border-border bg-bg text-xs num text-ink outline-none focus:border-accent"
              />
            </>
          )}
        </div>
      </div>
    );
  };

  const FiltersPanel = (
    <div className="space-y-3 text-xs">
      <div className="flex items-center justify-between pb-2 border-b border-border">
        <span className="font-semibold uppercase tracking-wider text-[11px] text-muted">
          Filters {activeFilterCount > 0 && `(${activeFilterCount})`}
        </span>
        {activeFilterCount > 0 && (
          <button
            type="button"
            onClick={resetAllFilters}
            className="inline-flex items-center gap-1 text-[11px] text-accent hover:underline"
          >
            <RotateCcw className="w-3 h-3" /> Reset all
          </button>
        )}
      </div>

      {/* Search & Sector */}
      <div className="space-y-2 pb-3 border-b border-border/70">
        <div className="flex items-center gap-1.5 px-2 py-1.5 rounded border border-border bg-bg">
          <Search className="w-3.5 h-3.5 text-muted shrink-0" />
          <input
            value={q}
            onChange={(e) => setParams({ q: e.target.value || null })}
            placeholder="Symbol or name…"
            className="w-full bg-transparent text-xs text-ink placeholder:text-muted outline-none"
          />
        </div>
        <select
          value={sector}
          onChange={(e) => setParams({ sector: e.target.value || null })}
          className="w-full px-2 py-1.5 rounded border border-border bg-bg text-xs text-ink outline-none focus:border-accent"
        >
          <option value="">All Sectors</option>
          {(data?.available_sectors || []).map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      <RangePair
        label="1D Change (%)"
        minKey="min_1d"
        maxKey="max_1d"
        chips={[
          { label: "≥ +3%", min: "3" },
          { label: "≤ -3%", max: "-3" },
        ]}
      />
      <RangePair
        label="YTD Change (%)"
        minKey="min_ytd"
        maxKey="max_ytd"
        chips={[
          { label: "≥ +20%", min: "20" },
          { label: "≤ -20%", max: "-20" },
        ]}
      />
      <RangePair
        label="RSI (14)"
        minKey="min_rsi"
        maxKey="max_rsi"
        chips={[
          { label: "< 30 Oversold", max: "30" },
          { label: "> 70 Overbought", min: "70" },
        ]}
      />
      <RangePair
        label="Relative Volume (×)"
        minKey="min_rel_vol"
        chips={[
          { label: "≥ 1.5×", min: "1.5" },
          { label: "≥ 2.0×", min: "2" },
        ]}
      />
      <RangePair
        label="52W Range Position (%)"
        minKey="min_52w_pos"
        maxKey="max_52w_pos"
        chips={[
          { label: "≥ 90% High", min: "90" },
          { label: "≤ 15% Low", max: "15" },
        ]}
      />
      <RangePair label="P/E Ratio" minKey="min_pe" maxKey="max_pe" />
      <RangePair label="Market Cap (₹ Cr)" minKey="min_mcap" maxKey="max_mcap" />
    </div>
  );

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;
  const startIdx = data && data.total > 0 ? (data.page - 1) * data.page_size + 1 : 0;
  const endIdx = data ? Math.min(data.page * data.page_size, data.total) : 0;

  const SortHeader = ({ col, label, align = "right" }: { col: string; label: string; align?: "left" | "right" }) => {
    const active = sortBy === col;
    return (
      <th
        onClick={() => toggleSort(col)}
        className={clsx(
          "px-2.5 py-2 font-semibold cursor-pointer select-none whitespace-nowrap hover:text-ink transition-colors",
          align === "right" ? "text-right" : "text-left",
          active && "text-ink"
        )}
      >
        <span className="inline-flex items-center gap-0.5">
          {label}
          {active && (sortDir === "desc" ? <ArrowDown className="w-3 h-3" /> : <ArrowUp className="w-3 h-3" />)}
        </span>
      </th>
    );
  };

  return (
    <div className="space-y-3.5">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-ink">Indian Market Screener</h1>
          <p className="text-xs text-muted">
            {data
              ? `${data.total.toLocaleString("en-IN")} of ${data.universe_total.toLocaleString("en-IN")} instruments match`
              : "Loading universe…"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Universe Pills */}
          <div className="inline-flex items-center rounded border border-border bg-surface p-0.5">
            {UNIVERSES.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => setParams({ universe: u.id })}
                className={clsx(
                  "px-2.5 py-1 text-xs rounded-sm transition-colors",
                  universe === u.id
                    ? "bg-surface-2 text-ink font-semibold border border-border"
                    : "text-muted hover:text-ink"
                )}
              >
                {u.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={copyShareLink}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-border bg-surface hover:border-border-strong text-xs text-ink"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-gain" /> : <Copy className="w-3.5 h-3.5 text-muted" />}
            {copied ? "Copied" : "Copy Link"}
          </button>
        </div>
      </div>

      {/* Preset Chips Strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {(data?.presets || []).map((p) => {
          const active = preset === p.id;
          return (
            <button
              key={p.id}
              type="button"
              title={p.description}
              onClick={() => setParams({ preset: active ? null : p.id })}
              className={clsx(
                "shrink-0 px-2.5 py-1 rounded border text-xs transition-colors",
                active
                  ? "border-accent bg-surface-2 text-ink font-semibold"
                  : "border-border bg-surface text-muted hover:text-ink"
              )}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {/* View / Sort / Filter Toggle Bar */}
      <div className="panel px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setDesktopFiltersOpen((v) => !v)}
            className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-border bg-bg text-xs font-medium text-ink hover:border-border-strong"
          >
            <Filter className="w-3.5 h-3.5" />
            {desktopFiltersOpen ? "Hide Filters" : "Show Filters"}
            {activeFilterCount > 0 && (
              <span className="num text-[10px] px-1 rounded bg-surface-2 border border-border">
                {activeFilterCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className="lg:hidden inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-border bg-bg text-xs font-medium text-ink"
          >
            <Filter className="w-3.5 h-3.5" />
            Filters
            {activeFilterCount > 0 && (
              <span className="num text-[10px] px-1 rounded bg-surface-2 border border-border">
                {activeFilterCount}
              </span>
            )}
          </button>

          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-muted hidden sm:inline">Sort:</span>
            <select
              value={sortBy}
              onChange={(e) => setParams({ sort_by: e.target.value })}
              className="px-2 py-1 rounded border border-border bg-bg text-xs text-ink outline-none"
            >
              {SORT_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setParams({ sort_dir: sortDir === "desc" ? "asc" : "desc" })}
              className="p-1 rounded border border-border bg-bg text-muted hover:text-ink"
              title="Toggle sort direction"
            >
              {sortDir === "desc" ? <ArrowDown className="w-3.5 h-3.5" /> : <ArrowUp className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        <div className="inline-flex items-center rounded border border-border bg-bg p-0.5">
          <button
            type="button"
            onClick={() => setParams({ view: "table" }, false)}
            className={clsx(
              "inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-sm",
              view === "table" ? "bg-surface text-ink font-semibold border border-border" : "text-muted"
            )}
          >
            <TableIcon className="w-3.5 h-3.5" /> Table
          </button>
          <button
            type="button"
            onClick={() => setParams({ view: "cards" }, false)}
            className={clsx(
              "inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-sm",
              view === "cards" ? "bg-surface text-ink font-semibold border border-border" : "text-muted"
            )}
          >
            <LayoutGrid className="w-3.5 h-3.5" /> Charts
          </button>
        </div>
      </div>

      {/* Main Content: Desktop Sidebar + Results */}
      <div className="flex items-start gap-4">
        {desktopFiltersOpen && (
          <aside className="hidden lg:block w-64 shrink-0 panel p-3.5 sticky top-16 max-h-[calc(100vh-5rem)] overflow-y-auto">
            {FiltersPanel}
          </aside>
        )}

        <div className="flex-1 min-w-0 space-y-3">
          {isLoading || !data ? (
            <div className="h-96 panel animate-pulse bg-surface-2" />
          ) : data.items.length === 0 ? (
            <div className="panel p-8 text-center space-y-2">
              <div className="text-sm font-medium text-ink">No matching instruments</div>
              <div className="text-xs text-muted">Try loosening a filter range or clearing your preset.</div>
              <button
                type="button"
                onClick={resetAllFilters}
                className="px-3 py-1.5 rounded border border-border bg-surface-2 text-xs font-medium text-ink"
              >
                Reset all filters
              </button>
            </div>
          ) : view === "table" ? (
            <div className="panel overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-border bg-surface-2 text-muted text-[11px]">
                      <th
                        onClick={() => toggleSort("symbol")}
                        className="sticky left-0 z-10 bg-surface-2 text-left px-3 py-2 font-semibold min-w-[165px] cursor-pointer"
                      >
                        Symbol
                      </th>
                      <SortHeader col="price" label="Price" />
                      <SortHeader col="change_1d_pct" label="1D %" />
                      <SortHeader col="change_1m_pct" label="1M %" />
                      <SortHeader col="change_ytd_pct" label="YTD %" />
                      <SortHeader col="change_1y_pct" label="1Y %" />
                      <SortHeader col="rsi_14" label="RSI" />
                      <SortHeader col="rel_volume" label="Rel Vol" />
                      <SortHeader col="range_52w_pos" label="52W Pos" />
                      <SortHeader col="market_cap_cr" label="MCap" />
                      <SortHeader col="pe_ratio" label="P/E" />
                      <SortHeader col="mtf_book_cr" label="MTF Book" />
                      <th className="px-2.5 py-2 text-right font-semibold">30D</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {data.items.map((item: ScreenerItem) => {
                      const rsiColor =
                        item.rsi_14 == null
                          ? undefined
                          : item.rsi_14 < 30
                          ? "var(--gain)"
                          : item.rsi_14 > 70
                          ? "var(--loss)"
                          : undefined;

                      return (
                        <tr key={item.symbol} className="hover:bg-surface-2/40">
                          <td className="sticky left-0 z-10 bg-surface px-3 py-2 border-r border-border/50 max-w-[190px]">
                            <TickerBadge symbol={item.symbol} />
                            <div className="text-[10px] text-muted truncate pl-5">
                              {item.name}
                            </div>
                          </td>
                          <td className="num px-2.5 py-2 text-right font-medium text-ink whitespace-nowrap">
                            {formatINR(item.price)}
                          </td>
                          {[
                            item.change_1d_pct,
                            item.change_1m_pct,
                            item.change_ytd_pct,
                            item.change_1y_pct,
                          ].map((v, i) => (
                            <td
                              key={i}
                              className="num px-2.5 py-2 text-right font-medium whitespace-nowrap"
                              style={{
                                color:
                                  v == null ? "var(--muted)" : v >= 0 ? "var(--gain)" : "var(--loss)",
                              }}
                            >
                              {formatPct(v)}
                            </td>
                          ))}
                          <td
                            className="num px-2.5 py-2 text-right font-medium"
                            style={{ color: rsiColor || "var(--ink)" }}
                          >
                            {item.rsi_14 != null ? item.rsi_14.toFixed(1) : "—"}
                          </td>
                          <td className="num px-2.5 py-2 text-right text-ink">
                            {formatRelVol(item.rel_volume)}
                          </td>
                          <td className="px-2.5 py-2 text-right min-w-[78px]">
                            {item.range_52w_pos != null ? (
                              <div className="flex items-center justify-end gap-1.5">
                                <div className="w-10 h-1.5 bg-surface-2 rounded-sm overflow-hidden">
                                  <div
                                    className="h-full bg-accent"
                                    style={{ width: `${Math.min(100, Math.max(0, item.range_52w_pos))}%` }}
                                  />
                                </div>
                                <span className="num text-[10px] text-muted w-7">
                                  {item.range_52w_pos.toFixed(0)}%
                                </span>
                              </div>
                            ) : (
                              <span className="num text-muted">—</span>
                            )}
                          </td>
                          <td className="num px-2.5 py-2 text-right text-ink whitespace-nowrap">
                            {formatCr(item.market_cap_cr)}
                          </td>
                          <td className="num px-2.5 py-2 text-right text-muted">
                            {item.pe_ratio != null ? `${item.pe_ratio.toFixed(1)}x` : "—"}
                          </td>
                          <td className="num px-2.5 py-2 text-right text-ink whitespace-nowrap">
                            {formatCr(item.mtf_book_cr)}
                          </td>
                          <td className="px-2.5 py-1.5 text-right">
                            <Sparkline
                              data={item.sparkline_30d}
                              changePct={item.change_1d_pct}
                              width={56}
                              height={20}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {data.items.map((item) => (
                <div key={item.symbol} className="panel p-3 space-y-2 hover:border-border-strong transition-colors">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <TickerBadge symbol={item.symbol} />
                      <Link
                        href={`/ticker/${encodeURIComponent(item.symbol)}`}
                        className="block text-xs text-muted truncate mt-0.5 hover:text-ink"
                      >
                        {item.name}
                      </Link>
                    </div>
                    <span
                      className="num text-xs font-semibold px-1.5 py-0.5 rounded shrink-0"
                      style={{
                        color: (item.change_1d_pct ?? 0) >= 0 ? "var(--gain)" : "var(--loss)",
                        backgroundColor:
                          (item.change_1d_pct ?? 0) >= 0 ? "var(--gain-soft)" : "var(--loss-soft)",
                      }}
                    >
                      {formatPct(item.change_1d_pct)}
                    </span>
                  </div>

                  <div className="flex items-end justify-between gap-2">
                    <div>
                      <div className="num text-sm font-semibold text-ink">{formatINR(item.price)}</div>
                      <div className="num text-[10px] text-muted">
                        YTD {formatPct(item.change_ytd_pct)} · RSI {item.rsi_14 != null ? item.rsi_14.toFixed(1) : "—"}
                      </div>
                    </div>
                    <Sparkline data={item.sparkline_30d} changePct={item.change_1d_pct} width={92} height={30} />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Pagination */}
          {data && data.total > 0 && (
            <div className="panel px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="num text-muted">
                Showing {startIdx}–{endIdx} of {data.total.toLocaleString("en-IN")}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setParams({ page: String(page - 1) }, false)}
                  className="px-2.5 py-1 rounded border border-border bg-bg text-ink disabled:opacity-40"
                >
                  Prev
                </button>
                <span className="num px-2 text-muted">
                  Page {page} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setParams({ page: String(page + 1) }, false)}
                  className="px-2.5 py-1 rounded border border-border bg-bg text-ink disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Filters Slide-Over Drawer */}
      {mobileDrawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/55 flex justify-end"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <div
            className="w-80 max-w-[90vw] h-full bg-surface border-l border-border-strong p-4 overflow-y-auto space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-ink">Screener Filters</span>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                className="p-1 text-muted hover:text-ink"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {FiltersPanel}
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(false)}
              className="w-full py-2 rounded bg-accent text-white text-xs font-medium"
            >
              Show {data?.total ?? 0} Matches
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ScreenerPage() {
  return (
    <Suspense fallback={<div className="h-[520px] panel animate-pulse bg-surface-2" />}>
      <ScreenerContent />
    </Suspense>
  );
}
