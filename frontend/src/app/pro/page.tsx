"use client";

import { useState } from "react";
import { Check, Clock, Sparkles } from "lucide-react";
import { marketsApi } from "@/lib/api";

export default function ProPage() {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [joinedCount, setJoinedCount] = useState<number | null>(null);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await marketsApi.proWaitlist(email.trim());
      setDone(true);
      setJoinedCount(res.count ?? null);
    } catch (err: any) {
      setError(err?.response?.data?.detail || "Please enter a valid email address");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6 mt-2">
      {/* Hero */}
      <section className="panel p-5 sm:p-8 space-y-4">
        <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-surface-2 border border-border text-muted">
          <Sparkles className="w-3.5 h-3.5 text-accent" /> Coming Soon
        </div>
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-ink">MarketPulse Pro</h1>
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="num text-xl font-bold text-ink">₹299 / month</span>
            <span className="text-xs text-muted">planned launch price · free core remains free forever</span>
          </div>
          <p className="text-sm text-muted max-w-xl leading-relaxed">
            Coming soon — Pro is not available to purchase yet. Join the founding list — no card, no charge.
          </p>
        </div>

        {done ? (
          <div className="p-3 rounded border border-gain/40 bg-surface-2 text-xs flex items-center gap-2 text-ink">
            <Check className="w-4 h-4 text-gain shrink-0" />
            <span>
              You&apos;re on the founding list ({email}).
              {joinedCount != null && ` ${joinedCount} founding member${joinedCount === 1 ? "" : "s"} registered.`}
            </span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2 max-w-md pt-1">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="flex-1 px-3 py-2 rounded border border-border bg-bg text-sm text-ink outline-none focus:border-accent"
            />
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded bg-accent text-white text-xs font-semibold hover:opacity-95 disabled:opacity-50 shrink-0"
            >
              {submitting ? "Joining…" : "Join Founding List"}
            </button>
          </form>
        )}
        {error && (
          <p className="text-xs" style={{ color: "var(--loss)" }}>
            {error}
          </p>
        )}
      </section>

      {/* 2-Section Honest Roadmap */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="panel p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-semibold text-ink border-b border-border pb-2">
            Built around what MarketPulse already does well
          </h2>
          <ul className="space-y-2.5 text-xs">
            {[
              {
                title: "Smart Multi-Condition Alerts",
                desc: "Unlimited composite RSI + MACD + Volume + 52W rules routed straight to Telegram & SSE.",
              },
              {
                title: "Saved Screener Digests",
                desc: "Morning & EOD Telegram/email digests for your custom Nifty 500 screens.",
              },
              {
                title: "Deep MTF & Sector Flows",
                desc: "1-year NSE MTF crowding history, multi-day sigma streaks, and sector rotation exports.",
              },
            ].map((item) => (
              <li key={item.title} className="flex items-start gap-2">
                <Check className="w-3.5 h-3.5 text-gain mt-0.5 shrink-0" />
                <div>
                  <div className="font-medium text-ink">{item.title}</div>
                  <div className="text-muted mt-0.5">{item.desc}</div>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-semibold text-ink border-b border-border pb-2">
            What is still being evaluated
          </h2>
          <ul className="space-y-2.5 text-xs">
            {[
              {
                title: "Live NSE WebSocket Ticks",
                desc: "Authorized exchange-licensed tick feeds when volume justifies data licensing costs.",
              },
              {
                title: "F&O Options Chain & OI PCR",
                desc: "Nifty / BankNifty expiry max-pain, put-call ratios, and IV skew heatmaps.",
              },
              {
                title: "BSE MTF Merge",
                desc: "Combining daily BSE MTF disclosures alongside NSE into a single unified India margin book.",
              },
            ].map((item) => (
              <li key={item.title} className="flex items-start gap-2">
                <Clock className="w-3.5 h-3.5 text-muted mt-0.5 shrink-0" />
                <div>
                  <div className="font-medium text-ink">{item.title}</div>
                  <div className="text-muted mt-0.5">{item.desc}</div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
