import { NextResponse } from "next/server";

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateLimitBucket>();
const MAX_BUCKETS = 10_000;
let lastPruneAt = Date.now();

function pruneExpiredBuckets(now: number, force = false) {
  if (!force && now - lastPruneAt < 60_000) return;
  lastPruneAt = now;
  for (const [key, bucket] of buckets.entries()) {
    if (bucket.resetAt <= now) {
      buckets.delete(key);
    }
  }
}

function enforceBucketCapacity(now: number) {
  if (buckets.size < MAX_BUCKETS) return;
  pruneExpiredBuckets(now, true);
  while (buckets.size >= MAX_BUCKETS) {
    const oldestKey = buckets.keys().next().value;
    if (!oldestKey) break;
    buckets.delete(oldestKey);
  }
}

export function getClientIp(req: Request): string {
  // On Vercel, x-vercel-forwarded-for is set by Vercel's edge network and cannot be spoofed by clients.
  const vercelIp = req.headers.get("x-vercel-forwarded-for");
  if (vercelIp) {
    const parts = vercelIp.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) return parts[0];
  }
  const cfIp = req.headers.get("cf-connecting-ip");
  if (cfIp && process.env.VERCEL !== "1") return cfIp.trim();
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    // Use rightmost entry appended by the trusted reverse proxy (Caddy/Cloudflare)
    // rather than leftmost client-supplied header values.
    const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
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
    enforceBucketCapacity(now);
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
