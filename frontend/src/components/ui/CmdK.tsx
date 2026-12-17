"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useUIStore } from "@/store";
import { watchlistApi } from "@/lib/api";
import { TickerSearchResult } from "@/types";
import { clsx } from "clsx";

export function CmdKModal() {
  const { cmdKOpen, setCmdKOpen } = useUIStore();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TickerSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setCmdKOpen(!cmdKOpen);
      }
      if (e.key === "Escape") setCmdKOpen(false);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [cmdKOpen, setCmdKOpen]);

  useEffect(() => {
    if (cmdKOpen) {
      setTimeout(() => inputRef.current?.focus(), 50);
      setQuery("");
      setResults([]);
    }
  }, [cmdKOpen]);

  const search = useCallback(async (q: string) => {
    if (q.length < 1) { setResults([]); return; }
    setLoading(true);
    try {
      const { data } = await watchlistApi.search(q);
      setResults(data.slice(0, 8));
      setSelected(0);
    } catch {
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => search(query), 250);
    return () => clearTimeout(t);
  }, [query, search]);

  const handleSelect = (symbol: string) => {
    router.push(`/ticker/${symbol}`);
    setCmdKOpen(false);
  };

  const handleKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setSelected(Math.min(selected + 1, results.length - 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setSelected(Math.max(selected - 1, 0)); }
    if (e.key === "Enter" && results[selected]) handleSelect(results[selected].symbol);
  };

  if (!cmdKOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-start justify-center pt-[20vh]"
      onClick={() => setCmdKOpen(false)}
    >
      <div
        className="w-full max-w-lg bg-surface border border-border rounded-lg shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-border">
          <svg className="w-4 h-4 text-text-muted shrink-0" viewBox="0 0 16 16" fill="none">
            <circle cx="6.5" cy="6.5" r="4.5" stroke="currentColor" strokeWidth="1.5" />
            <path d="M10 10l4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKey}
            placeholder="Search tickers — AAPL, Tesla, BTC..."
            className="flex-1 bg-transparent text-sm text-text-primary placeholder:text-text-muted outline-none"
          />
          {loading && (
            <div className="w-3 h-3 border border-text-muted border-t-transparent rounded-full animate-spin" />
          )}
          <kbd className="text-2xs text-text-muted border border-border rounded px-1.5 py-0.5 font-mono">
            ESC
          </kbd>
        </div>

        {results.length > 0 && (
          <ul className="py-1 max-h-64 overflow-y-auto">
            {results.map((r, i) => (
              <li
                key={r.symbol}
                onClick={() => handleSelect(r.symbol)}
                className={clsx(
                  "flex items-center gap-3 px-4 py-2.5 cursor-pointer transition-colors",
                  i === selected ? "bg-surface-high" : "hover:bg-surface-high"
                )}
              >
                <span className="price font-semibold text-sm text-text-primary w-16 shrink-0">
                  {r.symbol}
                </span>
                <span className="text-sm text-text-secondary truncate">{r.name}</span>
                <span className="ml-auto text-2xs text-text-muted shrink-0">{r.exchange}</span>
              </li>
            ))}
          </ul>
        )}

        {query.length > 0 && results.length === 0 && !loading && (
          <div className="px-4 py-6 text-center text-sm text-text-muted">
            No tickers found for &ldquo;{query}&rdquo;
          </div>
        )}

        {query.length === 0 && (
          <div className="px-4 py-3 text-2xs text-text-muted">
            Type a ticker symbol or company name
          </div>
        )}
      </div>
    </div>
  );
}
