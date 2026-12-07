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
  return supabase.auth.signOut();
}
