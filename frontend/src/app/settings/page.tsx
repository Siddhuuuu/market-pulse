"use client";

import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { authApi, systemApi } from "@/lib/api";
import { useAuthStore, useUIStore } from "@/store";
import { ProviderStatus } from "@/types";
import { clsx } from "clsx";

export default function SettingsPage() {
  const { user, setUser, logout } = useAuthStore();
  const { addToast } = useUIStore();
  const queryClient = useQueryClient();

  // Fetch current user
  const { data: me } = useQuery({
    queryKey: ["me"],
    queryFn: () => authApi.me().then((r) => r.data),
    initialData: user,
  });

  useEffect(() => {
    if (me) setUser(me);
  }, [me]);

  const { data: providerData } = useQuery({
    queryKey: ["provider-status"],
    queryFn: () => systemApi.providerStatus().then((r) => r.data),
    refetchInterval: 10000,
  });

  const { data: schedulerStats } = useQuery({
    queryKey: ["scheduler-stats"],
    queryFn: () => systemApi.schedulerStats().then((r) => r.data),
    refetchInterval: 30000,
  });

  const providers: ProviderStatus[] = providerData?.providers ?? [];

  // Telegram
  const [chatId, setChatId] = useState("");
  const [showTgSetup, setShowTgSetup] = useState(false);

  const linkTelegramMutation = useMutation({
    mutationFn: () => authApi.linkTelegram(chatId),
    onSuccess: () => {
      addToast({ message: "Telegram connected! Check your chat for a test message.", type: "success" });
      queryClient.invalidateQueries({ queryKey: ["me"] });
      setShowTgSetup(false);
    },
    onError: (err: any) => {
      addToast({ message: err?.response?.data?.detail || "Couldn't connect Telegram", type: "error" });
    },
  });

  const unlinkTelegramMutation = useMutation({
    mutationFn: () => authApi.unlinkTelegram(),
    onSuccess: () => {
      addToast({ message: "Telegram disconnected", type: "info" });
      queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });

  return (
    <div className="max-w-2xl space-y-8">
      <h1 className="text-xl font-bold">Settings</h1>

      {/* Telegram */}
      <section className="space-y-3">
        <h2 className="text-xs font-semibold text-text-muted uppercase tracking-wider">Telegram</h2>
        <div className="card space-y-4">
          {me?.telegram_chat_id ? (
            <>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="w-2 h-2 rounded-full bg-accent-green" />
                  <span className="text-sm text-text-primary">Connected</span>
                  <span className="text-xs text-text-muted">Chat ID: {me.telegram_chat_id}</span>
                </div>
                <button
                  onClick={() => unlinkTelegramMutation.mutate()}
                  className="text-xs text-accent-red hover:underline"
                >
                  Disconnect
                </button>
              </div>
              <p className="text-xs text-text-muted">
                Alert signals will be delivered to your Telegram within 3 seconds of detection.
              </p>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2.5">
                <span className="w-2 h-2 rounded-full bg-text-muted" />
                <span className="text-sm text-text-secondary">Not connected</span>
              </div>
              {!showTgSetup ? (
                <button
                  onClick={() => setShowTgSetup(true)}
                  className="px-4 py-2 border border-border rounded text-sm text-text-secondary hover:text-text-primary hover:border-accent-blue transition-colors"
                >
                  Connect Telegram
                </button>
              ) : (
                <div className="space-y-3">
                  <ol className="text-xs text-text-secondary space-y-1.5 list-decimal list-inside">
                    <li>Search for your MarketPulse bot in Telegram</li>
                    <li>Send it the <code className="price bg-surface-high px-1 rounded">/start</code> command</li>
                    <li>Copy your Chat ID from the reply</li>
                    <li>Paste it below and click Verify</li>
                  </ol>
                  <div className="flex items-center gap-2">
                    <input
                      value={chatId}
                      onChange={(e) => setChatId(e.target.value)}
                      placeholder="Your Telegram Chat ID…"
                      className="flex-1 bg-surface-high border border-border rounded px-3 py-2 text-sm price text-text-primary placeholder:text-text-muted outline-none focus:border-accent-blue"
                    />
                    <button
                      onClick={() => linkTelegramMutation.mutate()}
                      disabled={!chatId || linkTelegramMutation.isPending}
                      className="px-4 py-2 bg-accent-blue text-white text-sm rounded hover:bg-accent-blue/90 transition-colors disabled:opacity-50"
                    >
                      {linkTelegramMutation.isPending ? "Verifying…" : "Verify"}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* Provider Health — the resume goldmine */}
      <section className="space-y-3">
        <h2 className="text-xs font-semibold text-text-muted uppercase tracking-wider">Data Providers</h2>
        <div className="card p-0 overflow-hidden">
          {providers.length === 0 ? (
            <div className="px-5 py-4 text-xs text-text-muted">Loading provider status…</div>
          ) : (
            providers.map((provider, i) => (
              <div
                key={provider.provider}
                className={clsx(
                  "flex items-center gap-4 px-5 py-3.5",
                  i < providers.length - 1 && "border-b border-border"
                )}
              >
                <span className="text-text-muted text-xs w-4">{i + 1}.</span>
                <span className="text-sm font-medium text-text-primary w-36">
                  {PROVIDER_LABELS[provider.provider] ?? provider.provider}
                </span>
                <ProviderStatusDot status={provider.status} />
                <div className="ml-auto flex items-center gap-3">
                  {provider.capacity > 0 && (
                    <div className="flex items-center gap-2">
                      <div className="w-20 h-1 bg-surface-high rounded-full overflow-hidden">
                        <div
                          className="h-full bg-accent-blue rounded-full transition-all"
                          style={{ width: `${Math.min(100, (provider.remaining / provider.capacity) * 100)}%` }}
                        />
                      </div>
                      <span className="price text-2xs text-text-muted">
                        {Math.round(provider.remaining)}/{provider.capacity}
                      </span>
                    </div>
                  )}
                  {provider.provider === "yfinance" && (
                    <span className="text-2xs text-text-muted">Unlimited (scraper)</span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {schedulerStats && (
          <div className="card text-xs text-text-muted space-y-1">
            <div className="flex items-center justify-between">
              <span>Tickers tracked</span>
              <span className="price text-text-secondary">{schedulerStats.total_tracked}</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Hot (≥ 10 watchers, 12s refresh)</span>
              <span className="price text-text-secondary">{schedulerStats.hot_tickers}</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Cold (60-120s refresh)</span>
              <span className="price text-text-secondary">{schedulerStats.cold_tickers}</span>
            </div>
          </div>
        )}
      </section>

      {/* Account */}
      <section className="space-y-3">
        <h2 className="text-xs font-semibold text-text-muted uppercase tracking-wider">Account</h2>
        <div className="card space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm">{me?.email}</p>
              <p className="text-2xs text-text-muted mt-0.5">Account email</p>
            </div>
          </div>
          <div className="divider" />
          <button
            onClick={logout}
            className="text-sm text-accent-red hover:underline"
          >
            Sign out
          </button>
        </div>
      </section>
    </div>
  );
}

const PROVIDER_LABELS: Record<string, string> = {
  alpha_vantage: "Alpha Vantage",
  twelve_data: "Twelve Data",
  yfinance: "yfinance",
  massive: "Massive.com",
};

function ProviderStatusDot({ status }: { status: string }) {
  const map: Record<string, { color: string; label: string }> = {
    active: { color: "bg-accent-green", label: "Active" },
    exhausted: { color: "bg-accent-red", label: "Exhausted" },
    no_key: { color: "bg-text-muted", label: "No API key" },
    standby: { color: "bg-accent-amber", label: "Standby" },
  };
  const { color, label } = map[status] ?? { color: "bg-text-muted", label: status };
  return (
    <span className="flex items-center gap-1.5">
      <span className={clsx("w-1.5 h-1.5 rounded-full", color)} />
      <span className="text-2xs text-text-muted">{label}</span>
    </span>
  );
}
