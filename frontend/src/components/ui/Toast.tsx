"use client";

import { useUIStore } from "@/store";
import { clsx } from "clsx";

export function ToastContainer() {
  const { toasts, removeToast } = useUIStore();

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 pointer-events-none">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={clsx(
            "pointer-events-auto flex items-center gap-3 px-4 py-3 rounded border text-sm shadow-lg animate-slide-in",
            {
              "bg-surface border-accent-green text-accent-green": toast.type === "success",
              "bg-surface border-accent-red text-accent-red": toast.type === "error",
              "bg-surface border-accent-amber text-accent-amber": toast.type === "warning",
              "bg-surface border-accent-blue text-text-primary": toast.type === "info",
            }
          )}
        >
          <span className="flex-1">{toast.message}</span>
          <button
            onClick={() => removeToast(toast.id)}
            className="text-text-muted hover:text-text-secondary"
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}
