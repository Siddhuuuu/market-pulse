"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Bell,
  Check,
  Edit3,
  Lock,
  Radio,
  Search,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { alertsApi, authApi, createSSE, tickersApi } from "@/lib/api";
import { formatINR, formatIST } from "@/lib/format";
import { useAuthStore } from "@/store";
import { AlertLogEntry, AlertRule, TickerSearchItem } from "@/types/market";
import { clsx } from "clsx";

const SIGNAL_OPTIONS: {
  key: keyof Pick<
    AlertRule,
    | "rsi_oversold"
    | "rsi_overbought"
    | "macd_cross"
    | "bb_breakout"
    | "volume_spike"
    | "week_52_hl"
  >;
  label: string;
  hint: string;
}[] = [
  { key: "rsi_oversold", label: "RSI Oversold", hint: "RSI-14 drops below 30" },
  { key: "rsi_overbought", label: "RSI Overbought", hint: "RSI-14 rises above 70" },
  { key: "macd_cross", label: "MACD Crossover", hint: "Bullish / bearish signal cross" },
  { key: "bb_breakout", label: "Bollinger Breakout", hint: "Close outside 20D ± 2σ band" },
  { key: "volume_spike", label: "Volume Spike", hint: "Volume Z-score exceeds 2.0σ" },
  { key: "week_52_hl", label: "52W High / Low", hint: "Breaks 52-week price extreme" },
];

const DEFAULT_FORM: Omit<AlertRule, "id" | "symbol"> = {
  rsi_oversold: true,
  rsi_overbought: false,
  volume_spike: false,
  macd_cross: false,
  bb_breakout: false,
  week_52_hl: false,
  composite_mode: "ANY",
  active: true,
};

