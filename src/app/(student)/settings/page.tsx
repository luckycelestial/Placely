"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  LuUser,
  LuBell,
  LuGlobe,
  LuLogOut,
  LuCircleCheck,
  LuChevronRight,
  LuLock,
  LuCircleHelp,
} from "react-icons/lu";
import { signOutSession } from "@/modules/auth";
import { toast } from "sonner";
import { StudentPrivacyControls } from "@/modules/compliance/components/StudentPrivacyControls";

interface SettingItem {
  label: string;
  icon: React.ComponentType<{ size?: number }>;
  description: string;
  color?: string;
  onSelect: () => unknown;
  disabled?: boolean;
}

export default function SettingsPage() {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOutSession();
      router.push("/");
    } catch {
      toast.error("Failed to sign out. Please try again.");
      setSigningOut(false);
    }
  };

  const SETTINGS_GROUPS: Array<{ title: string; items: SettingItem[] }> = [
    {
      title: "Account",
      items: [
        {
          label: "Profile Information",
          icon: LuUser,
          description: "View and update your personal and career profile details",
          onSelect: () => router.push("/profile"),
        },
        {
          label: "Password & Security",
          icon: LuLock,
          description: "Google Workspace SSO and active session security",
          onSelect: () =>
            toast.info("Authentication is managed via your institutional Google Workspace SSO."),
        },
        {
          label: "Placement Alerts & Notices",
          icon: LuBell,
          description: "View placement alerts, drive updates, and announcements on your dashboard",
          onSelect: () => router.push("/dashboard"),
        },
      ],
    },
    {
      title: "Preferences",
      items: [
        {
          label: "Language & Region",
          icon: LuGlobe,
          description: "Regional formatting and deadline timezone settings",
          onSelect: () =>
            toast.info("Deadlines and dates follow your browser timezone and institutional schedule."),
        },
        {
          label: "Accessibility",
          icon: LuCircleCheck,
          description: "Keyboard focus navigation and reduced-motion support",
          onSelect: () =>
            toast.info(
              "Keyboard navigation, focus-visible indicators, and prefers-reduced-motion are active."
            ),
        },
      ],
    },
    {
      title: "Support",
      items: [
        {
          label: "Help Center",
          icon: LuCircleHelp,
          description: "Contact your campus placement cell for assistance",
          onSelect: () =>
            toast.info("For placement or profile queries, contact your campus placement office."),
        },
        {
          label: signingOut ? "Signing Out..." : "Sign Out",
          icon: LuLogOut,
          description: "Safely revoke and exit your current session",
          color: "text-red-500",
          onSelect: handleSignOut,
          disabled: signingOut,
        },
      ],
    },
  ];

  return (
    <div className="space-y-8 sm:space-y-10 pt-2 pb-10 px-0 sm:px-4 max-w-[1000px] mx-auto">
      <section className="flex flex-col gap-3 sm:gap-4">
        <h2 className="font-display text-3xl sm:text-5xl md:text-6xl font-black tracking-tighter text-foreground leading-tight">
          System <span className="text-primary">Settings.</span>
        </h2>
        <p className="font-sans text-base sm:text-xl font-medium text-muted max-w-2xl leading-relaxed">
          Manage your profile shortcuts, account security, and notification preferences.
        </p>
      </section>

      <div className="space-y-12">
        <StudentPrivacyControls />
        {SETTINGS_GROUPS.map((group) => (
          <div key={group.title} className="space-y-6">
            <h3 className="text-[10px] font-black uppercase tracking-[0.25em] text-muted ml-2">
              {group.title}
            </h3>
            <div className="app-card overflow-hidden divide-y border-border-subtle">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    disabled={item.disabled}
                    onClick={item.onSelect}
                    className="w-full text-left p-6 sm:p-8 hover:bg-background/50 transition-all group flex items-center justify-between cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <div className="flex items-center gap-4 sm:gap-6 min-w-0">
                      <div
                        className={`h-12 w-12 shrink-0 rounded-2xl bg-surface border border-border-subtle flex items-center justify-center transition-all group-hover:scale-105 group-hover:border-primary/30 ${
                          item.color || "text-muted group-hover:text-primary"
                        }`}
                      >
                        <Icon size={22} />
                      </div>
                      <div className="min-w-0">
                        <h4
                          className={`font-display text-lg font-bold tracking-tight transition-colors ${
                            item.color || "group-hover:text-primary"
                          }`}
                        >
                          {item.label}
                        </h4>
                        <p className="text-sm font-medium text-muted mt-0.5 line-clamp-1">
                          {item.description}
                        </p>
                      </div>
                    </div>
                    <LuChevronRight
                      size={20}
                      className="shrink-0 text-muted group-hover:text-primary group-hover:translate-x-1 transition-all"
                    />
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="pt-10 text-center border-t border-border-subtle">
        <p className="text-[10px] font-black uppercase tracking-widest text-muted/60">
          Placely • Student Portal Settings
        </p>
      </div>
    </div>
  );
}
