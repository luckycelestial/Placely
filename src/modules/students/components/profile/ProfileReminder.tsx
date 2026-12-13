"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { LuArrowRight, LuSparkles, LuX } from "react-icons/lu";
import type { ProfileMissingItem } from "../../utils/profile-reminders";

interface ProfileReminderProps {
  studentId?: string;
  missingItems: ProfileMissingItem[];
}

export function ProfileReminder({ studentId, missingItems }: ProfileReminderProps) {
  const storageKey = `placely_profile_reminder_dismissed:${studentId || "default"}`;
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  const [dismissed, setDismissed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return sessionStorage.getItem(storageKey) === "1";
    } catch {
      return false;
    }
  });

  if (missingItems.length === 0 || (mounted && dismissed)) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(storageKey, "1");
    } catch {
      // Ignore storage failures in restricted browsing contexts
    }
  };

  return (
    <div className="app-card p-5 border border-border-subtle relative overflow-hidden">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0 mt-0.5">
            <LuSparkles size={18} />
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-base font-bold tracking-tight text-foreground">
              Complete your profile
            </h3>
            <p className="text-xs text-muted leading-relaxed mt-1">
              Add a few more details to help placement staff understand your skills and experience.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss profile reminder"
          className="h-8 w-8 rounded-lg text-muted hover:text-foreground hover:bg-background flex items-center justify-center shrink-0 transition-colors cursor-pointer"
        >
          <LuX size={16} />
        </button>
      </div>

      <div className="mt-4 space-y-2">
        {missingItems.map((item) => (
          <Link
            key={item.key}
            href={item.href}
            className="flex items-center justify-between gap-2 rounded-xl border border-border-subtle bg-background/60 px-3.5 py-2.5 text-xs font-bold text-foreground hover:border-primary/40 hover:text-primary transition-colors group"
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <span className="h-1.5 w-1.5 rounded-full bg-primary shrink-0" />
              <span className="truncate">{item.label}</span>
            </span>
            <LuArrowRight size={14} className="text-muted group-hover:text-primary shrink-0 transition-transform group-hover:translate-x-0.5" />
          </Link>
        ))}
      </div>

      <Link
        href="/profile"
        className="btn-outline mt-4 w-full py-2.5 text-xs justify-center"
      >
        <span>Edit Profile</span>
        <LuArrowRight size={15} />
      </Link>
    </div>
  );
}
