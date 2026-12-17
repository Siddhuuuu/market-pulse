"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowRight, ArrowUp, Search } from "lucide-react";
import { marketsApi } from "@/lib/api";
import { ETFItem } from "@/types/market";
import { formatCr, formatINR, formatPct, formatRelVol } from "@/lib/format";
import { Sparkline } from "@/components/charts/Sparkline";
import { TickerBadge } from "@/components/charts/TickerBadge";
import { clsx } from "clsx";

const SORT_COLS = [
  { id: "change_1d_pct", label: "1D %" },
  { id: "change_ytd_pct", label: "YTD %" },
  { id: "change_1y_pct", label: "1Y %" },
  { id: "rel_volume", label: "Rel Vol" },
  { id: "expense_ratio", label: "Expense" },
  { id: "aum_cr", label: "AUM" },
];

function ETFsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const category = searchParams.get("category") || "";
  const sortBy = searchParams.get("sort_by") || "change_1d_pct";
  const sortDir = (searchParams.get("sort_dir") as "asc" | "desc") || "desc";

  const [query, setQuery] = useState("");
  const [selectedCompare, setSelectedCompare] = useState<string[]>([]);

  const { data, isLoading } = useQuery({
    queryKey: ["markets", "etfs", category, sortBy, sortDir],
    queryFn: () =>
      marketsApi.etfs({
        category: category || undefined,
        sort_by: sortBy,
        sort_dir: sortDir,
      }),
    refetchInterval: 300000,
  });

  const setParam = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(updates)) {
      if (!v) next.delete(k);
      else next.set(k, v);
    }
    router.replace(`/etfs?${next.toString()}`, { scroll: false });
  };

  const toggleSort = (col: string) => {
    if (sortBy === col) {
      setParam({ sort_dir: sortDir === "desc" ? "asc" : "desc" });
    } else {
      setParam({ sort_by: col, sort_dir: col === "expense_ratio" ? "asc" : "desc" });
    }
  };

  const toggleCompareSymbol = (sym: string) => {
    setSelectedCompare((prev) => {
      if (prev.includes(sym)) return prev.filter((s) => s !== sym);
      if (prev.length >= 4) return [...prev.slice(1), sym];
      return [...prev, sym];
    });
  };

  const filteredItems = useMemo(() => {
    const items = data?.items || [];
    const term = query.trim().toLowerCase();
    if (!term) return items;
    return items.filter(
      (i) =>
        i.symbol.toLowerCase().includes(term) ||
        i.name.toLowerCase().includes(term) ||
        (i.etf_category || "").toLowerCase().includes(term)
    );
  }, [data?.items, query]);

  if (isLoading || !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-20 panel animate-pulse bg-surface-2" />
          ))}
        </div>
        <div className="h-96 panel animate-pulse bg-surface-2" />
      </div>
    );
  }

  const SortHeader = ({ col, label }: { col: string; label: string }) => {
    const active = sortBy === col;
    return (
      <th
        onClick={() => toggleSort(col)}
        className={clsx(
          "px-2.5 py-2 text-right font-semibold cursor-pointer select-none whitespace-nowrap hover:text-ink",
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
    <div className="space-y-5">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-ink">Indian ETFs</h1>
        <p className="text-xs text-muted">
          NSE-listed equity, sectoral, gold, silver, debt, and international ETFs ({data.total} funds)
        </p>
      </div>

      {/* 1. Category Summary Grid */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {data.categories.map((cat) => {
          const active = category === cat.category;
          const pos = (cat.median_ytd_pct ?? 0) >= 0;
          return (
            <button
              key={cat.category}
              type="button"
              onClick={() => setParam({ category: active ? null : cat.category })}
              className={clsx(
                "panel p-3 text-left transition-colors",
                active
                  ? "border-accent bg-surface-2"
                  : "hover:border-border-strong"
              )}
            >
              <div className="text-xs font-semibold text-ink truncate">{cat.category}</div>
              <div className="flex items-baseline justify-between mt-1.5">
                <span className="num text-[11px] text-muted">{cat.count} ETFs</span>
                <span
                  className="num text-xs font-semibold"
                  style={{
                    color:
                      cat.median_ytd_pct == null
                        ? "var(--muted)"
                        : pos
                        ? "var(--gain)"
                        : "var(--loss)",
                  }}
                >
                  {formatPct(cat.median_ytd_pct)} YTD
                </span>
              </div>
            </button>
          );
        })}
      </section>

      {/* 2. Unusual Volume Strip */}
      {data.unusual_volume.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">
            Unusual ETF Volume Today
          </h2>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {data.unusual_volume.map((u) => {
              const isUp = (u.change_1d_pct ?? 0) >= 0;
              return (
                <Link
                  key={u.symbol}
                  href={`/ticker/${encodeURIComponent(u.symbol)}`}
                  className="panel p-2.5 hover:border-border-strong transition-colors space-y-1"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono text-xs font-semibold text-ink truncate">
                      {u.symbol}
                    </span>
                    <span className="num text-[10px] font-semibold px-1.5 py-0.2 rounded bg-surface-2 border border-border text-ink">
                      {formatRelVol(u.rel_volume)}
                    </span>
                  </div>
                  <div className="text-[10px] text-muted truncate">{u.etf_category || "ETF"}</div>
                  <div className="flex items-baseline justify-between pt-0.5">
                    <span className="num text-xs font-medium text-ink">{formatINR(u.price)}</span>
                    <span
                      className="num text-[11px] font-semibold"
                      style={{ color: isUp ? "var(--gain)" : "var(--loss)" }}
                    >
                      {formatPct(u.change_1d_pct)}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. Filter & Table Controls */}
      <div className="panel p-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setParam({ category: null })}
            className={clsx(
              "px-2.5 py-1 rounded border text-xs shrink-0",
              !category
                ? "border-accent bg-surface-2 text-ink font-semibold"
                : "border-border text-muted hover:text-ink"
            )}
          >
            All Categories
          </button>
          {data.categories.map((c) => (
            <button
              key={c.category}
              type="button"
              onClick={() => setParam({ category: c.category })}
              className={clsx(
                "px-2.5 py-1 rounded border text-xs shrink-0",
                category === c.category
                  ? "border-accent bg-surface-2 text-ink font-semibold"
                  : "border-border text-muted hover:text-ink"
              )}
            >
              {c.category}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded border border-border bg-bg flex-1 sm:w-48">
            <Search className="w-3.5 h-3.5 text-muted shrink-0" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter ETFs…"
              className="w-full bg-transparent text-xs text-ink placeholder:text-muted outline-none"
            />
          </div>

          <select
            value={sortBy}
            onChange={(e) => setParam({ sort_by: e.target.value })}
            className="px-2 py-1 rounded border border-border bg-bg text-xs text-ink outline-none"
          >
            {SORT_COLS.map((s) => (
              <option key={s.id} value={s.id}>
                Sort: {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 4. ETF Directory Table */}
      <div className="panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-border bg-surface-2 text-muted text-[11px]">
                <th className="px-2.5 py-2 text-center font-semibold w-10">Cmp</th>
                <th className="sticky left-0 z-10 bg-surface-2 text-left px-3 py-2 font-semibold min-w-[180px]">
                  ETF
                </th>
                <th className="px-2.5 py-2 text-left font-semibold">Category</th>
                <th className="px-2.5 py-2 text-right font-semibold">Price</th>
                <SortHeader col="change_1d_pct" label="1D %" />
                <th className="px-2.5 py-2 text-right font-semibold">1M %</th>
                <th className="px-2.5 py-2 text-right font-semibold">3M %</th>
                <SortHeader col="change_ytd_pct" label="YTD %" />
                <SortHeader col="change_1y_pct" label="1Y %" />
                <th className="px-2.5 py-2 text-right font-semibold">5Y %</th>
                <SortHeader col="expense_ratio" label="Expense" />
                <SortHeader col="rel_volume" label="Rel Vol" />
                <th className="px-2.5 py-2 text-right font-semibold">Turnover</th>
                <th className="px-2.5 py-2 text-right font-semibold">30D</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {filteredItems.map((etf: ETFItem) => {
                const checked = selectedCompare.includes(etf.symbol);
                return (
                  <tr key={etf.symbol} className="hover:bg-surface-2/40">
                    <td className="px-2.5 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCompareSymbol(etf.symbol)}
                        aria-label={`Select ${etf.symbol} to compare`}
                        className="accent-[var(--accent)] cursor-pointer"
                      />
                    </td>
                    <td className="sticky left-0 z-10 bg-surface px-3 py-2 border-r border-border/50 max-w-[220px]">
                      <TickerBadge symbol={etf.symbol} />
                      <div className="text-[10px] text-muted truncate pl-5">{etf.name}</div>
                    </td>
                    <td className="px-2.5 py-2 whitespace-nowrap">
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-2 border border-border text-muted">
                        {etf.etf_category || "ETF"}
                      </span>
                    </td>
                    <td className="num px-2.5 py-2 text-right font-medium text-ink whitespace-nowrap">
                      {formatINR(etf.price)}
                    </td>
                    {[
                      etf.change_1d_pct,
                      etf.change_1m_pct,
                      etf.change_3m_pct,
                      etf.change_ytd_pct,
                      etf.change_1y_pct,
                      etf.change_5y_pct,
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
                    <td className="num px-2.5 py-2 text-right text-muted">
                      {etf.expense_ratio != null ? `${etf.expense_ratio.toFixed(2)}%` : "—"}
                    </td>
                    <td className="num px-2.5 py-2 text-right text-ink">
                      {formatRelVol(etf.rel_volume)}
                    </td>
                    <td className="num px-2.5 py-2 text-right text-muted whitespace-nowrap">
                      {formatCr(etf.turnover_cr)}
                    </td>
                    <td className="px-2.5 py-1.5 text-right">
                      <Sparkline
                        data={etf.sparkline_30d}
                        changePct={etf.change_1d_pct}
                        width={58}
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

      {/* Floating Compare Selected Bar */}
      {selectedCompare.length >= 2 && (
        <div className="fixed bottom-16 lg:bottom-5 left-1/2 -translate-x-1/2 z-40 panel border-border-strong px-4 py-2.5 flex items-center gap-3 shadow-md">
          <span className="text-xs font-medium text-ink num">
            Selected ({selectedCompare.length}): {selectedCompare.join(", ")}
          </span>
          <Link
            href={`/compare?symbols=${encodeURIComponent(selectedCompare.join(","))}`}
            className="inline-flex items-center gap-1 px-3 py-1 rounded bg-accent text-white text-xs font-medium"
          >
            Compare selected <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}
    </div>
  );
}

export default function ETFsPage() {
  return (
    <Suspense fallback={<div className="h-96 panel animate-pulse bg-surface-2" />}>
      <ETFsContent />
    </Suspense>
  );
}
