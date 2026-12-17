"use client";

import { useEffect, useState } from "react";
import { TopNav } from "@/components/layout/TopNav";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";
import { Footer } from "@/components/layout/Footer";
import { CommandSearch } from "@/components/layout/CommandSearch";
import { authApi } from "@/lib/api";
import { useAuthStore } from "@/store";

export function AppShell({ children }: { children: React.ReactNode }) {
  const [searchOpen, setSearchOpen] = useState(false);
  const { user, setUser, logout } = useAuthStore();

  useEffect(() => {
    const token = typeof window !== "undefined" ? localStorage.getItem("access_token") : null;
    if (token && !user) {
      authApi
        .me()
        .then((u) => setUser(u))
        .catch(() => logout());
    }
  }, [user, setUser, logout]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (!isTyping && e.key === "/") {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-bg text-ink">
      <TopNav onOpenSearch={() => setSearchOpen(true)} />
      <main className="flex-1 mx-auto w-full max-w-[1440px] px-3 sm:px-5 pt-4 pb-20 lg:pb-10">
        {children}
      </main>
      <div className="pb-14 lg:pb-0">
        <Footer />
      </div>
      <MobileBottomNav onOpenSearch={() => setSearchOpen(true)} />
      <CommandSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
