"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ADMIN_NAV_ITEMS, STUDENT_NAV_ITEMS } from "./nav-config";
import { cn } from "@/shared/utils/cn";
import type { PortalRole } from "./app-sidebar";

export function MobileNav({ role }: { role: PortalRole }) {
  const pathname = usePathname();
  const navItems = role === "admin" ? ADMIN_NAV_ITEMS : STUDENT_NAV_ITEMS;

  return (
    <nav
      suppressHydrationWarning
      aria-label="Mobile Navigation"
      className="fixed bottom-0 left-0 right-0 z-50 flex min-h-[64px] pb-[env(safe-area-inset-bottom)] items-center gap-1 overflow-x-auto no-scrollbar border-t border-border-subtle bg-surface/95 backdrop-blur-md px-2 pt-1 md:hidden"
    >
      {navItems.map((item) => {
        const isActive = pathname === item.href || pathname.startsWith(item.href + "/");
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "flex shrink-0 min-w-[68px] min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl px-2.5 py-1.5 text-[10px] font-semibold transition-colors",
              isActive ? "bg-primary/10 text-primary" : "text-muted hover:text-foreground"
            )}
          >
            <item.icon size={20} className={cn(isActive && "animate-in fade-in zoom-in duration-300")} />
            <span className="whitespace-nowrap truncate max-w-[76px] text-center">
              {item.title}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
