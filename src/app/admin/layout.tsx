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
import { authenticatedFetch } from "@/shared/api-client";

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;

    async function checkAdmin() {
      try {
        const { data: { session } } = await getAuthSession();
        if (session?.access_token && session?.refresh_token) {
          void syncAuthSessionCookies(session).catch(() => {});
        }

        const res = await authenticatedFetch(
          "/api/auth/session",
          session?.access_token
            ? { headers: { Authorization: `Bearer ${session.access_token}` } }
            : undefined
        );
        if (!res.ok) {
          if (active) router.push("/");
          return;
        }

        const profile = await res.json();
        if (!profile.authenticated || (profile.role !== "admin" && profile.role !== "staff")) {
          if (active) router.push("/");
          return;
        }

        if (active) setIsAdmin(true);
      } catch (err) {
        console.error("Admin authorization failed:", err);
        if (active) router.push("/");
      }
    }

    void checkAdmin();
    const unsubscribe = subscribeToAuthStateChanges(() => {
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
