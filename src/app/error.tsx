"use client";

import { useEffect } from "react";
import Link from "next/link";
import { LuArrowLeft, LuCircleAlert, LuRotateCcw } from "react-icons/lu";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[Placely Error Boundary]:", error);
  }, [error]);

  return (
    <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-surface border border-border-subtle rounded-3xl p-8 text-center space-y-5 shadow-xl">
        <div className="h-14 w-14 mx-auto rounded-2xl bg-red-500/10 text-red-500 flex items-center justify-center">
          <LuCircleAlert size={28} />
        </div>
        <div className="space-y-2">
          <p className="text-xs font-black uppercase tracking-widest text-red-500">Application Error</p>
          <h1 className="text-2xl font-black tracking-tight">Something went wrong</h1>
          <p className="text-sm text-muted">
            An unexpected error occurred. You can retry or return to the home screen.
          </p>
        </div>
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-black uppercase tracking-wider hover:opacity-90 transition-opacity"
          >
            <LuRotateCcw size={14} />
            <span>Try Again</span>
          </button>
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-border-subtle bg-background text-xs font-bold text-foreground hover:bg-surface transition-colors"
          >
            <LuArrowLeft size={14} />
            <span>Home</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
