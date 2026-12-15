"use client";

import { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { LuCircleHelp, LuSparkles } from "react-icons/lu";
import { TurnstileWidget, type TurnstileWidgetRef, signInWithGoogleOAuth } from "@/modules/auth";
import { toast } from "sonner";

export default function TenantEntryPage() {
  const router = useRouter();
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [hasTurnstilePass, setHasTurnstilePass] = useState(false);
  const [checkingTurnstilePass, setCheckingTurnstilePass] = useState(true);
  const [rememberMe, setRememberMe] = useState(true);
  const turnstileRef = useRef<TurnstileWidgetRef>(null);
  const passExchangeRef = useRef<Promise<boolean> | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setRememberMe(localStorage.getItem("placely_remember_me") !== "false");

    const hasOAuthParams =
      window.location.hash.includes("access_token=") ||
      new URLSearchParams(window.location.search).has("code");
    if (hasOAuthParams) {
      router.replace(`/auth/callback${window.location.search}${window.location.hash}`);
      return;
    }

    fetch("/api/turnstile/verify", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.verified) {
          setHasTurnstilePass(true);
        }
      })
      .catch(() => {})
      .finally(() => setCheckingTurnstilePass(false));
  }, [router]);

  const exchangeTurnstileToken = (token: string, action: string): Promise<boolean> => {
    if (passExchangeRef.current) {
      return passExchangeRef.current;
    }
    const promise = (async () => {
      try {
        const res = await fetch("/api/turnstile/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ token, action }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || "Security verification failed");
        }
        setHasTurnstilePass(true);
        return true;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Security verification failed";
        toast.error(msg);
        turnstileRef.current?.reset();
        setTurnstileToken("");
        return false;
      } finally {
        passExchangeRef.current = null;
      }
    })();
    passExchangeRef.current = promise;
    return promise;
  };

  const verifyBotProtection = async (action: string) => {
    if (hasTurnstilePass) {
      return true;
    }
    if (passExchangeRef.current) {
      return passExchangeRef.current;
    }
    if (!turnstileToken) {
      toast.error("Please complete the Cloudflare security verification.");
      return false;
    }
    return exchangeTurnstileToken(turnstileToken, action);
  };

  const handleGoogleSignIn = async () => {
    setIsLoggingIn(true);
    try {
      if (typeof window !== "undefined") {
        localStorage.setItem("placely_remember_me", String(rememberMe));
      }
      const verified = await verifyBotProtection("login");
      if (!verified) {
        setIsLoggingIn(false);
        return;
      }

      const { error } = await signInWithGoogleOAuth(window.location.origin + "/auth/callback");
      if (error) throw error;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to initialize Google Sign-in.";
      toast.error(msg);
      setIsLoggingIn(false);
    }
  };

  return (
    <div className="min-h-dvh lg:min-h-screen bg-background flex flex-col lg:flex-row font-sans selection:bg-primary/20 text-foreground overflow-x-hidden max-w-full">
      {/* Left Section: Large Brand Hero */}
      <div className="order-1 relative w-full lg:w-[55%] min-h-[46dvh] lg:min-h-0 bg-[#0A0A0B] flex flex-col justify-center px-6 pt-10 pb-14 sm:p-8 lg:p-24 overflow-hidden lg:border-r border-white/5">
        <div className="absolute top-0 left-0 w-full h-full pointer-events-none">
          <div className="absolute top-[20%] left-[10%] w-[500px] h-[500px] bg-primary/20 rounded-full blur-[140px] animate-pulse" />
          <div className="absolute bottom-[10%] right-[5%] w-[400px] h-[400px] bg-blue-500/10 rounded-full blur-[120px]" />
          <div
            className="absolute top-0 left-0 w-full h-full opacity-[0.03]"
            style={{ backgroundImage: "radial-gradient(#fff 1px, transparent 1px)", backgroundSize: "40px 40px" }}
          />
        </div>

        <div className="relative z-10 space-y-4 lg:space-y-12 max-w-2xl">
          <div className="space-y-3 lg:space-y-6">
            <h1 className="text-[2.15rem] sm:text-5xl lg:text-7xl font-black text-white tracking-tighter leading-[0.95] lg:leading-[0.9] animate-in fade-in slide-in-from-left-6 duration-1000 delay-100">
              The Future of <br />
              <span className="text-primary">Campus Hiring.</span>
            </h1>
            <p className="text-white/60 text-sm sm:text-lg lg:text-xl font-medium max-w-lg leading-relaxed animate-in fade-in slide-in-from-left-8 duration-1000 delay-200">
              Experience a unified placement ecosystem designed for the next generation of talent and recruiters.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 sm:flex sm:flex-wrap sm:items-center sm:gap-8 pt-1 sm:pt-0 animate-in fade-in slide-in-from-left-10 duration-1000 delay-300">
            <div className="space-y-0.5 sm:space-y-1 border-r border-white/10 pr-2 sm:border-r-0 sm:pr-0">
              <p className="text-white text-xl sm:text-2xl font-black">10k+</p>
              <p className="text-white/45 text-[10px] sm:text-xs font-bold uppercase tracking-wider sm:tracking-widest">Active Students</p>
            </div>
            <div className="hidden sm:block h-10 w-px bg-white/10" />
            <div className="space-y-0.5 sm:space-y-1 border-r border-white/10 pr-2 sm:border-r-0 sm:pr-0">
              <p className="text-white text-xl sm:text-2xl font-black">500+</p>
              <p className="text-white/45 text-[10px] sm:text-xs font-bold uppercase tracking-wider sm:tracking-widest">Global Partners</p>
            </div>
            <div className="hidden sm:block h-10 w-px bg-white/10" />
            <div className="space-y-0.5 sm:space-y-1">
              <p className="text-white text-xl sm:text-2xl font-black">95%</p>
              <p className="text-white/45 text-[10px] sm:text-xs font-bold uppercase tracking-wider sm:tracking-widest">Placement Rate</p>
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-2.5 text-white/35 lg:mt-0 lg:absolute lg:bottom-12 lg:left-24 animate-in fade-in duration-1000 delay-1000">
          <LuSparkles size={16} className="sm:w-5 sm:h-5" />
          <span className="text-[10px] font-black uppercase tracking-[0.25em] sm:tracking-[0.3em]">Precision Orchestrated</span>
        </div>
      </div>

      {/* Right Section: Login Area */}
      <div className="order-2 relative z-20 -mt-5 lg:mt-0 w-full lg:w-[45%] flex-1 lg:flex-none flex flex-col justify-center px-6 pt-6 pb-6 sm:p-8 lg:p-20 bg-background rounded-t-[28px] lg:rounded-none shadow-[0_-12px_32px_rgba(0,0,0,0.18)] lg:shadow-none lg:border-l border-border-subtle">
        <div className="max-w-[420px] mx-auto w-full space-y-4 sm:space-y-8">
          <div className="space-y-3 sm:space-y-6 flex flex-col items-center text-center">
            <div className="flex flex-row items-center justify-center gap-3 sm:gap-4 animate-in fade-in slide-in-from-bottom-8 duration-1000">
              <img src="/placely.png" alt="Placely Logo" className="h-14 w-14 sm:h-28 sm:w-28 object-contain shrink-0" />
              <span className="text-4xl sm:text-6xl font-black tracking-tighter text-foreground leading-none">
                Placely
              </span>
            </div>
            <div className="space-y-1">
              <h2 className="text-sm sm:text-base font-bold tracking-tight text-muted">
                Sign in with your <span className="text-foreground">@sece.ac.in</span> account
              </h2>
            </div>
          </div>

          <div className="space-y-4 sm:space-y-6">
            {/* Google Sign-in Button */}
            <button
              onClick={handleGoogleSignIn}
              disabled={isLoggingIn}
              className="w-full h-13 sm:h-14 flex items-center justify-center gap-3.5 sm:gap-4 rounded-2xl sm:rounded-[20px] bg-white text-slate-800 border border-slate-200 hover:border-slate-300 shadow-sm text-xs sm:text-sm font-black uppercase tracking-widest transition-all transform active:scale-[0.98] hover:shadow-md cursor-pointer disabled:opacity-75"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                />
              </svg>
              <span>Continue with Google</span>
            </button>

            {/* Remember Me */}
            <label className="flex items-center gap-2.5 text-xs font-semibold text-muted cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => {
                  const next = e.target.checked;
                  setRememberMe(next);
                  if (typeof window !== "undefined") {
                    localStorage.setItem("placely_remember_me", String(next));
                  }
                }}
                className="h-4 w-4 rounded border-border-subtle accent-primary cursor-pointer"
              />
              <span>Remember me on this device</span>
            </label>

            {/* Cloudflare Turnstile Bot Protection (cached for 30 minutes after verification) */}
            {!checkingTurnstilePass && !hasTurnstilePass && (
              <div className="py-1">
                <TurnstileWidget
                  ref={turnstileRef}
                  action="login"
                  onSuccess={(tok) => {
                    setTurnstileToken(tok);
                    void exchangeTurnstileToken(tok, "login");
                  }}
                  onError={() => setTurnstileToken("")}
                  onExpire={() => setTurnstileToken("")}
                  theme="dark"
                />
              </div>
            )}
          </div>

          <div className="flex items-center justify-between pt-4">
            <button
              type="button"
              onClick={() =>
                toast.info("Use your institutional Google Workspace account with 'Continue with Google' above.")
              }
              className="text-[10px] font-black uppercase tracking-widest text-muted hover:text-primary transition-colors cursor-pointer"
            >
              Enterprise SSO
            </button>
            <button
              type="button"
              onClick={() =>
                toast.info("For account registration or sign-in help, contact your campus placement coordinator.")
              }
              className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-muted hover:text-primary transition-colors cursor-pointer"
            >
              <LuCircleHelp size={14} />
              Help Center
            </button>
          </div>
        </div>

        <div className="mt-7 lg:mt-0 lg:absolute lg:bottom-6 lg:left-1/2 lg:-translate-x-1/2 text-center space-y-1.5 sm:space-y-2 w-full lg:w-auto px-2">
          <div className="flex items-center justify-center gap-4 text-[10px] font-black uppercase tracking-widest text-muted">
            <a href="/privacy" className="hover:text-primary transition-colors">
              Privacy Policy
            </a>
            <span aria-hidden="true">•</span>
            <a href="/terms" className="hover:text-primary transition-colors">
              Terms of Service
            </a>
          </div>
          <p className="text-[9px] font-black uppercase tracking-[0.2em] opacity-40">
            Powered by Placely Unified Infrastructure
          </p>
        </div>
      </div>
    </div>
  );
}
