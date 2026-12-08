import { supabase } from "@/infrastructure/database/supabase-browser";

export async function getAuthSession() {
  return supabase.auth.getSession();
}

export async function signInWithGoogleOAuth(redirectTo: string) {
  return supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo },
  });
}

export async function signOutSession() {
  if (typeof window !== "undefined") {
    localStorage.removeItem("placely-auth-token");
    localStorage.removeItem("active_student_id");
    await fetch("/api/auth/session", {
      method: "DELETE",
      credentials: "same-origin",
    }).catch(() => {});
  }
  return supabase.auth.signOut();
}
