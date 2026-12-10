import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { handleApiError } from "@/shared/errors/api-error";
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from "@/shared/security/rate-limit";
import "@/server/register-job-handlers";
import { runJobProcessingCycle } from "@/infrastructure/queue";
import { prisma } from "@/infrastructure/database/prisma";
import { processDueErasureOperations, runTransientRetentionCleanup } from "@/modules/compliance/server";
import { logStructured } from "@/shared/observability/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAINTENANCE_LEASE_KEY = "cron_maintenance_lease";
const MAINTENANCE_LEASE_TTL_MS = 120_000;

async function acquireMaintenanceLease(owner: string): Promise<boolean> {
  const now = new Date();
  const lockedUntil = new Date(now.getTime() + MAINTENANCE_LEASE_TTL_MS);
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    INSERT INTO public.settings (id, setting_key, setting_value_json, created_at, updated_at)
    VALUES (
      gen_random_uuid(),
      ${MAINTENANCE_LEASE_KEY},
      jsonb_build_object('owner', ${owner}::text, 'lockedUntil', ${lockedUntil.toISOString()}::text),
      NOW(),
      NOW()
    )
    ON CONFLICT (setting_key) DO UPDATE
    SET
      setting_value_json = jsonb_build_object('owner', ${owner}::text, 'lockedUntil', ${lockedUntil.toISOString()}::text),
      updated_at = NOW()
    WHERE
      public.settings.setting_value_json IS NULL
      OR COALESCE(public.settings.setting_value_json->>'lockedUntil', '') = ''
      OR (public.settings.setting_value_json->>'lockedUntil')::timestamptz < NOW()
    RETURNING id
  `;
  return rows.length > 0;
}

async function releaseMaintenanceLease(owner: string): Promise<void> {
  await prisma.$executeRaw`
    UPDATE public.settings
    SET setting_value_json = jsonb_build_object('owner', NULL, 'lockedUntil', '1970-01-01T00:00:00.000Z'),
        updated_at = NOW()
    WHERE setting_key = ${MAINTENANCE_LEASE_KEY}
      AND setting_value_json->>'owner' = ${owner}
  `;
}

function timingSafeEquals(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export async function POST(req: Request) {
  try {
    const rl = checkRateLimit({ key: `cron:${getClientIp(req)}`, limit: 30, windowMs: 60_000 });
    if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds, { ok: false });

    const authHeader = req.headers.get("authorization");
    const secretKey = process.env.QUEUE_SECRET_KEY;

    if (!secretKey) {
      console.error("[Cron Auth] Critical: QUEUE_SECRET_KEY is not configured.");
      return NextResponse.json({ ok: false, error: "Server authentication misconfigured." }, { status: 500 });
    }

    const expectedHeader = `Bearer ${secretKey}`;
    if (!authHeader || !timingSafeEquals(authHeader, expectedHeader)) {
      return NextResponse.json({ ok: false, error: "Unauthorized: Missing or invalid secret key" }, { status: 401 });
    }

    const result = await runJobProcessingCycle(25);
    const leaseOwner = crypto.randomUUID();
    const leaseAcquired = await acquireMaintenanceLease(leaseOwner);

    let retention = {
      deletedReadNotifications: 0,
      deletedFinishedJobs: 0,
      hasMoreNotifications: false,
      hasMoreJobs: false,
      skippedDueToLease: !leaseAcquired,
    };
    let erasureOps = { processed: 0, succeeded: 0, failed: 0 };

    if (leaseAcquired) {
      try {
        const cleanupResult = await runTransientRetentionCleanup(500);
        retention = { ...cleanupResult, skippedDueToLease: false };
        erasureOps = await processDueErasureOperations();
      } finally {
        await releaseMaintenanceLease(leaseOwner).catch((err) => {
          console.error("[Cron Lease] Failed to release maintenance lease:", err);
        });
      }
    }

    logStructured({
      severity: "info",
      operation: "cron.retention_cleanup",
      route: "/api/cron/process-jobs",
      meta: { ...retention, erasureOps },
    });
    return NextResponse.json({ ok: true, ...result, retention, erasureOps });
  } catch (error: unknown) {
    return handleApiError(error, "Cron Job Process Error", { ok: false });
  }
}

// Support GET for standard Cloudflare Cron or Vercel Cron invocation
export async function GET(req: Request) {
  return POST(req);
}
