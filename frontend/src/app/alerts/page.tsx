"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { alertsApi } from "@/lib/api";
import { useAlertStore } from "@/store";
import { AlertLogEntry } from "@/types";
import { formatDistanceToNow } from "date-fns";
import { clsx } from "clsx";

export default function AlertsPage() {
  const { alerts, setAlerts, markRead } = useAlertStore();

  const { data: logData } = useQuery({
    queryKey: ["alert-log"],
    queryFn: () => alertsApi.getLog(50).then((r) => r.data as AlertLogEntry[]),
  });

  useEffect(() => {
    if (logData) setAlerts(logData);
    markRead();
  }, [logData]);

  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const today = alerts.filter((a) => {
    const d = new Date(a.triggered_at);
    return d.toDateString() === now.toDateString();
  });

  const thisWeek = alerts.filter((a) => {
    const d = new Date(a.triggered_at);
    return d >= weekAgo && d.toDateString() !== now.toDateString();
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">Alerts</h1>
      </div>

      <div className="flex items-center gap-6 text-sm text-text-muted">
        <span>{today.length} alert{today.length !== 1 ? "s" : ""} today</span>
        <span className="text-text-muted">·</span>
        <span>{today.length + thisWeek.length} this week</span>
      </div>

      {alerts.length === 0 ? (
        <div className="card text-center py-16">
          <div className="text-3xl mb-3">🔔</div>
          <p className="text-text-secondary text-sm font-medium">No alerts yet</p>
          <p className="text-text-muted text-xs mt-1">
            Set alert rules on any ticker page to start receiving signals
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {today.length > 0 && (
            <p className="text-2xs text-text-muted uppercase tracking-wider px-1">Today</p>
          )}
          {today.map((alert) => (
            <AlertCard key={alert.id} alert={alert} />
          ))}

          {thisWeek.length > 0 && (
            <p className="text-2xs text-text-muted uppercase tracking-wider px-1 mt-4">This week</p>
          )}
          {thisWeek.map((alert) => (
            <AlertCard key={alert.id} alert={alert} />
          ))}
        </div>
      )}
    </div>
  );
}

function AlertCard({ alert }: { alert: AlertLogEntry }) {
  const signals = alert.payload?.signals ?? alert.signal_type.split("+");
  const isComposite = alert.composite || signals.length > 1;
  const isBullish = signals.some((s) => s.includes("oversold") || s.includes("low"));
  const isBearish = signals.some((s) => s.includes("overbought"));

  const dotColor = isComposite
    ? "bg-accent-purple"
    : isBullish
    ? "bg-accent-green"
    : isBearish
    ? "bg-accent-red"
    : "bg-accent-amber";

  const borderColor = isComposite
    ? "border-accent-purple/20"
    : isBullish
    ? "border-accent-green/20"
    : isBearish
    ? "border-accent-red/20"
    : "border-border";

  const formatSignal = (s: string) => {
    const map: Record<string, string> = {
      rsi_oversold: "RSI Oversold",
      rsi_overbought: "RSI Overbought",
      volume_spike: "Volume Spike",
      macd_cross: "MACD Crossover",
      bb_breakout: "BB Breakout",
      week_52_hl: "Near 52W High/Low",
    };
    return map[s] || s;
  };

  return (
    <div className={clsx("card border flex items-start gap-4 alert-slide-in", borderColor)}>
      <div className={clsx("w-2 h-2 rounded-full mt-1.5 shrink-0", dotColor)} />
      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="price font-bold text-sm">{alert.symbol}</span>
              <span className="text-xs text-text-secondary">
                {isComposite ? "Composite Signal" : formatSignal(signals[0])}
              </span>
              {isComposite && (
                <span className="badge bg-accent-purple/10 text-accent-purple">composite</span>
              )}
            </div>
            {alert.payload && (
              <div className="flex flex-wrap gap-3 text-2xs">
                {alert.payload.price != null && (
                  <span className="price text-text-primary">
                    ${alert.payload.price.toFixed(2)}
                  </span>
                )}
                {alert.payload.rsi != null && (
                  <span className="text-text-secondary">
                    RSI {alert.payload.rsi.toFixed(1)}
                  </span>
                )}
                {alert.payload.volume_zscore != null && (
                  <span className="text-text-secondary">
                    Vol +{alert.payload.volume_zscore.toFixed(1)}σ
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="text-right shrink-0">
            <div className="text-2xs text-text-muted">
              {formatDistanceToNow(new Date(alert.triggered_at), { addSuffix: true })}
            </div>
            {alert.source && (
              <div className="text-2xs text-text-muted mt-0.5">via {alert.source}</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
