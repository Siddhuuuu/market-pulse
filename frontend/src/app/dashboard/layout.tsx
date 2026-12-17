"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Sidebar } from "@/components/layout/Sidebar";
import { CmdKModal } from "@/components/ui/CmdK";
import { useAuthStore } from "@/store";
import { useAlertStream } from "@/hooks/useMarketStream";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { user, accessToken } = useAuthStore();

  // Redirect to login if not authenticated
  useEffect(() => {
    if (typeof window !== "undefined" && !localStorage.getItem("access_token")) {
      router.replace("/auth/login");
    }
  }, [router]);

  // Connect alert stream globally
  useAlertStream();

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar />
      <main className="ml-[240px] flex-1 overflow-y-auto">
        <div className="max-w-[1280px] mx-auto px-6 py-6">{children}</div>
      </main>
      <CmdKModal />

      {/* Mobile bottom nav */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-surface border-t border-border flex z-40">
        {[
          { href: "/dashboard", label: "Dashboard" },
          { href: "/alerts", label: "Alerts" },
          { href: "/backtest", label: "Backtest" },
          { href: "/settings", label: "Settings" },
        ].map(({ href, label }) => (
          <a
            key={href}
            href={href}
            className="flex-1 py-3 text-center text-2xs text-text-secondary hover:text-text-primary transition-colors"
          >
            {label}
          </a>
        ))}
      </nav>
    </div>
  );
}
