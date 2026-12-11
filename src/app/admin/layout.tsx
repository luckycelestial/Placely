"use client";

import { AppShell } from "@/shared/components/layout/app-shell";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  getAuthSession,
  signOutSession,
  subscribeToAuthStateChanges,
  syncAuthSessionCookies,
} from "@/modules/auth";

const ADMIN_SESSION_CACHE_KEY = "placely_admin_session_hint";
const ADMIN_SESSION_CACHE_TTL_MS = 5 * 60_000;

function readCachedAdminFlag(): boolean | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(ADMIN_SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ok?: boolean; expiresAt?: number };
    if (parsed?.ok === true && typeof parsed?.expiresAt === "number" && parsed.expiresAt > Date.now()) {
      return true;
    }
  } catch {}
  return null;
}

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    if (readCachedAdminFlag()) {
      setIsAdmin(true);
    }

    async function checkAdmin() {
      try {
        let res = await fetch("/api/auth/session", { credentials: "same-origin" });

        if (!res.ok) {
          const { data: { session } } = await getAuthSession();
          if (session?.access_token && session?.refresh_token) {
            void syncAuthSessionCookies(session).catch(() => {});
          }
          if (session?.access_token) {
            res = await fetch("/api/auth/session", {
              credentials: "same-origin",
              headers: { Authorization: `Bearer ${session.access_token}` },
            });
          }
        }

        if (!res.ok) {
          try { sessionStorage.removeItem(ADMIN_SESSION_CACHE_KEY); } catch {}
          if (active) router.push("/");
          return;
        }

        const profile = await res.json();
        if (!profile.authenticated || (profile.role !== "admin" && profile.role !== "staff")) {
          try { sessionStorage.removeItem(ADMIN_SESSION_CACHE_KEY); } catch {}
          if (active) router.push("/");
          return;
        }

        try {
          sessionStorage.setItem(
            ADMIN_SESSION_CACHE_KEY,
            JSON.stringify({ ok: true, expiresAt: Date.now() + ADMIN_SESSION_CACHE_TTL_MS })
          );
        } catch {}
        if (active) setIsAdmin(true);
      } catch (err) {
        console.error("Admin authorization failed:", err);
        if (active) router.push("/");
      }
    }

    void checkAdmin();
    const unsubscribe = subscribeToAuthStateChanges(() => {
      try { sessionStorage.removeItem(ADMIN_SESSION_CACHE_KEY); } catch {}
      if (active) router.push("/");
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [router]);

  if (isAdmin === null) {
    return (
      <div className="flex flex-col h-screen items-center justify-center bg-[#0A0A0B]">
        <div className="h-8 w-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-bold text-muted mt-4 uppercase tracking-widest animate-pulse">
          Verifying credentials...
        </p>
      </div>
    );
  }

  return <AppShell role="admin" onSignOut={signOutSession}>{children}</AppShell>;
}
