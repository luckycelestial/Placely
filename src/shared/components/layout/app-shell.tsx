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
    <div className="flex min-h-dvh md:h-dvh md:overflow-hidden bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:rounded-xl focus:bg-primary focus:px-4 focus:py-2 focus:text-xs focus:font-black focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>
      <AppSidebar role={role} onSignOut={onSignOut} />
      <div className="flex flex-1 flex-col min-w-0 md:min-h-0 md:overflow-hidden">
        <AppHeader role={role} studentId={studentId} onSignOut={onSignOut} />
        <main id="main-content" tabIndex={-1} className="flex-1 min-w-0 overflow-x-clip p-4 pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:overflow-y-auto md:overflow-x-hidden md:p-6 md:pb-6 scroll-smooth focus:outline-none">
          <div className="mx-auto max-w-7xl w-full min-w-0 animate-in fade-in slide-in-from-bottom-4 duration-500">
            {children}
          </div>
        </main>
        <MobileNav role={role} />
      </div>
    </div>
  );
}
