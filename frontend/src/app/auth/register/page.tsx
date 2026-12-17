"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { authApi } from "@/lib/api";
import { useAuthStore, useUIStore } from "@/store";

export default function RegisterPage() {
  const router = useRouter();
  const { setTokens, setUser } = useAuthStore();
  const { addToast } = useUIStore();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      addToast({ message: "Password must be at least 8 characters", type: "warning" });
      return;
    }
    setLoading(true);
    try {
      const { data } = await authApi.register(email, password);
      setTokens(data.access_token, data.refresh_token);
      const { data: me } = await authApi.me();
      setUser(me);
      router.push("/dashboard");
    } catch (err: any) {
      addToast({
        message: err?.response?.data?.detail || "Registration failed",
        type: "error",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-bg flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="flex items-center justify-center gap-2.5 mb-8">
          <div className="w-8 h-8 bg-accent-blue rounded flex items-center justify-center">
            <span className="text-white font-bold text-sm">MP</span>
          </div>
          <span className="font-bold text-base text-text-primary">MarketPulse</span>
        </div>

        <div className="card">
          <h1 className="text-lg font-semibold mb-1">Create account</h1>
          <p className="text-xs text-text-muted mb-6">Start tracking markets in minutes</p>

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
                minLength={8}
                className="w-full bg-surface-high border border-border rounded px-3 py-2.5 text-sm text-text-primary placeholder:text-text-muted outline-none focus:border-accent-blue transition-colors"
                placeholder="8+ characters"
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
                  Creating account…
                </>
              ) : (
                "Get started"
              )}
            </button>
          </form>

          <p className="text-center text-xs text-text-muted mt-4">
            Already have an account?{" "}
            <Link href="/auth/login" className="text-accent-blue hover:underline">
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
