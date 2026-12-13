"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { LuDownload, LuShare, LuX } from "react-icons/lu";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const DISMISS_KEY = "placely_pwa_install_dismissed";

export function PwaInstallPrompt() {
  const pathname = usePathname();
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

    if (isStandalone) return;
    if (sessionStorage.getItem(DISMISS_KEY) === "1") return;

    const ua = window.navigator.userAgent;
    const isMobile = /Android|iPhone|iPad|iPod/i.test(ua);
    if (!isMobile) return;

    const isIos = /iPhone|iPad|iPod/i.test(ua);
    const isIosSafari = isIos && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua);

    if (isIosSafari) {
      setShowIosGuide(true);
      setDismissed(false);
      return;
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setDismissed(false);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setDismissed(true);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const handleDismiss = () => {
    setDismissed(true);
    if (typeof window !== "undefined") {
      sessionStorage.setItem(DISMISS_KEY, "1");
    }
  };

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    setDeferredPrompt(null);
    if (choice.outcome === "accepted") {
      setDismissed(true);
    }
  };

  if (dismissed || (!deferredPrompt && !showIosGuide)) {
    return null;
  }

  const bottomOffset = pathname === "/" ? "bottom-4" : "bottom-20";

  return (
    <div
      role="dialog"
      aria-label="Install Placely App"
      className={`fixed ${bottomOffset} inset-x-3 z-50 md:hidden rounded-2xl border border-border-subtle bg-surface/95 backdrop-blur-md p-3.5 shadow-xl animate-in fade-in slide-in-from-bottom-4 duration-300`}
    >
      <div className="flex items-start gap-3">
        <img
          src="/icons/icon-192x192.png"
          alt="Placely"
          className="h-11 w-11 rounded-xl shrink-0 border border-border-subtle object-cover"
        />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-black tracking-tight text-foreground">
            Install Placely App
          </p>
          {showIosGuide ? (
            <p className="mt-0.5 text-xs text-muted leading-snug flex flex-wrap items-center gap-1">
              <span>Tap</span>
              <LuShare className="inline h-3.5 w-3.5 text-primary shrink-0" />
              <span>then <strong>Add to Home Screen</strong> to use without the browser bar.</span>
            </p>
          ) : (
            <p className="mt-0.5 text-xs text-muted leading-snug">
              Open full-screen like a native app without the browser address bar.
            </p>
          )}
          {!showIosGuide && deferredPrompt && (
            <div className="mt-2.5 flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleInstall()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-black uppercase tracking-wider text-primary-foreground shadow-sm active:scale-[0.98] cursor-pointer"
              >
                <LuDownload className="h-3.5 w-3.5" />
                Install App
              </button>
              <button
                type="button"
                onClick={handleDismiss}
                className="rounded-xl px-3 py-2 text-xs font-bold text-muted hover:text-foreground cursor-pointer"
              >
                Not now
              </button>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss install prompt"
          className="p-1 text-muted hover:text-foreground rounded-lg cursor-pointer shrink-0"
        >
          <LuX className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
