"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { marketsApi } from "@/lib/api";
import { MoverItem, MoversTimeframe } from "@/types/market";
import { formatCr, formatINR, formatPct, formatRelVol } from "@/lib/format";
import { Sparkline } from "@/components/charts/Sparkline";
import { TickerBadge } from "@/components/charts/TickerBadge";
import { clsx } from "clsx";

const TIMEFRAMES: { id: MoversTimeframe; label: string }[] = [
  { id: "1d", label: "1D" },
  { id: "5d", label: "5D" },
  { id: "1m", label: "1M" },
  { id: "ytd", label: "YTD" },
  { id: "1y", label: "1Y" },
];

function MoverCard({ item, rank }: { item: MoverItem; rank: number }) {
  const isUp = (item.change_pct ?? 0) >= 0;
  return (
    <div className="panel p-3 flex flex-col justify-between gap-2 hover:border-border-strong transition-colors">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="num text-[10px] text-muted">#{rank}</span>
            <TickerBadge symbol={item.symbol} />
          </div>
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
            color: isUp ? "var(--gain)" : "var(--loss)",
            backgroundColor: isUp ? "var(--gain-soft)" : "var(--loss-soft)",
          }}
        >
          {formatPct(item.change_pct)}
        </span>
      </div>

      <div className="flex items-end justify-between gap-2 pt-1">
        <div>
          <div className="num text-sm font-semibold text-ink">{formatINR(item.price)}</div>
          <div className="text-[10px] text-muted truncate max-w-[140px]">
            {item.sector || "NSE Equity"}
          </div>
        </div>
        <Sparkline data={item.sparkline_30d} changePct={item.change_pct} width={88} height={28} />
      </div>

      <div className="flex items-center justify-between text-[10px] text-muted num border-t border-border/60 pt-1.5">
        <span>
          {item.market_cap_cr != null
            ? `MCap ${formatCr(item.market_cap_cr)}`
            : `Turn ${formatCr(item.turnover_cr)}`}
        </span>
        <span>RelVol {formatRelVol(item.rel_volume)}</span>
      </div>
    </div>
  );
}

function MoversContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const timeframe = (searchParams.get("timeframe") as MoversTimeframe) || "1d";

  const setTimeframe = (tf: MoversTimeframe) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("timeframe", tf);
    router.replace(`/movers?${params.toString()}`, { scroll: false });
  };

  const { data, isLoading } = useQuery({
    queryKey: ["markets", "movers", timeframe],
    queryFn: () => marketsApi.movers({ timeframe, limit: 24, min_turnover_cr: 5 }),
    refetchInterval: 60000,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-ink">Market Movers</h1>
          <p className="text-xs text-muted">
            Top Nifty 500 gainers, losers, and relative-volume leaders (min ₹5 Cr turnover)
          </p>
        </div>

        <div className="inline-flex items-center rounded border border-border bg-surface p-0.5">
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf.id}
              type="button"
              onClick={() => setTimeframe(tf.id)}
              className={clsx(
                "px-2.5 py-1 text-xs font-mono rounded-sm transition-colors",
                timeframe === tf.id
                  ? "bg-surface-2 text-ink font-semibold border border-border"
                  : "text-muted hover:text-ink"
              )}
            >
              {tf.label}
            </button>
          ))}
        </div>
      </div>

      {isLoading || !data ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {Array.from({ length: 9 }).map((_, idx) => (
            <div key={idx} className="h-32 panel animate-pulse bg-surface-2" />
          ))}
        </div>
      ) : (
        <>
          <section className="space-y-2.5">
            <h2 className="text-sm font-semibold text-ink">
              Top Gainers ({timeframe.toUpperCase()})
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {data.gainers.map((item, idx) => (
                <MoverCard key={item.symbol} item={item} rank={idx + 1} />
              ))}
            </div>
          </section>

          <section className="space-y-2.5">
            <h2 className="text-sm font-semibold text-ink">
              Top Losers ({timeframe.toUpperCase()})
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {data.losers.map((item, idx) => (
                <MoverCard key={item.symbol} item={item} rank={idx + 1} />
              ))}
            </div>
          </section>

          <section className="space-y-2.5">
            <h2 className="text-sm font-semibold text-ink">
              Unusual Volume Leaders
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {data.volume_leaders.map((item, idx) => (
                <MoverCard key={item.symbol} item={item} rank={idx + 1} />
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

export default function MoversPage() {
  return (
    <Suspense fallback={<div className="h-96 panel animate-pulse bg-surface-2" />}>
      <MoversContent />
    </Suspense>
  );
}
