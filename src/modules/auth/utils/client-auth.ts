import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/infrastructure/database/supabase-browser";

export async function getAuthSession() {
  return supabase.auth.getSession();
}

export async function syncAuthSessionCookies(
  session: Pick<Session, "access_token" | "refresh_token" | "expires_in">
) {
  if (typeof window === "undefined") return null;
  return fetch("/api/auth/session", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_in: session.expires_in,
    }),
  });
}

export function subscribeToAuthStateChanges(
  onSignedOut?: () => void
): () => void {
  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange((event, session) => {
    if ((event === "TOKEN_REFRESHED" || event === "SIGNED_IN") && session?.access_token) {
      void syncAuthSessionCookies(session).catch(() => {});
    } else if (event === "SIGNED_OUT") {
      if (typeof window !== "undefined") {
        localStorage.removeItem("placely-auth-token");
        localStorage.removeItem("active_student_id");
        void fetch("/api/auth/session", {
          method: "DELETE",
          credentials: "same-origin",
        }).catch(() => {});
      }
      onSignedOut?.();
    }
  });

  return () => {
    subscription.unsubscribe();
  };
}

export async function signInWithGoogleOAuth(redirectTo: string) {
  return supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo,
      queryParams: {
        hd: "sece.ac.in",
        prompt: "select_account",
      },
    },
  });
}

export async function getLinkedGitHubUsername(): Promise<string | null> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user?.identities) return null;
  const gh = data.user.identities.find((id) => id.provider === "github");
  if (!gh?.identity_data) return null;
  const d = gh.identity_data as Record<string, unknown>;
  const raw = d.user_name || d.preferred_username || d.login;
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

export async function linkGitHubIdentity(redirectTo: string) {
  return supabase.auth.linkIdentity({
    provider: "github",
    options: { redirectTo },
  });
}

export async function signOutSession() {
  if (typeof window !== "undefined") {
    localStorage.removeItem("placely-auth-token");
    localStorage.removeItem("active_student_id");
    try {
      sessionStorage.removeItem("placely_student_session_hint");
      sessionStorage.removeItem("placely_admin_session_hint");
    } catch {}
    await fetch("/api/auth/session", {
      method: "DELETE",
      credentials: "same-origin",
    }).catch(() => {});
  }
  return supabase.auth.signOut();
}
