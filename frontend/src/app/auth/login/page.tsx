"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, Lock } from "lucide-react";
import { authApi } from "@/lib/api";
import { useAuthStore } from "@/store";

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextUrl = searchParams.get("next") || "/watchlists";

  const { setTokens, setUser } = useAuthStore();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { data } = await authApi.login(email.trim(), password);
      setTokens(data.access_token, data.refresh_token);
      const me = await authApi.me();
      setUser(me);
      router.replace(nextUrl.startsWith("/") ? nextUrl : "/watchlists");
    } catch (err: any) {
      setError(err?.response?.data?.detail || "Invalid email or password");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto mt-6 space-y-4">
      <div className="panel p-5 sm:p-6 space-y-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-muted">
            <Lock className="w-3.5 h-3.5 text-accent" /> MarketPulse Account
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Sign in</h1>
          <p className="text-xs text-muted">
            Markets, Heatmap, Screener, ETFs, Compare &amp; MTF remain free without login.
          </p>
        </div>

        {error && (
          <div className="px-3 py-2 rounded border border-loss/40 bg-surface-2 text-xs font-medium" style={{ color: "var(--loss)" }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-ink">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full px-3 py-2 rounded border border-border bg-bg text-sm text-ink outline-none focus:border-accent"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-ink">Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3 py-2 rounded border border-border bg-bg text-sm text-ink outline-none focus:border-accent"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2 rounded bg-accent text-white text-xs font-semibold hover:opacity-95 disabled:opacity-50"
          >
            {loading ? "Signing in…" : "Sign in"}
          </button>
        </form>

        <div className="pt-2 border-t border-border text-xs text-muted flex items-center justify-between">
          <span>New to MarketPulse?</span>
          <Link
            href={`/auth/register${nextUrl !== "/watchlists" ? `?next=${encodeURIComponent(nextUrl)}` : ""}`}
            className="text-accent font-medium hover:underline"
          >
            Create free account →
          </Link>
        </div>
      </div>

      <div className="panel p-4 space-y-2 text-xs">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
          What a Free Account Unlocks
        </div>
        {[
          "Cloud-synced watchlists across mobile & desktop",
          "Custom composite technical alerts + instant Telegram pings",
          "Quantitative strategy backtester benchmarked against NIFTY 50",
        ].map((perk) => (
          <div key={perk} className="flex items-center gap-2 text-ink">
            <Check className="w-3.5 h-3.5 text-gain shrink-0" />
            <span>{perk}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="h-80 max-w-md mx-auto mt-6 panel animate-pulse bg-surface-2" />}>
      <LoginContent />
    </Suspense>
  );
}
