"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { authApi } from "@/lib/api";
import { useAuthStore, useUIStore } from "@/store";

export default function LoginPage() {
  const router = useRouter();
  const { setTokens, setUser } = useAuthStore();
  const { addToast } = useUIStore();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { data } = await authApi.login(email, password);
      setTokens(data.access_token, data.refresh_token);
      const { data: me } = await authApi.me();
      setUser(me);
      router.push("/dashboard");
    } catch (err: any) {
      addToast({
        message: err?.response?.data?.detail || "Invalid email or password",
        type: "error",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-bg flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        {/* Logo */}
        <div className="flex items-center justify-center gap-2.5 mb-8">
          <div className="w-8 h-8 bg-accent-blue rounded flex items-center justify-center">
            <span className="text-white font-bold text-sm">MP</span>
          </div>
          <span className="font-bold text-base text-text-primary">MarketPulse</span>
        </div>

        <div className="card">
          <h1 className="text-lg font-semibold mb-1">Sign in</h1>
          <p className="text-xs text-text-muted mb-6">Market intelligence, waiting for you</p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="text-xs text-text-muted block mb-1.5">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoFocus
                className="w-full bg-surface-high border border-border rounded px-3 py-2.5 text-sm text-text-primary placeholder:text-text-muted outline-none focus:border-accent-blue transition-colors"
                placeholder="you@example.com"
              />
            </div>
            <div>
              <label className="text-xs text-text-muted block mb-1.5">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full bg-surface-high border border-border rounded px-3 py-2.5 text-sm text-text-primary placeholder:text-text-muted outline-none focus:border-accent-blue transition-colors"
                placeholder="••••••••"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 bg-accent-blue text-white text-sm font-medium rounded hover:bg-accent-blue/90 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {loading ? (
                <>
                  <div className="w-3.5 h-3.5 border border-white border-t-transparent rounded-full animate-spin" />
                  Signing in…
                </>
              ) : (
                "Sign in"
              )}
            </button>
          </form>

          <p className="text-center text-xs text-text-muted mt-4">
            No account?{" "}
            <Link href="/auth/register" className="text-accent-blue hover:underline">
              Create one
            </Link>
          </p>
        </div>

        <p className="text-center text-2xs text-text-muted mt-6">
          Provider-agnostic market data · Telegram alerts · Backtesting
        </p>
      </div>
    </div>
  );
}
