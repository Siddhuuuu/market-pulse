"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { tickersApi } from "@/lib/api";
import { TickerSearchItem } from "@/types/market";
import { formatPct, formatPriceByAsset } from "@/lib/format";
import { Sparkline } from "@/components/charts/Sparkline";
import { clsx } from "clsx";

const QUICK_STARTERS = [
  { symbol: "NIFTY50", name: "Nifty 50 Index", asset_type: "INDEX" },
  { symbol: "RELIANCE", name: "Reliance Industries Ltd.", asset_type: "EQUITY" },
  { symbol: "TCS", name: "Tata Consultancy Services", asset_type: "EQUITY" },
  { symbol: "HDFCBANK", name: "HDFC Bank Ltd.", asset_type: "EQUITY" },
  { symbol: "NIFTYBEES", name: "Nippon India Nifty 50 BeES", asset_type: "ETF" },
  { symbol: "GOLDBEES", name: "Nippon India Gold BeES", asset_type: "ETF" },
];

interface CommandSearchProps {
  open: boolean;
  onClose: () => void;
}

export function CommandSearch({ open, onClose }: CommandSearchProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TickerSearchItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery("");
      setResults([]);
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const term = query.trim();
    if (!term) {
      setResults([]);
      setLoading(false);
      return;
    }

    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const data = await tickersApi.search(term, 12);
        setResults(data);
        setSelectedIdx(0);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 180);

    return () => clearTimeout(timer);
  }, [query, open]);

  if (!open) return null;

  const listToNav = query.trim() ? results : QUICK_STARTERS;

  const goTo = (symbol: string) => {
    onClose();
    router.push(`/ticker/${encodeURIComponent(symbol)}`);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIdx((i) => Math.min(i + 1, Math.max(0, listToNav.length - 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIdx((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter" && listToNav[selectedIdx]) {
      e.preventDefault();
      goTo(listToNav[selectedIdx].symbol);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 pt-16 px-3"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-surface border border-border-strong rounded-md overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2.5 px-3.5 py-2.5 border-b border-border">
          <Search className="w-4 h-4 text-muted shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search NSE stocks, indices, ETFs — RELIANCE, TCS, NIFTY50…"
            className="flex-1 bg-transparent text-sm text-ink placeholder:text-muted outline-none"
          />
          {loading && (
            <span className="text-[11px] text-muted num">Searching…</span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-muted hover:text-ink rounded"
            aria-label="Close search"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto divide-y divide-border/60">
          {!query.trim() ? (
            <div className="p-2">
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
                Quick Jump
              </div>
              {QUICK_STARTERS.map((item, idx) => (
                <button
                  key={item.symbol}
                  type="button"
                  onClick={() => goTo(item.symbol)}
                  className={clsx(
                    "w-full flex items-center justify-between px-2.5 py-2 rounded text-left transition-colors",
                    idx === selectedIdx ? "bg-surface-2" : "hover:bg-surface-2"
                  )}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono font-semibold text-xs text-ink w-24 shrink-0">
                      {item.symbol}
                    </span>
                    <span className="text-xs text-muted truncate">{item.name}</span>
                  </div>
                  <span className="text-[10px] uppercase tracking-wider text-muted px-1.5 py-0.5 rounded bg-surface-2 border border-border">
                    {item.asset_type}
                  </span>
                </button>
              ))}
            </div>
          ) : results.length > 0 ? (
            results.map((r, idx) => (
              <button
                key={r.symbol}
                type="button"
                onClick={() => goTo(r.symbol)}
                className={clsx(
                  "w-full flex items-center justify-between gap-3 px-3.5 py-2 text-left transition-colors",
                  idx === selectedIdx ? "bg-surface-2" : "hover:bg-surface-2"
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-xs text-ink">
                      {r.symbol}
                    </span>
                    <span className="text-[10px] text-muted px-1 py-0.2 bg-surface-2 border border-border rounded">
                      {r.asset_type}
                    </span>
                  </div>
                  <div className="text-xs text-muted truncate">{r.name}</div>
                </div>
                <Sparkline
                  data={r.sparkline_30d}
                  changePct={r.change_1d_pct}
                  width={56}
                  height={20}
                  className="hidden sm:block shrink-0"
                />
                <div className="text-right shrink-0 w-20">
                  <div className="num text-xs font-medium text-ink">
                    {formatPriceByAsset(r.price, r.symbol, r.asset_type)}
                  </div>
                  <div
                    className="num text-[11px] font-medium"
                    style={{
                      color:
                        r.change_1d_pct == null
                          ? "var(--muted)"
                          : r.change_1d_pct >= 0
                          ? "var(--gain)"
                          : "var(--loss)",
                    }}
                  >
                    {formatPct(r.change_1d_pct)}
                  </div>
                </div>
              </button>
            ))
          ) : !loading ? (
            <div className="px-4 py-8 text-center text-xs text-muted">
              No matching Indian instruments for &ldquo;{query}&rdquo;
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
