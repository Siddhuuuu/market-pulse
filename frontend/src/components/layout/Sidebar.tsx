"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAlertStore, useAuthStore } from "@/store";
import { clsx } from "clsx";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: GridIcon },
  { href: "/alerts", label: "Alerts", icon: BellIcon, badge: true },
  { href: "/backtest", label: "Backtest", icon: ChartIcon },
  { href: "/settings", label: "Settings", icon: GearIcon },
];

export function Sidebar() {
  const pathname = usePathname();
  const unread = useAlertStore((s) => s.unreadCount);
  const { user, logout } = useAuthStore();

  return (
    <aside className="fixed left-0 top-0 h-full w-[240px] bg-surface border-r border-border flex flex-col z-30">
      {/* Logo */}
      <div className="px-5 py-5 border-b border-border">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 bg-accent-blue rounded flex items-center justify-center">
            <span className="text-white font-bold text-xs">MP</span>
          </div>
          <span className="font-bold text-sm tracking-tight text-text-primary">
            MarketPulse
          </span>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-4 space-y-0.5">
        {NAV.map(({ href, label, icon: Icon, badge }) => {
          const active = pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={clsx(
                "flex items-center justify-between px-3 py-2 rounded text-sm transition-colors group relative",
                active
                  ? "bg-surface-high text-text-primary"
                  : "text-text-secondary hover:text-text-primary hover:bg-surface-high"
              )}
            >
              {/* Active indicator */}
              {active && (
                <span className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-5 bg-accent-blue rounded-r" />
              )}
              <span className="flex items-center gap-2.5">
                <Icon
                  className={clsx(
                    "w-4 h-4",
                    active ? "text-accent-blue" : "text-text-muted group-hover:text-text-secondary"
                  )}
                />
                {label}
              </span>
              {badge && unread > 0 && (
                <span className="bg-accent-purple text-white text-2xs font-semibold px-1.5 py-0.5 rounded-full min-w-[18px] text-center">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Footer */}
      <div className="px-3 py-4 border-t border-border space-y-1">
        <button
          onClick={() => {
            // CMD+K
            window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true }));
          }}
          className="w-full flex items-center gap-2 px-3 py-2 rounded text-sm text-text-secondary hover:text-text-primary hover:bg-surface-high transition-colors"
        >
          <SearchIcon className="w-4 h-4 text-text-muted" />
          <span>Search tickers</span>
          <kbd className="ml-auto text-2xs bg-surface-high border border-border px-1.5 py-0.5 rounded font-mono">
            ⌘K
          </kbd>
        </button>

        {user && (
          <div className="px-3 py-2">
            <p className="text-2xs text-text-muted truncate">{user.email}</p>
            <button
              onClick={logout}
              className="text-2xs text-text-muted hover:text-accent-red transition-colors mt-0.5"
            >
              Sign out
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}

// ─── Icons ────────────────────────────────────────────────────────────────────

function GridIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none">
      <rect x="1" y="1" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.5" />
      <rect x="9" y="1" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.5" />
      <rect x="1" y="9" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.5" />
      <rect x="9" y="9" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function BellIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none">
      <path d="M8 1.5a5 5 0 0 1 5 5v2.5l1 1.5H2l1-1.5V6.5a5 5 0 0 1 5-5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M6.5 13a1.5 1.5 0 0 0 3 0" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function ChartIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none">
      <polyline points="1,12 5,7 8,10 11,5 15,8" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function GearIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none">
      <circle cx="8" cy="8" r="2.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3.05 3.05l1.06 1.06M11.89 11.89l1.06 1.06M3.05 12.95l1.06-1.06M11.89 4.11l1.06-1.06" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function SearchIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none">
      <circle cx="6.5" cy="6.5" r="4.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 10l4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
