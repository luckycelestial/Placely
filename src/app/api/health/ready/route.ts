import { NextResponse } from "next/server";
import { prisma } from "@/infrastructure/database/prisma";
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from "@/shared/security/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const READINESS_TIMEOUT_MS = 2_500;

export async function checkDatabaseReadiness(): Promise<{ ok: boolean; latencyMs: number }> {
  const startedAt = performance.now();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  try {
    const queryPromise = prisma.$queryRaw`SELECT 1`;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => reject(new Error("Readiness probe timed out")), READINESS_TIMEOUT_MS);
    });
    await Promise.race([queryPromise, timeoutPromise]);
    return {
      ok: true,
      latencyMs: Number((performance.now() - startedAt).toFixed(2)),
    };
  } catch {
    return {
      ok: false,
      latencyMs: Number((performance.now() - startedAt).toFixed(2)),
    };
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

export async function GET(req: Request) {
  const rl = checkRateLimit({ key: `health-ready:${getClientIp(req)}`, limit: 60, windowMs: 60_000 });
  if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds, { status: "rate_limited" });

  const db = await checkDatabaseReadiness();
  if (!db.ok) {
    return NextResponse.json(
      {
        status: "not_ready",
        service: "placely",
        checks: { database: "unavailable" },
        timestamp: new Date().toISOString(),
      },
      {
        status: 503,
        headers: { "Cache-Control": "no-store, max-age=0" },
      }
    );
  }

  return NextResponse.json(
    {
      status: "ready",
      service: "placely",
      checks: { database: "ok" },
      dbLatencyMs: db.latencyMs,
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store, max-age=0" },
    }
  );
}
