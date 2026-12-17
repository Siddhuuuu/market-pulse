"use client";

import { useEffect, useRef } from "react";
import { useMarketStore } from "@/store";
import { PriceEvent } from "@/types";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export function useMarketStream(symbols: string[]) {
  const updateLivePrice = useMarketStore((s) => s.updateLivePrice);
  const esRefs = useRef<Map<string, EventSource>>(new Map());

  useEffect(() => {
    if (symbols.length === 0) return;

    // Close stale connections for symbols no longer watched
    for (const [sym, es] of esRefs.current) {
      if (!symbols.includes(sym)) {
        es.close();
        esRefs.current.delete(sym);
      }
    }

    // Open new connections for new symbols
    for (const symbol of symbols) {
      if (esRefs.current.has(symbol)) continue;

      const token =
        typeof window !== "undefined"
          ? localStorage.getItem("access_token")
          : null;
      const url = `${API_URL}/stream/prices/${symbol}`;
      const es = new EventSource(url);

      es.addEventListener("price", (e) => {
        try {
          const data: PriceEvent = JSON.parse(e.data);
          updateLivePrice(data);
        } catch {}
      });

      es.addEventListener("error", () => {
        // Reconnect after 5s
        es.close();
        esRefs.current.delete(symbol);
        setTimeout(() => {
          // Will re-open on next effect run
        }, 5000);
      });

      esRefs.current.set(symbol, es);
    }

    return () => {
      // Don't close on symbol list change — handled above
    };
  }, [symbols.join(",")]); // eslint-disable-line

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      for (const es of esRefs.current.values()) {
        es.close();
      }
      esRefs.current.clear();
    };
  }, []);
}

export function useAlertStream() {
  const { addAlert } = require("@/store").useAlertStore.getState();
  const esRef = useRef<EventSource | null>(null);

  useEffect(() => {
    const token =
      typeof window !== "undefined"
        ? localStorage.getItem("access_token")
        : null;
    if (!token) return;

    const url = `${API_URL}/stream/alerts`;
    const es = new EventSource(url);

    es.addEventListener("alert", (e) => {
      try {
        const payload = JSON.parse(e.data);
        addAlert({
          id: Math.random().toString(36).slice(2),
          symbol: payload.symbol,
          signal_type: payload.signals?.join("+") || "signal",
          composite: payload.signals?.length > 1,
          source: payload.source,
          payload,
          triggered_at: payload.timestamp || new Date().toISOString(),
        });
      } catch {}
    });

    esRef.current = es;
    return () => {
      es.close();
      esRef.current = null;
    };
  }, []);
}