function AlertsContent() {
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const initialSymbol = (searchParams.get("symbol") || "RELIANCE").toUpperCase();

  const { accessToken, user, setUser } = useAuthStore();
  const isSignedIn = Boolean(accessToken);

  const [selectedSymbol, setSelectedSymbol] = useState(initialSymbol);
  const [symbolInput, setSymbolInput] = useState(initialSymbol);
  const [searchResults, setSearchResults] = useState<TickerSearchItem[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);

  const [form, setForm] = useState<Omit<AlertRule, "id" | "symbol">>(DEFAULT_FORM);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [telegramChatId, setTelegramChatId] = useState("");
  const [tgMessage, setTgMessage] = useState<string | null>(null);

  const [liveEvents, setLiveEvents] = useState<AlertLogEntry[]>([]);
  const [sseState, setSseState] = useState<"connecting" | "live" | "offline">("offline");

  useEffect(() => {
    const paramSym = searchParams.get("symbol")?.trim().toUpperCase();
    if (paramSym) {
      setSelectedSymbol(paramSym);
      setSymbolInput(paramSym);
    }
  }, [searchParams]);

  // Autocomplete search
  useEffect(() => {
    const q = symbolInput.trim();
    if (!showDropdown || !q) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await tickersApi.search(q, 8);
        setSearchResults(res);
      } catch {
        setSearchResults([]);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [symbolInput, showDropdown]);

  // Active rule for selected symbol
  const { data: currentRule } = useQuery({
    queryKey: ["alert-rule", selectedSymbol],
    queryFn: () => alertsApi.getRule(selectedSymbol),
    enabled: isSignedIn && Boolean(selectedSymbol),
  });

  useEffect(() => {
    if (currentRule) {
      setForm({
        rsi_oversold: currentRule.rsi_oversold,
        rsi_overbought: currentRule.rsi_overbought,
        volume_spike: currentRule.volume_spike,
        macd_cross: currentRule.macd_cross,
        bb_breakout: currentRule.bb_breakout,
        week_52_hl: currentRule.week_52_hl,
        composite_mode: currentRule.composite_mode === "ALL" ? "ALL" : "ANY",
        active: currentRule.active,
      });
    }
  }, [currentRule]);

  const { data: rules = [], isLoading: rulesLoading } = useQuery({
    queryKey: ["alert-rules"],
    queryFn: alertsApi.getRules,
    enabled: isSignedIn,
  });

  const { data: historicalLogs = [], isLoading: logsLoading } = useQuery({
    queryKey: ["alert-log"],
    queryFn: () => alertsApi.getLog(50),
    enabled: isSignedIn,
  });

  // Real-time SSE connection for personal alerts
  useEffect(() => {
    if (!isSignedIn || !accessToken) {
      setSseState("offline");
      return;
    }
    setSseState("connecting");
    const es = createSSE("/stream/alerts", accessToken);

    const onConnected = () => setSseState("live");
    const onAlert = (evt: MessageEvent) => {
      try {
        const data = JSON.parse(evt.data);
        const sym = (data.symbol || "ALERT").toUpperCase();
        const ts = data.timestamp || new Date().toISOString();
        const signals: string[] = Array.isArray(data.signals) ? data.signals : [];
        const entry: AlertLogEntry = {
          id: `sse-${sym}-${ts}`,
          symbol: sym,
          signal_type: signals.join(", ") || "Signal",
          composite: signals.length > 1,
          source: data.source || "sse",
          payload: {
            symbol: sym,
            price: Number(data.price || 0),
            rsi: data.rsi,
            volume_zscore: data.volume_zscore,
            signals,
            timestamp: ts,
          },
          triggered_at: ts,
        };
        setLiveEvents((prev) => {
          const exists = prev.some(
            (e) => e.symbol === entry.symbol && e.triggered_at === entry.triggered_at
          );
          if (exists) return prev;
          return [entry, ...prev].slice(0, 25);
        });
        queryClient.invalidateQueries({ queryKey: ["alert-log"] });
      } catch {
        // Ignore malformed frame
      }
    };

    es.addEventListener("connected", onConnected);
    es.addEventListener("alert", onAlert as EventListener);
    es.onerror = () => {
      setSseState("offline");
    };

    return () => {
      es.removeEventListener("connected", onConnected);
      es.removeEventListener("alert", onAlert as EventListener);
      es.close();
    };
  }, [isSignedIn, accessToken, queryClient]);

  const saveRuleMutation = useMutation({
    mutationFn: () => alertsApi.saveRule(selectedSymbol, form),
    onSuccess: () => {
      setSaveError(null);
      setSaveNotice(`Saved alert rules for ${selectedSymbol}.`);
      queryClient.invalidateQueries({ queryKey: ["alert-rules"] });
      queryClient.invalidateQueries({ queryKey: ["alert-rule", selectedSymbol] });
    },
    onError: (err: any) => {
      setSaveNotice(null);
      setSaveError(err?.response?.data?.detail || "Failed to save rule.");
    },
  });

  const toggleActiveMutation = useMutation({
    mutationFn: (rule: AlertRule) =>
      alertsApi.saveRule(rule.symbol, {
        rsi_oversold: rule.rsi_oversold,
        rsi_overbought: rule.rsi_overbought,
        volume_spike: rule.volume_spike,
        macd_cross: rule.macd_cross,
        bb_breakout: rule.bb_breakout,
        week_52_hl: rule.week_52_hl,
        composite_mode: rule.composite_mode,
        active: !rule.active,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["alert-rules"] });
      queryClient.invalidateQueries({ queryKey: ["alert-rule", selectedSymbol] });
    },
  });

  const deleteRuleMutation = useMutation({
    mutationFn: (sym: string) => alertsApi.deleteRule(sym),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["alert-rules"] });
    },
  });

  const linkTgMutation = useMutation({
    mutationFn: (chatId: string) => authApi.linkTelegram(chatId.trim()),
    onSuccess: async () => {
      setTgMessage("Telegram Chat ID linked.");
      setTelegramChatId("");
      const me = await authApi.me();
      setUser(me);
    },
    onError: (err: any) => {
      setTgMessage(err?.response?.data?.detail || "Failed to link Telegram.");
    },
  });

  const unlinkTgMutation = useMutation({
    mutationFn: () => authApi.unlinkTelegram(),
    onSuccess: async () => {
      setTgMessage("Telegram unlinked.");
      const me = await authApi.me();
      setUser(me);
    },
  });

  const combinedLogs = useMemo(() => {
    const merged = [...liveEvents];
    for (const row of historicalLogs) {
      const dup = merged.some(
        (m) =>
          m.id === row.id ||
          (m.symbol === row.symbol &&
            m.triggered_at.slice(0, 16) === row.triggered_at.slice(0, 16))
      );
      if (!dup) merged.push(row);
    }
    return merged.slice(0, 50);
  }, [liveEvents, historicalLogs]);

  const anySignalEnabled = SIGNAL_OPTIONS.some((s) => form[s.key]);

  if (!isSignedIn) {
    const nextHref = `/auth/login?next=${encodeURIComponent(
      searchParams.get("symbol") ? `/alerts?symbol=${initialSymbol}` : "/alerts"
    )}`;
    return (
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
          <div>
            <div className="text-[11px] font-mono uppercase tracking-wider text-muted">
              Signal Engine
            </div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-ink">
              Technical &amp; Price Alerts
            </h1>
            <p className="text-xs text-muted mt-0.5">
              Real-time RSI, MACD, Bollinger, Volume Spike &amp; 52W breakout alerts delivered in-app and via Telegram.
            </p>
          </div>
          <Link
            href={nextHref}
            className="inline-flex items-center gap-1.5 self-start px-3.5 py-2 rounded text-xs font-medium text-white"
            style={{ backgroundColor: "var(--accent)" }}
          >
            <Lock className="w-3.5 h-3.5" /> Sign in free to create &amp; receive live alerts
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="panel p-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-muted">
              Supported Technical Conditions
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {SIGNAL_OPTIONS.map((sig) => (
                <div key={sig.key} className="p-2.5 rounded border border-border bg-surface-2/50">
                  <div className="text-xs font-medium text-ink">{sig.label}</div>
                  <div className="text-[11px] text-muted mt-0.5">{sig.hint}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="panel p-4 space-y-3 flex flex-col justify-between">
            <div className="space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted">
                Composite Logic &amp; Telegram Delivery
              </div>
              <p className="text-xs text-muted leading-relaxed">
                Combine multiple indicators per stock using{" "}
                <span className="font-mono text-ink">ANY</span> (fast trigger) or{" "}
                <span className="font-mono text-ink">ALL</span> (high-conviction confluence). Triggered events stream live to your browser via SSE and push directly to Telegram.
              </p>
              <div className="p-3 rounded border border-border bg-bg space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-ink">RELIANCE</span>
                  <span className="num text-[11px] text-muted">Example Alert</span>
                </div>
                <div className="text-[11px] text-muted">
                  RSI_OVERSOLD (28.4) + VOLUME_SPIKE (2.3σ) · Triggered at ₹1,264.50
                </div>
              </div>
            </div>
            <Link
              href={nextHref}
              className="w-full text-center py-2 rounded border border-border bg-surface-2 text-xs font-medium text-ink hover:border-border-strong"
            >
              Sign in free to configure alerts →
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-wider text-muted">
            Signal Engine
          </div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-ink">
            Technical &amp; Live Alerts
          </h1>
          <p className="text-xs text-muted mt-0.5">
            Configure indicator alerts per NSE stock or ETF and stream live triggers.
          </p>
        </div>

        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-border bg-surface text-[11px] font-mono">
          <Radio
            className="w-3.5 h-3.5"
            style={{
              color:
                sseState === "live"
                  ? "var(--gain)"
                  : sseState === "connecting"
                  ? "#d97706"
                  : "var(--muted)",
            }}
          />
          <span className="text-ink">
            {sseState === "live" ? "Live SSE" : sseState === "connecting" ? "Connecting SSE" : "Reconnecting"}
          </span>
        </div>
      </div>

      {/* Rule Builder + Telegram */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 panel p-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-ink">Create / Edit Alert Rule</h2>
              <p className="text-[11px] text-muted">Select a ticker and toggle trigger conditions</p>
            </div>

            {/* Symbol picker */}
            <div className="relative w-full sm:w-64">
              <div className="flex items-center gap-2 px-2.5 py-1.5 rounded border border-border bg-bg focus-within:border-accent">
                <Search className="w-3.5 h-3.5 text-muted shrink-0" />
                <input
                  type="text"
                  value={symbolInput}
                  onFocus={() => setShowDropdown(true)}
                  onChange={(e) => {
                    setSymbolInput(e.target.value.toUpperCase());
                    setShowDropdown(true);
                  }}
                  placeholder="Ticker (e.g. RELIANCE)"
                  className="w-full bg-transparent font-mono text-xs text-ink outline-none"
                />
                {symbolInput !== selectedSymbol && symbolInput.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSymbol(symbolInput.trim().toUpperCase());
                      setShowDropdown(false);
                    }}
                    className="text-[11px] text-accent font-medium shrink-0"
                  >
                    Load
                  </button>
                )}
              </div>

              {showDropdown && searchResults.length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-1 z-30 panel shadow-lg max-h-56 overflow-y-auto divide-y divide-border">
                  {searchResults.map((item) => (
                    <button
                      key={item.symbol}
                      type="button"
                      onClick={() => {
                        setSelectedSymbol(item.symbol);
                        setSymbolInput(item.symbol);
                        setShowDropdown(false);
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-surface-2 flex items-center justify-between gap-2"
                    >
                      <span className="font-mono text-xs font-semibold text-ink">{item.symbol}</span>
                      <span className="text-[11px] text-muted truncate">{item.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 6 Condition Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
            {SIGNAL_OPTIONS.map((opt) => {
              const checked = form[opt.key];
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, [opt.key]: !f[opt.key] }))}
                  className={clsx(
                    "p-2.5 rounded border text-left transition-colors",
                    checked
                      ? "border-accent bg-accent-soft"
                      : "border-border bg-bg hover:border-border-strong"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-ink">{opt.label}</span>
                    <span
                      className={clsx(
                        "w-4 h-4 rounded flex items-center justify-center border text-[10px]",
                        checked ? "border-accent text-white" : "border-border-strong text-transparent"
                      )}
                      style={checked ? { backgroundColor: "var(--accent)" } : undefined}
                    >
                      <Check className="w-3 h-3" />
                    </span>
                  </div>
                  <div className="text-[11px] text-muted mt-0.5">{opt.hint}</div>
                </button>
              );
            })}
          </div>

          {/* Composite + Active + Save */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-border">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex rounded border border-border bg-bg p-0.5 text-xs">
                {(["ANY", "ALL"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, composite_mode: mode }))}
                    className={clsx(
                      "px-2.5 py-1 rounded font-mono text-[11px] transition-colors",
                      form.composite_mode === mode
                        ? "bg-surface-2 text-ink font-semibold"
                        : "text-muted hover:text-ink"
                    )}
                  >
                    {mode}
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))}
                  className="accent-blue-600"
                />
                Rule Active
              </label>
            </div>

            <button
              type="button"
              disabled={!anySignalEnabled || saveRuleMutation.isPending}
              onClick={() => saveRuleMutation.mutate()}
              className="px-4 py-1.5 rounded text-xs font-medium text-white disabled:opacity-50"
              style={{ backgroundColor: "var(--accent)" }}
            >
              {saveRuleMutation.isPending ? "Saving..." : `Save Rule (${selectedSymbol})`}
            </button>
          </div>

          {!anySignalEnabled && (
            <div className="text-[11px] text-muted">
              Select at least one signal condition above to save this rule.
            </div>
          )}
          {saveNotice && (
            <div className="text-xs font-medium" style={{ color: "var(--gain)" }}>
              {saveNotice}
            </div>
          )}
          {saveError && (
            <div className="text-xs font-medium" style={{ color: "var(--loss)" }}>
              {saveError}
            </div>
          )}
        </div>

        {/* Telegram Card */}
        <div className="panel p-4 space-y-3 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                <Send className="w-4 h-4 text-accent" /> Telegram Alerts
              </div>
              <span
                className="text-[10px] font-mono px-1.5 py-0.5 rounded"
                style={
                  user?.telegram_chat_id
                    ? { color: "var(--gain)", backgroundColor: "var(--gain-soft)" }
                    : { color: "var(--muted)", backgroundColor: "var(--surface-2)" }
                }
              >
                {user?.telegram_chat_id ? "Linked" : "Not linked"}
              </span>
            </div>

            <ol className="space-y-1.5 text-[11px] text-muted list-decimal list-inside leading-relaxed">
              <li>Open Telegram and message <span className="font-mono text-ink">@userinfobot</span> to copy your numeric Chat ID.</li>
              <li>Start your MarketPulse alert bot so it can deliver messages to you.</li>
              <li>Paste your Chat ID below to route triggered technical alerts instantly.</li>
            </ol>

            {user?.telegram_chat_id ? (
              <div className="p-2.5 rounded border border-border bg-bg space-y-2">
                <div className="text-[11px] text-muted">Connected Chat ID</div>
                <div className="num text-xs font-semibold text-ink">{user.telegram_chat_id}</div>
                <button
                  type="button"
                  onClick={() => unlinkTgMutation.mutate()}
                  disabled={unlinkTgMutation.isPending}
                  className="w-full py-1.5 rounded border border-border text-xs text-muted hover:text-ink"
                >
                  {unlinkTgMutation.isPending ? "Unlinking..." : "Unlink Telegram"}
                </button>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (telegramChatId.trim()) linkTgMutation.mutate(telegramChatId);
                }}
                className="space-y-2"
              >
                <input
                  type="text"
                  value={telegramChatId}
                  onChange={(e) => setTelegramChatId(e.target.value)}
                  placeholder="Enter Telegram Chat ID (e.g. 512349876)"
                  className="w-full px-2.5 py-1.5 rounded border border-border bg-bg font-mono text-xs text-ink outline-none focus:border-accent"
                />
                <button
                  type="submit"
                  disabled={!telegramChatId.trim() || linkTgMutation.isPending}
                  className="w-full py-1.5 rounded border border-border bg-surface-2 text-xs font-medium text-ink hover:border-border-strong disabled:opacity-50"
                >
                  {linkTgMutation.isPending ? "Linking..." : "Link Telegram"}
                </button>
              </form>
            )}
          </div>

          {tgMessage && <div className="text-[11px] text-muted">{tgMessage}</div>}
        </div>
      </div>

      {/* Active Rules + Live Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Active Rules */}
        <div className="panel overflow-hidden">
          <div className="px-4 py-2.5 border-b border-border flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
              <Bell className="w-3.5 h-3.5" /> Active Rules ({rules.length})
            </div>
          </div>

          {rulesLoading ? (
            <div className="p-4 space-y-2">
              <div className="h-9 bg-surface-2 rounded animate-pulse" />
              <div className="h-9 bg-surface-2 rounded animate-pulse" />
            </div>
          ) : rules.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted">
              No rules saved yet. Configure a symbol above and click Save Rule.
            </div>
          ) : (
            <div className="divide-y divide-border">
              {rules.map((rule) => {
                const enabledLabels = SIGNAL_OPTIONS.filter((s) => rule[s.key]).map((s) => s.label);
                return (
                  <div key={rule.id || rule.symbol} className="p-3 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/ticker/${encodeURIComponent(rule.symbol)}`}
                          className="font-mono text-xs font-semibold text-ink hover:text-accent"
                        >
                          {rule.symbol}
                        </Link>
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-surface-2 text-muted">
                          {rule.composite_mode}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleActiveMutation.mutate(rule)}
                          className="font-mono text-[10px] px-1.5 py-0.5 rounded"
                          style={
                            rule.active
                              ? { color: "var(--gain)", backgroundColor: "var(--gain-soft)" }
                              : { color: "var(--muted)", backgroundColor: "var(--surface-2)" }
                          }
                        >
                          {rule.active ? "Active" : "Paused"}
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {enabledLabels.map((lbl) => (
                          <span
                            key={lbl}
                            className="text-[10px] px-1.5 py-0.5 rounded border border-border text-muted"
                          >
                            {lbl}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSymbol(rule.symbol);
                          setSymbolInput(rule.symbol);
                        }}
                        className="p-1.5 rounded border border-border text-muted hover:text-ink"
                        title="Edit Rule"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteRuleMutation.mutate(rule.symbol)}
                        className="p-1.5 rounded border border-border text-muted hover:text-ink"
                        title="Delete Rule"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Live Alert Feed */}
        <div className="panel overflow-hidden">
          <div className="px-4 py-2.5 border-b border-border flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
              <Activity className="w-3.5 h-3.5" /> Alert Feed ({combinedLogs.length})
            </div>
            <span className="text-[11px] font-mono text-muted">SSE + History</span>
          </div>

          {logsLoading && combinedLogs.length === 0 ? (
            <div className="p-4 space-y-2">
              <div className="h-9 bg-surface-2 rounded animate-pulse" />
              <div className="h-9 bg-surface-2 rounded animate-pulse" />
            </div>
          ) : combinedLogs.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted">
              No triggered alerts yet. Incoming signals appear here automatically via SSE.
            </div>
          ) : (
            <div className="divide-y divide-border max-h-[420px] overflow-y-auto">
              {combinedLogs.map((log) => (
                <div key={log.id} className="p-3 flex items-start justify-between gap-2 text-xs">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <Link
                        href={`/ticker/${encodeURIComponent(log.symbol)}`}
                        className="font-mono font-semibold text-ink hover:text-accent"
                      >
                        {log.symbol}
                      </Link>
                      {log.payload?.price ? (
                        <span className="num text-ink">{formatINR(log.payload.price)}</span>
                      ) : null}
                      {log.composite && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-accent-soft text-accent">
                          Composite
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-muted">
                      {log.payload?.signals?.length
                        ? log.payload.signals.join(" · ")
                        : log.signal_type}
                    </div>
                  </div>
                  <div className="num text-[11px] text-muted shrink-0 text-right">
                    {formatIST(log.triggered_at)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AlertsPage() {
  return (
    <Suspense
      fallback={
        <div className="panel p-6 text-xs text-muted">Loading Alerts...</div>
      }
    >
      <AlertsContent />
    </Suspense>
  );
}
