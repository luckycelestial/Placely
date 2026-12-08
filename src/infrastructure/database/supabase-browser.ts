import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54321';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key';

// Global singleton pattern to prevent multiple GoTrueClient instances during Turbopack HMR
const globalForSupabase = globalThis as unknown as {
  supabaseClient?: SupabaseClient;
};

export const supabase: SupabaseClient =
  globalForSupabase.supabaseClient ??
  createBrowserClient(supabaseUrl, supabaseAnonKey);

if (process.env.NODE_ENV !== 'production') {
  globalForSupabase.supabaseClient = supabase;
}
