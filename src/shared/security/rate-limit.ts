import { NextResponse } from "next/server";

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateLimitBucket>();
let lastPruneAt = Date.now();

function pruneExpiredBuckets(now: number) {
  if (now - lastPruneAt < 60_000) return;
  lastPruneAt = now;
  for (const [key, bucket] of buckets.entries()) {
    if (bucket.resetAt <= now) {
      buckets.delete(key);
    }
  }
}

export function getClientIp(req: Request): string {
  const cfIp = req.headers.get("cf-connecting-ip");
  if (cfIp) return cfIp.trim();
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  const realIp = req.headers.get("x-real-ip");
  if (realIp) return realIp.trim();
  return "local";
}

/**
 * Lightweight sliding-window rate limiter for single-instance / modular-monolith deployments.
 * Can be swapped to Redis/Upstash or Cloudflare WAF Rate Limiting without changing route callers.
 */
export function checkRateLimit(params: {
  key: string;
  limit: number;
  windowMs?: number;
}): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const now = Date.now();
  const windowMs = params.windowMs ?? 60_000;
  pruneExpiredBuckets(now);

  const existing = buckets.get(params.key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(params.key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: Math.max(0, params.limit - 1), retryAfterSeconds: 0 };
  }

  if (existing.count >= params.limit) {
    const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, params.limit - existing.count),
    retryAfterSeconds: 0,
  };
}

export function rateLimitExceededResponse(retryAfterSeconds: number, extraPayload: Record<string, unknown> = {}) {
  return NextResponse.json(
    {
      success: false,
      error: `Too many requests. Please try again in ${retryAfterSeconds}s.`,
      ...extraPayload,
    },
    {
      status: 429,
      headers: { "Retry-After": String(retryAfterSeconds) },
    }
  );
}
