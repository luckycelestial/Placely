"use client";

import { AppShell } from "@/shared/components/layout/app-shell";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  getAuthSession,
  isValidUuid,
  setLoggedStudentId,
  signOutSession,
  subscribeToAuthStateChanges,
  syncAuthSessionCookies,
} from "@/modules/auth";
import { db } from "@/shared/api-client";
import { LuConstruction } from "react-icons/lu";

const STUDENT_PORTAL_DISABLED = false;

const SESSION_CACHE_KEY = "placely_student_session_hint";
const SESSION_CACHE_TTL_MS = 5 * 60_000;

function readCachedStudentId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { studentId?: string; expiresAt?: number };
    if (
      typeof parsed?.studentId === "string" &&
      isValidUuid(parsed.studentId) &&
      typeof parsed?.expiresAt === "number" &&
      parsed.expiresAt > Date.now()
    ) {
      return parsed.studentId;
    }
  } catch {}
  return null;
}

export default function StudentLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [verifiedStudentId, setVerifiedStudentId] = useState<string | null>(null);
  const [requiresPolicyConsent, setRequiresPolicyConsent] = useState(false);
  const [acknowledgingConsent, setAcknowledgingConsent] = useState(false);

  useEffect(() => {
    let active = true;
    const cachedId = readCachedStudentId();
    if (cachedId) {
      setLoggedStudentId(cachedId);
      setVerifiedStudentId(cachedId);
    }

    async function verifyStudentSession() {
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
          sessionStorage.removeItem(SESSION_CACHE_KEY);
          setLoggedStudentId("");
          if (active) router.push("/");
          return;
        }

        const profile = await res.json();
        if (
          !profile.authenticated ||
          profile.role !== "student" ||
          !profile.studentId ||
          !isValidUuid(profile.studentId)
        ) {
          sessionStorage.removeItem(SESSION_CACHE_KEY);
          setLoggedStudentId("");
          if (active) router.push("/");
          return;
        }

        try {
          sessionStorage.setItem(
            SESSION_CACHE_KEY,
            JSON.stringify({ studentId: profile.studentId, expiresAt: Date.now() + SESSION_CACHE_TTL_MS })
          );
        } catch {}
        setLoggedStudentId(profile.studentId);
        if (active) setVerifiedStudentId(profile.studentId);
        void db
          .getMyConsentStatus()
          .then((status: { requiresRenewal?: boolean }) => {
            if (active && status?.requiresRenewal) setRequiresPolicyConsent(true);
          })
          .catch(() => {});
      } catch (err) {
        console.error("Student authorization failed:", err);
        setLoggedStudentId("");
        if (active) router.push("/");
      }
    }

    void verifyStudentSession();
    const unsubscribe = subscribeToAuthStateChanges(() => {
      try {
        sessionStorage.removeItem(SESSION_CACHE_KEY);
      } catch {}
      setLoggedStudentId("");
      if (active) router.push("/");
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [router]);

  if (STUDENT_PORTAL_DISABLED) {
    return (
      <div className="min-h-screen bg-[#08090D] flex flex-col items-center justify-center p-8 text-center relative overflow-hidden">
        <div className="absolute top-[20%] left-[10%] w-[500px] h-[500px] bg-primary/10 rounded-full blur-[140px] pointer-events-none" />
        <div className="absolute bottom-[10%] right-[5%] w-[400px] h-[400px] bg-cyan-500/5 rounded-full blur-[120px] pointer-events-none" />
        <div className="relative z-10 max-w-sm w-full space-y-6">
          <div className="h-16 w-16 rounded-2xl bg-primary/10 border border-primary/20 text-primary flex items-center justify-center mx-auto">
            <LuConstruction size={28} />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-black text-white tracking-tight">Student Portal</h1>
            <p className="text-[13px] text-white/40 font-medium leading-relaxed">
              The student portal is currently under development and will be available soon.
              For queries, contact the placement cell.
            </p>
          </div>
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-primary text-primary-foreground text-xs font-black uppercase tracking-widest hover:opacity-90 transition-all"
          >
            Back to Login
          </Link>
        </div>
      </div>
    );
  }

  if (!verifiedStudentId) {
    return (
      <div className="flex flex-col h-screen items-center justify-center bg-[#0A0A0B]">
        <div className="h-8 w-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-bold text-muted mt-4 uppercase tracking-widest animate-pulse">
          Verifying credentials...
        </p>
      </div>
    );
  }

  const handleAcknowledgePolicies = async () => {
    if (acknowledgingConsent) return;
    setAcknowledgingConsent(true);
    try {
      await Promise.all([
        db.recordMyConsent({ policyType: "privacy_notice", granted: true }),
        db.recordMyConsent({ policyType: "terms_of_service", granted: true }),
      ]);
      setRequiresPolicyConsent(false);
    } catch {
      // Student can also review and acknowledge in Settings
    } finally {
      setAcknowledgingConsent(false);
    }
  };

  return (
    <AppShell role="student" studentId={verifiedStudentId} onSignOut={signOutSession}>
      {requiresPolicyConsent && (
        <div
          role="region"
          aria-label="Privacy and Terms Acknowledgement"
          className="mb-6 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 flex flex-wrap items-center justify-between gap-4"
        >
          <p className="text-xs sm:text-sm text-foreground">
            Please review and acknowledge our{" "}
            <Link href="/privacy" className="font-bold text-primary underline">
              Privacy Policy
            </Link>{" "}
            and{" "}
            <Link href="/terms" className="font-bold text-primary underline">
              Terms of Service
            </Link>
            . Optional analytics can be managed in{" "}
            <Link href="/settings" className="font-bold text-primary underline">
              Settings
            </Link>
            .
          </p>
          <button
            type="button"
            disabled={acknowledgingConsent}
            onClick={handleAcknowledgePolicies}
            className="rounded-xl bg-primary text-white px-4 py-2 text-xs font-bold hover:bg-primary-dark transition-colors cursor-pointer disabled:opacity-60"
          >
            {acknowledgingConsent ? "Recording..." : "Acknowledge Privacy & Terms"}
          </button>
        </div>
      )}
      {children}
    </AppShell>
  );
}
