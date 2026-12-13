"use client";

import { usePathname } from "next/navigation";
import { ADMIN_NAV_ITEMS, STUDENT_NAV_ITEMS } from "./nav-config";
import {
  LuSearch,
  LuBell,
  LuX,
  LuArrowRight,
  LuTriangleAlert,
  LuCircleCheck,
  LuInfo,
  LuPalette,
  LuSun,
  LuMoon,
  LuSettings,
  LuLogOut,
  LuUser,
} from "react-icons/lu";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { db, formatRelativeTime } from "@/shared/api-client";
import { cn } from "@/shared/utils/cn";
import { createPortal } from "react-dom";
import type { PortalRole } from "./app-sidebar";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_STORED_READ_IDS = 500;

function getReadNoticesStorageKey(isAdmin: boolean, studentId?: string): string {
  if (isAdmin) return "placely_read_notices:admin";
  const activeId =
    studentId || (typeof window !== "undefined" ? localStorage.getItem("active_student_id") || "" : "");
  return `placely_read_notices:student:${activeId || "default"}`;
}

function loadReadNoticeIds(storageKey: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((id): id is string => typeof id === "string")) : new Set();
  } catch {
    return new Set();
  }
}

function saveReadNoticeIds(storageKey: string, ids: Set<string>): void {
  if (typeof window === "undefined") return;
  try {
    const bounded = Array.from(ids).slice(-MAX_STORED_READ_IDS);
    localStorage.setItem(storageKey, JSON.stringify(bounded));
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

interface HeaderNotification {
  id: string;
  title: string;
  description: string;
  type: "Action Required" | "Info" | "Offer" | "Approval";
  priority: "high" | "medium" | "low";
  timestamp: string;
  isRead: boolean;
  category: "general" | "profile" | "offers" | "applications";
}

interface HeaderStudentProfile {
  name?: string;
  users?: {
    name?: string;
    avatar_url?: string | null;
  };
}

interface AppHeaderProps {
  role: PortalRole;
  studentId?: string;
  onSignOut?: () => Promise<unknown>;
}

export function AppHeader({ role, studentId, onSignOut }: AppHeaderProps) {
  const pathname = usePathname();
  const isAdmin = role === "admin";
  const navItems = isAdmin ? ADMIN_NAV_ITEMS : STUDENT_NAV_ITEMS;
  const currentItem = navItems.find((item) => pathname === item.href || pathname.startsWith(item.href + "/"));
  const title = currentItem?.title || (isAdmin ? "Placely Admin" : "Placely");
  const homeHref = isAdmin ? "/admin/dashboard" : "/dashboard";

  const [student, setStudent] = useState<HeaderStudentProfile | null>(null);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [selectedNotification, setSelectedNotification] = useState<HeaderNotification | null>(null);
  const [notifications, setNotifications] = useState<HeaderNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  const [theme, setTheme] = useState<"facebook" | "red">(() => {
    if (typeof window === "undefined") return "facebook";
    return localStorage.getItem("placely_theme") === "red" ? "red" : "facebook";
  });
  const [colorMode, setColorMode] = useState<"light" | "dark">(() => {
    if (typeof window === "undefined") return "light";
    const saved = localStorage.getItem("placely_mode");
    if (saved === "dark" || saved === "light") return saved;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });
  const accountMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isAccountMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setIsAccountMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [isAccountMenuOpen]);

  const toggleTheme = () => {
    const next = theme === "facebook" ? "red" : "facebook";
    setTheme(next);
    try {
      localStorage.setItem("placely_theme", next);
      document.documentElement.dataset.theme = next;
    } catch {
      // Ignore storage errors
    }
  };
  const toggleColorMode = () => {
    const next = colorMode === "dark" ? "light" : "dark";
    setColorMode(next);
    try {
      localStorage.setItem("placely_mode", next);
      document.documentElement.dataset.mode = next;
      document.documentElement.classList.toggle("dark", next === "dark");
    } catch {
      // Ignore storage errors
    }
  };
  const notificationContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setIsNotificationsOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isNotificationsOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (
        notificationContainerRef.current &&
        !notificationContainerRef.current.contains(event.target as Node)
      ) {
        setIsNotificationsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsNotificationsOpen(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isNotificationsOpen]);

  useEffect(() => {
    if (isAdmin) {
      setStudent(null);
      return;
    }

    async function loadProfile() {
      const activeId =
        studentId || (typeof window !== "undefined" ? localStorage.getItem("active_student_id") || "" : "");
      if (!activeId || !UUID_RE.test(activeId)) {
        setStudent(null);
        return;
      }
      try {
        const data = await db.getStudentProfile(activeId);
        setStudent(data as HeaderStudentProfile);
      } catch (error) {
        console.error("Error loading header profile:", error);
      }
    }
    loadProfile();
  }, [isAdmin, studentId]);

  useEffect(() => {
    const storageKey = getReadNoticesStorageKey(isAdmin, studentId);
    async function loadNotifications() {
      try {
        const notices = await db.getNotices();
        const readIds = loadReadNoticeIds(storageKey);
        const mappedNotices = (notices || []).map(
          (n: {
            id: string;
            title: string;
            body?: string;
            summary?: string;
            priority?: string;
            publish_at?: string;
            created_at?: string;
          }) => {
            const ts = n.publish_at || n.created_at;
            return {
              id: n.id,
              title: n.title,
              description: n.body || n.summary || n.title,
              type: (n.priority === "high" || n.priority === "Urgent" ? "Action Required" : "Info") as
                | "Action Required"
                | "Info",
              priority: (n.priority === "high" || n.priority === "Urgent"
                ? "high"
                : n.priority === "Reminder"
                ? "medium"
                : "low") as "high" | "medium" | "low",
              timestamp: ts ? formatRelativeTime(ts) : "Recently",
              isRead: readIds.has(n.id),
              category: "general" as const,
            };
          }
        );

        setNotifications(mappedNotices);
      } catch (error) {
        console.error("Failed to load notifications in header:", error);
      } finally {
        setLoading(false);
      }
    }
    loadNotifications();
  }, [isAdmin, studentId]);

  const markAsRead = (id: string) => {
    const storageKey = getReadNoticesStorageKey(isAdmin, studentId);
    const readIds = loadReadNoticeIds(storageKey);
    readIds.add(id);
    saveReadNoticeIds(storageKey, readIds);
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
  };

  const markAllRead = () => {
    const storageKey = getReadNoticesStorageKey(isAdmin, studentId);
    const readIds = loadReadNoticeIds(storageKey);
    setNotifications((prev) => {
      for (const n of prev) readIds.add(n.id);
      saveReadNoticeIds(storageKey, readIds);
      return prev.map((n) => ({ ...n, isRead: true }));
    });
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const studentDisplayName = student?.name || student?.users?.name || "Loading...";
  const studentInitial = (student?.name || student?.users?.name)?.charAt(0) || "S";

  return (
    <header
      suppressHydrationWarning
      className="sticky top-0 z-40 flex h-14 md:h-16 w-full items-center justify-between bg-background/85 backdrop-blur-md px-3 sm:px-6 md:px-12 border-b border-border-subtle/50"
    >
      {/* Mobile Logo */}
      <div className="flex items-center gap-1 md:hidden min-w-0">
        <Link href={homeHref} className="flex items-center gap-2 min-w-0">
          <div className="h-9 w-9 shrink-0 flex items-center justify-center overflow-hidden">
            <img src="/placely.png" alt="Placely" className="h-full w-full object-contain" />
          </div>
          <span className="font-display text-base sm:text-lg font-black tracking-tight uppercase truncate">
            Placely
          </span>
          {isAdmin && (
            <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-primary shrink-0">
              Admin
            </span>
          )}
        </Link>
      </div>

      {/* Desktop Title */}
      <div className="hidden md:flex items-center gap-6">
        <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">{title}</h1>
      </div>

      <div className="flex items-center gap-3">
        <div className="flex items-center bg-surface border border-border-subtle rounded-full px-4 py-2 hidden lg:flex group focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 transition-all">
          <LuSearch size={18} className="text-muted group-focus-within:text-primary transition-colors" />
          <input
            type="text"
            placeholder={isAdmin ? "Search students, drives..." : "Search everything..."}
            className={cn(
              "bg-transparent border-none outline-none focus:outline-none focus-visible:!outline-none px-3 text-xs font-semibold placeholder:text-muted/60",
              isAdmin ? "w-48" : "w-40"
            )}
          />
        </div>

        <div className="flex items-center gap-2">
          {mounted && (
            <>
              <button
                type="button"
                onClick={toggleColorMode}
                title={colorMode === "dark" ? "Switch to Light mode" : "Switch to Dark mode"}
                aria-label="Toggle dark mode"
                className="flex h-9 w-9 sm:w-auto items-center justify-center gap-1.5 rounded-full border border-border-subtle bg-surface sm:px-3 text-[11px] font-bold text-foreground hover:border-primary hover:text-primary transition-colors cursor-pointer"
              >
                {colorMode === "dark" ? (
                  <LuSun size={14} className="text-amber-400" />
                ) : (
                  <LuMoon size={14} className="text-primary" />
                )}
                <span className="hidden sm:inline">{colorMode === "dark" ? "Light" : "Dark"}</span>
              </button>
              <button
                type="button"
                onClick={toggleTheme}
                title={`Switch to ${theme === "facebook" ? "Placely Red" : "Facebook Blue"} theme`}
                aria-label="Switch color theme"
                className="flex h-9 items-center gap-1.5 rounded-full border border-border-subtle bg-surface px-3 text-[11px] font-bold text-foreground hover:border-primary hover:text-primary transition-colors cursor-pointer"
              >
                <LuPalette size={14} className="text-primary" />
                <span className="hidden sm:inline">{theme === "facebook" ? "Blue" : "Red"}</span>
              </button>
            </>
          )}
          <div className="relative" ref={notificationContainerRef}>
            <button
              onClick={() => setIsNotificationsOpen(!isNotificationsOpen)}
              className="relative flex h-10 w-10 items-center justify-center rounded-full hover:bg-primary/5 transition-all group cursor-pointer"
              aria-label="Toggle notifications"
            >
              <LuBell size={22} className="text-foreground group-hover:text-primary transition-colors" />
              {unreadCount > 0 && (
                <span className="absolute right-2 top-2 h-2.5 w-2.5 bg-primary border-2 border-background rounded-full animate-pulse" />
              )}
            </button>

            {isNotificationsOpen && (
              <div className="fixed inset-x-3 top-16 sm:inset-x-auto sm:absolute sm:right-0 sm:top-auto sm:mt-3 sm:w-[450px] max-h-[75dvh] sm:max-h-[580px] flex flex-col bg-surface border border-border-subtle rounded-3xl shadow-2xl z-50 overflow-hidden animate-in fade-in slide-in-from-top-3 duration-200">
                  <div className="px-6 py-4 border-b border-border-subtle bg-background/30 flex items-center justify-between">
                    <div>
                      <h3 className="font-display text-sm font-black tracking-tight text-foreground">
                        {isAdmin ? "Notices & Alerts" : "Missions & Alerts"}
                      </h3>
                      <p className="text-[10px] font-bold text-muted uppercase tracking-widest mt-0.5">
                        {unreadCount} new alerts
                      </p>
                    </div>
                    <button
                      onClick={markAllRead}
                      className="text-[9px] font-black uppercase tracking-widest text-primary hover:text-primary-dark transition-colors cursor-pointer"
                    >
                      Mark all read
                    </button>
                  </div>

                  <div className="flex-1 overflow-y-auto max-h-[420px] divide-y border-border-subtle bg-surface custom-scrollbar">
                    {loading ? (
                      <div className="py-12 text-center">
                        <div className="h-6 w-6 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
                        <p className="text-[10px] font-bold text-muted mt-2 uppercase tracking-widest">
                          Loading alerts...
                        </p>
                      </div>
                    ) : notifications.length > 0 ? (
                      notifications.map((notif) => (
                        <div
                          key={notif.id}
                          onClick={() => {
                            setSelectedNotification(notif);
                            markAsRead(notif.id);
                            setIsNotificationsOpen(false);
                          }}
                          className={cn(
                            "p-5 hover:bg-background/40 transition-all flex items-start gap-4 cursor-pointer relative group",
                            !notif.isRead && "bg-primary/[0.01]"
                          )}
                        >
                          {!notif.isRead && <div className="absolute left-0 top-0 bottom-0 w-1 bg-primary" />}
                          <div className="h-10 w-10 rounded-xl flex items-center justify-center shrink-0 border border-border-subtle bg-surface shadow-sm">
                            {notif.type === "Action Required" ? (
                              <LuTriangleAlert className="text-red-500" size={18} />
                            ) : notif.type === "Offer" ? (
                              <LuCircleCheck className="text-primary" size={18} />
                            ) : notif.type === "Approval" ? (
                              <LuCircleCheck className="text-emerald-500" size={18} />
                            ) : (
                              <LuInfo className="text-blue-500" size={18} />
                            )}
                          </div>

                          <div className="flex-1 min-w-0 text-left">
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <span
                                className={cn(
                                  "px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-widest",
                                  notif.type === "Action Required"
                                    ? "bg-red-50 text-red-500 border border-red-100"
                                    : notif.type === "Offer"
                                    ? "bg-primary/10 text-primary border border-primary/20"
                                    : notif.type === "Approval"
                                    ? "bg-emerald-50 text-emerald-500 border border-emerald-100"
                                    : "bg-blue-50 text-blue-500 border border-blue-100"
                                )}
                              >
                                {notif.type}
                              </span>
                              <span className="text-[8px] font-black text-muted/60 uppercase tracking-widest">
                                {notif.timestamp}
                              </span>
                            </div>
                            <h4
                              className={cn(
                                "font-display text-sm font-bold tracking-tight group-hover:text-primary transition-colors truncate",
                                !notif.isRead ? "text-foreground" : "text-muted"
                              )}
                            >
                              {notif.title}
                            </h4>
                            <p className="font-sans text-xs font-medium text-muted mt-0.5 leading-relaxed line-clamp-1">
                              {notif.description}
                            </p>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="py-16 text-center text-muted">
                        <LuBell className="mx-auto mb-3 opacity-30 text-muted" size={30} />
                        <p className="text-xs font-bold uppercase tracking-wider text-foreground">All Clear</p>
                        <p className="text-[10px] text-muted/60 mt-1">No notifications found.</p>
                      </div>
                    )}
                  </div>
                </div>
            )}
          </div>

          <div className="relative" ref={accountMenuRef}>
            {isAdmin ? (
              <button
                type="button"
                onClick={() => setIsAccountMenuOpen((prev) => !prev)}
                aria-label="Account menu"
                className="flex items-center gap-3 ml-1 sm:ml-2 pl-2.5 sm:pl-4 border-l border-border-subtle md:cursor-default cursor-pointer"
              >
                <div className="text-right hidden sm:block">
                  <p className="text-xs font-black uppercase tracking-tight leading-none text-foreground">Admin User</p>
                  <p className="text-[10px] font-bold text-amber-600 dark:text-[#fab82b] uppercase mt-1">Admin</p>
                </div>
                <div className="h-9 w-9 rounded-full bg-[#fab82b] border border-[#f5b72b] text-[#091838] flex items-center justify-center font-display text-xs font-black tracking-wider shadow-md hover:bg-[#e6a619] transition-all select-none">
                  AU
                </div>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsAccountMenuOpen((prev) => !prev)}
                aria-label="Account menu"
                className="flex items-center gap-3 ml-1 sm:ml-2 pl-2.5 sm:pl-4 border-l border-border-subtle md:cursor-default cursor-pointer"
              >
                <div className="text-right hidden sm:block">
                  <p className="text-xs font-black uppercase tracking-tight leading-none text-foreground">
                    {studentDisplayName}
                  </p>
                  <p className="text-[10px] font-bold text-primary uppercase mt-1">Student</p>
                </div>
                <div className="h-9 w-9 md:h-10 md:w-10 rounded-full bg-primary/10 border-2 border-primary/20 flex items-center justify-center font-display text-sm font-bold text-primary overflow-hidden uppercase">
                  {student?.users?.avatar_url ? (
                    <img src={student.users.avatar_url} alt={studentDisplayName} className="h-full w-full object-cover" />
                  ) : (
                    studentInitial
                  )}
                </div>
              </button>
            )}

            {isAccountMenuOpen && (
              <div className="md:hidden fixed right-3 top-16 w-56 rounded-2xl bg-surface border border-border-subtle shadow-2xl z-50 py-2 animate-in fade-in slide-in-from-top-2 duration-150">
                <div className="px-4 py-2.5 border-b border-border-subtle">
                  <p className="text-xs font-black uppercase tracking-tight text-foreground truncate">
                    {isAdmin ? "Admin User" : studentDisplayName}
                  </p>
                  <p className="text-[10px] font-bold uppercase text-primary mt-0.5">
                    {isAdmin ? "Staff / Admin" : "Student"}
                  </p>
                </div>
                {!isAdmin && (
                  <Link
                    href="/profile"
                    onClick={() => setIsAccountMenuOpen(false)}
                    className="flex items-center gap-2.5 px-4 py-3 text-xs font-bold text-foreground hover:bg-background"
                  >
                    <LuUser size={15} className="text-primary" />
                    My Profile
                  </Link>
                )}
                <Link
                  href={isAdmin ? "/admin/settings" : "/settings"}
                  onClick={() => setIsAccountMenuOpen(false)}
                  className="flex items-center gap-2.5 px-4 py-3 text-xs font-bold text-foreground hover:bg-background"
                >
                  <LuSettings size={15} className="text-muted" />
                  Settings
                </Link>
                {onSignOut && (
                  <button
                    type="button"
                    onClick={async () => {
                      setIsAccountMenuOpen(false);
                      await onSignOut();
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-3 text-xs font-bold text-red-600 hover:bg-red-50/50 text-left cursor-pointer border-t border-border-subtle"
                  >
                    <LuLogOut size={15} />
                    Sign Out
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Detailed Notification Info Modal overlay */}
      {selectedNotification &&
        mounted &&
        createPortal(
          <div className="fixed inset-0 bg-black/60 backdrop-blur-md z-[9999] flex items-center justify-center p-4 animate-in fade-in duration-300">
            <div className="bg-surface border border-border-subtle rounded-3xl w-full max-w-xl shadow-2xl overflow-hidden flex flex-col animate-in zoom-in-95 duration-300">
              <div className="px-8 py-6 border-b border-border-subtle flex items-center justify-between bg-gradient-to-r from-primary/5 to-transparent">
                <div className="flex items-center gap-3">
                  <div className="h-12 w-12 rounded-xl flex items-center justify-center border border-border-subtle bg-surface">
                    {selectedNotification.type === "Action Required" ? (
                      <LuTriangleAlert className="text-red-500" size={24} />
                    ) : selectedNotification.type === "Offer" ? (
                      <LuCircleCheck className="text-primary" size={24} />
                    ) : selectedNotification.type === "Approval" ? (
                      <LuCircleCheck className="text-emerald-500" size={24} />
                    ) : (
                      <LuInfo className="text-blue-500" size={24} />
                    )}
                  </div>
                  <div>
                    <span className="text-[10px] font-black text-primary uppercase tracking-widest font-sans">
                      Notification Details
                    </span>
                    <h3 className="text-xl font-display font-black tracking-tight text-foreground">
                      {selectedNotification.type}
                    </h3>
                  </div>
                </div>
                <button
                  onClick={() => setSelectedNotification(null)}
                  className="w-10 h-10 rounded-2xl flex items-center justify-center hover:bg-primary/10 transition-colors text-muted hover:text-foreground cursor-pointer"
                >
                  <LuX size={20} />
                </button>
              </div>

              <div className="p-8 space-y-6">
                <div className="flex items-center gap-3">
                  <span
                    className={cn(
                      "px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest",
                      selectedNotification.type === "Action Required"
                        ? "bg-red-100 text-red-600"
                        : selectedNotification.type === "Offer"
                        ? "bg-primary text-white"
                        : selectedNotification.type === "Approval"
                        ? "bg-emerald-100 text-emerald-600"
                        : "bg-blue-100 text-blue-600"
                    )}
                  >
                    {selectedNotification.type}
                  </span>
                  <span className="text-[10px] font-black text-muted uppercase tracking-widest font-sans">
                    {selectedNotification.timestamp}
                  </span>
                  {selectedNotification.priority === "high" && (
                    <span className="px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-widest bg-red-50 text-red-600 border border-red-100 font-sans">
                      High Priority
                    </span>
                  )}
                </div>

                <div className="text-left">
                  <h4 className="text-2xl font-display font-black tracking-tight text-foreground">
                    {selectedNotification.title}
                  </h4>
                  <p className="font-sans text-base font-medium text-muted mt-4 leading-relaxed whitespace-pre-line bg-background/50 border border-border-subtle p-6 rounded-2xl">
                    {selectedNotification.description}
                  </p>
                </div>
              </div>

              <div className="p-8 border-t border-border-subtle bg-background/30 flex gap-3">
                <button
                  onClick={() => setSelectedNotification(null)}
                  className="flex-1 py-3.5 rounded-xl border border-border-subtle text-xs font-black uppercase tracking-widest hover:bg-background transition-all cursor-pointer"
                >
                  Dismiss
                </button>
                {!isAdmin && selectedNotification.type === "Action Required" && (
                  <Link
                    href={
                      selectedNotification.category === "profile"
                        ? "/profile"
                        : selectedNotification.category === "offers" ||
                          selectedNotification.category === "applications"
                        ? "/progress"
                        : "/dashboard"
                    }
                    className="flex-1"
                  >
                    <button
                      onClick={() => setSelectedNotification(null)}
                      className="w-full btn-primary py-3.5 px-6 h-auto text-xs font-black uppercase tracking-widest flex items-center justify-center gap-2 cursor-pointer"
                    >
                      Take Action
                      <LuArrowRight size={14} />
                    </button>
                  </Link>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </header>
  );
}
