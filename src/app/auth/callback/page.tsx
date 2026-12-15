"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { setLoggedStudentId, getAuthSession, signOutSession, isAllowedInstitutionalEmail } from "@/modules/auth";
import { LuLoader, LuCircleAlert, LuLogOut } from "react-icons/lu";

export default function AuthCallbackPage() {
  const router = useRouter();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    async function handleAuthCallback() {
      try {
        const { data: { session }, error: sessionError } = await getAuthSession();
        if (sessionError) throw sessionError;

        if (!session) {
          setErrorMsg("No active session found. Please try logging in again.");
          return;
        }

        const email = session.user?.email;
        if (!email) {
          setErrorMsg("No email address returned from Google account.");
          return;
        }

        if (!isAllowedInstitutionalEmail(email)) {
          await signOutSession().catch(() => {});
          setErrorMsg(`Only @sece.ac.in institutional email accounts are allowed (${email} is not permitted).`);
          return;
        }

        const rememberMe =
          typeof window !== "undefined"
            ? localStorage.getItem("placely_remember_me") !== "false"
            : true;

        // Exchange token for an HttpOnly session cookie & resolve role/student profile
        const res = await fetch("/api/auth/session", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            access_token: session.access_token,
            refresh_token: session.refresh_token,
            expires_in: session.expires_in,
            remember_me: rememberMe,
          }),
        });
        const profile = await res.json();

        if (typeof window !== "undefined") {
          localStorage.removeItem("placely-auth-token");
        }

        if (!res.ok || !profile.authenticated || profile.role === "guest") {
          setErrorMsg(`Email ${email} is not registered in the system. Please contact your system administrator.`);
          return;
        }

        if (profile.role === "admin" || profile.role === "staff") {
          router.push("/admin/dashboard");
        } else {
          if (process.env.NEXT_PUBLIC_DISABLE_STUDENT_PORTAL === "true") {
            setErrorMsg("The student portal is currently unavailable. Please contact the placement cell.");
            return;
          }

          if (!profile.studentId) {
            setErrorMsg("Your email is registered but no student profile was found.");
            return;
          }

          setLoggedStudentId(profile.studentId);
          router.push("/dashboard");
        }
      } catch (err: unknown) {
        console.error("Auth callback error:", err);
        const message = err instanceof Error ? err.message : "An unexpected error occurred during sign-in.";
        setErrorMsg(message);
      }
    }

    handleAuthCallback();
  }, [router]);

  const handleSignOut = async () => {
    await signOutSession();
    router.push("/");
  };

  return (
    <div className="min-h-screen bg-[#0A0A0B] flex flex-col items-center justify-center p-6 text-foreground relative overflow-hidden">
      {/* Background Visuals */}
      <div className="absolute top-0 left-0 w-full h-full">
        <div className="absolute top-[30%] left-[20%] w-[500px] h-[500px] bg-primary/10 rounded-full blur-[120px]" />
        <div className="absolute bottom-[20%] right-[15%] w-[400px] h-[400px] bg-blue-500/5 rounded-full blur-[100px]" />
      </div>

      <div className="relative z-10 max-w-md w-full bg-surface/50 border border-border-subtle/50 backdrop-blur-md rounded-[32px] p-8 md:p-10 shadow-2xl text-center space-y-6">
        {errorMsg ? (
          <>
            <div className="h-16 w-16 bg-red-500/10 border border-red-500/20 text-red-500 rounded-2xl flex items-center justify-center mx-auto animate-bounce">
              <LuCircleAlert size={32} />
            </div>
            <div className="space-y-2">
              <h2 className="font-display text-xl font-black tracking-tight text-white">Sign-in Failed</h2>
              <p className="font-sans text-xs text-white/50 leading-relaxed font-semibold">{errorMsg}</p>
            </div>
            <button
              onClick={handleSignOut}
              className="w-full py-4 rounded-2xl bg-surface border border-border-subtle text-xs font-black uppercase tracking-widest hover:bg-background transition-all flex items-center justify-center gap-2 cursor-pointer text-muted hover:text-foreground"
            >
              <LuLogOut size={16} />
              Return to Login
            </button>
          </>
        ) : (
          <>
            <div className="relative h-16 w-16 flex items-center justify-center mx-auto">
              <LuLoader size={40} className="text-primary animate-spin" />
            </div>
            <div className="space-y-2">
              <h2 className="font-display text-xl font-black tracking-tight text-white">Authenticating...</h2>
              <p className="font-sans text-xs text-white/40 leading-relaxed font-medium">Verifying your Google session credentials with the placement system.</p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
