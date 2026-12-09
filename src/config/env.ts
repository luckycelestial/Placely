import { z } from "zod";

const envSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url("NEXT_PUBLIC_SUPABASE_URL must be a valid URL"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1, "NEXT_PUBLIC_SUPABASE_ANON_KEY is required"),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  DATABASE_URL: z.string().optional(),
  DIRECT_URL: z.string().optional(),
  QUEUE_SECRET_KEY: z.string().optional(),
  SHEET_SYNC_API_KEY: z.string().optional(),
  TURNSTILE_SECRET: z.string().optional(),
  NEXT_PUBLIC_APP_ENV: z
    .enum(["local", "preview", "production", "development", "test"])
    .optional()
    .default("development"),
});

export function validateEnv() {
  const result = envSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    DATABASE_URL: process.env.DATABASE_URL,
    DIRECT_URL: process.env.DIRECT_URL,
    QUEUE_SECRET_KEY: process.env.QUEUE_SECRET_KEY,
    SHEET_SYNC_API_KEY: process.env.SHEET_SYNC_API_KEY,
    TURNSTILE_SECRET: process.env.TURNSTILE_SECRET,
    NEXT_PUBLIC_APP_ENV: process.env.NEXT_PUBLIC_APP_ENV || process.env.NODE_ENV,
  });

  const isBuildPhase = process.env.NEXT_PHASE === "phase-production-build";

  if (!result.success) {
    console.error("Environment validation error:", result.error.format());
    if (process.env.NODE_ENV === "production" && !isBuildPhase) {
      throw new Error("Invalid environment variables for production deployment.");
    }
  }

  if (process.env.NODE_ENV === "production" && !isBuildPhase) {
    const missingCritical = (
      ["SUPABASE_SERVICE_ROLE_KEY", "DATABASE_URL", "QUEUE_SECRET_KEY"] as const
    ).filter((key) => !process.env[key]);
    if (missingCritical.length > 0) {
      console.warn(
        `[Env] Missing recommended production server variables: ${missingCritical.join(", ")}`
      );
    }
  }

  return result.data;
}

export const env = validateEnv();
