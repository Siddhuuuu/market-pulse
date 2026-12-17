"use client";

import Link from "next/link";
import { Star } from "lucide-react";
import { useWatchlistStore } from "@/store";
import { clsx } from "clsx";

interface TickerBadgeProps {
  symbol: string;
  showStar?: boolean;
  className?: string;
}

export function TickerBadge({ symbol, showStar = true, className }: TickerBadgeProps) {
  const clean = symbol.toUpperCase();
  const isWatched = useWatchlistStore((s) => s.symbols.includes(clean));
  const toggleSymbol = useWatchlistStore((s) => s.toggleSymbol);

  return (
    <span className={clsx("inline-flex items-center gap-1.5", className)}>
      {showStar && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleSymbol(clean);
          }}
          title={isWatched ? `Remove ${clean} from Watchlist` : `Add ${clean} to Watchlist`}
          className="text-muted hover:text-ink transition-colors"
        >
          <Star
            className="w-3.5 h-3.5"
            fill={isWatched ? "currentColor" : "none"}
            style={isWatched ? { color: "#d97706" } : undefined}
          />
        </button>
      )}
      <Link
        href={`/ticker/${encodeURIComponent(clean)}`}
        className="font-mono font-semibold text-ink hover:text-accent transition-colors tracking-tight"
      >
        {clean}
      </Link>
    </span>
  );
}
