"use client";

import { AppSidebar, type PortalRole } from "../navigation/app-sidebar";
import { MobileNav } from "../navigation/mobile-nav";
import { AppHeader } from "../navigation/app-header";

interface AppShellProps {
  role: PortalRole;
  children: React.ReactNode;
  onSignOut?: () => Promise<unknown>;
  studentId?: string;
}

export function AppShell({ role, children, onSignOut, studentId }: AppShellProps) {
  return (
    <div className="flex h-screen overflow-hidden bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:rounded-xl focus:bg-primary focus:px-4 focus:py-2 focus:text-xs focus:font-black focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>
      <AppSidebar role={role} onSignOut={onSignOut} />
      <div className="flex flex-1 flex-col overflow-hidden">
        <AppHeader role={role} studentId={studentId} />
        <main id="main-content" tabIndex={-1} className="flex-1 overflow-y-auto overflow-x-hidden p-4 pb-24 md:p-6 md:pb-6 scroll-smooth focus:outline-none">
          <div className="mx-auto max-w-7xl animate-in fade-in slide-in-from-bottom-4 duration-500">
            {children}
          </div>
        </main>
        <MobileNav role={role} />
      </div>
    </div>
  );
}
