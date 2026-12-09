import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { handleApiError } from "@/shared/errors/api-error";
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from "@/shared/security/rate-limit";
import { runJobProcessingCycle } from "@/infrastructure/queue";
import { processDueErasureOperations, runTransientRetentionCleanup } from "@/modules/compliance/server";
import { logStructured } from "@/shared/observability/logger";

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
    const retention = await runTransientRetentionCleanup(500);
    const erasureOps = await processDueErasureOperations();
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
