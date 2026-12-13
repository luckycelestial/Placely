import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "crypto";

export const TURNSTILE_PASS_COOKIE = "placely_turnstile_pass";
export const TURNSTILE_PASS_TTL_SECONDS = 30 * 60; // 30 minutes

function getExpectedTurnstileHostnames(): Set<string> {
  const configured = process.env.TURNSTILE_HOSTNAMES;
  if (configured !== undefined) {
    return new Set(
      configured
        .split(",")
        .map((h) => h.trim())
        .filter(Boolean)
    );
  }

  const defaults = new Set<string>(["localhost", "127.0.0.1"]);
  for (const raw of [
    process.env.VERCEL_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.NEXT_PUBLIC_APP_URL,
  ]) {
    if (!raw) continue;
    try {
      const normalized = raw.includes("://") ? raw : `https://${raw}`;
      const hostname = new URL(normalized).hostname;
      if (hostname) defaults.add(hostname);
    } catch {
      // Ignore malformed optional URL env vars
    }
  }
  return defaults;
}

export interface TurnstileVerifyResult {
  success: boolean;
  error?: string;
  hostname?: string;
  action?: string;
}

/**
 * Canonical Cloudflare Turnstile server-side Siteverify.
 * Never called from client; runs strictly on Node.js server.
 */
export async function verifyTurnstileToken(params: {
  token: string | null | undefined;
  expectedAction: string;
  remoteIp?: string;
}): Promise<TurnstileVerifyResult> {
  const { token, expectedAction, remoteIp } = params;

  if (!token || typeof token !== "string" || token.length === 0 || token.length > 2048) {
    return { success: false, error: "Invalid Turnstile response token" };
  }

  const secret = process.env.TURNSTILE_SECRET;
  if (!secret) {
    console.error("[Turnstile] TURNSTILE_SECRET is missing from environment");
    return { success: false, error: "Turnstile secret configuration missing" };
  }

  const expectedHostnames = getExpectedTurnstileHostnames();
  if (expectedHostnames.size === 0) {
    console.error("[Turnstile] TURNSTILE_HOSTNAMES allowlist is empty");
    return { success: false, error: "Turnstile hostname allowlist empty" };
  }

  try {
    const postBody = new URLSearchParams({
      secret,
      response: token,
      ...(remoteIp ? { remoteip: remoteIp } : {})
    });

    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(10_000),
      body: postBody
    });

    if (!res.ok) {
      console.error(`[Turnstile] Siteverify returned HTTP ${res.status}`);
      return { success: false, error: `Siteverify error HTTP ${res.status}` };
    }

    const result = await res.json();

    if (!result || result.success !== true) {
      const errorCodes = Array.isArray(result?.["error-codes"]) ? result["error-codes"].join(", ") : "verification_failed";
      console.warn(`[Turnstile] Verification failed:`, errorCodes);
      return { success: false, error: `Bot verification failed: ${errorCodes}` };
    }

    if (
      process.env.APP_ENV === "test" &&
      secret === "1x0000000000000000000000000000000AA" &&
      result.success === true
    ) {
      return {
        success: true,
        hostname: result.hostname || "localhost",
        action: expectedAction,
      };
    }

    if (result.action !== expectedAction) {
      console.warn(`[Turnstile] Action mismatch: expected '${expectedAction}', received '${result.action}'`);
      return { success: false, error: "Action verification mismatch" };
    }

    if (!expectedHostnames.has(result.hostname)) {
      console.warn(`[Turnstile] Hostname mismatch: '${result.hostname}' not in allowlist`, Array.from(expectedHostnames));
      return { success: false, error: "Hostname not authorized" };
    }

    return {
      success: true,
      hostname: result.hostname,
      action: result.action
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Network/timeout failure";
    console.error(`[Turnstile] Verification exception:`, msg);
    // Fail closed
    return { success: false, error: "Bot verification service unavailable" };
  }
}

function getPassSigningKey(): string | null {
  return process.env.TURNSTILE_SECRET || null;
}

function signPassPayload(payload: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(`placely:turnstile-pass:v1:${payload}`)
    .digest("hex");
}

export function createTurnstilePassToken(ttlSeconds = TURNSTILE_PASS_TTL_SECONDS): {
  token: string;
  expiresAt: number;
} | null {
  const secret = getPassSigningKey();
  if (!secret) return null;

  const expiresAt = Date.now() + ttlSeconds * 1000;
  const nonce = randomBytes(12).toString("hex");
  const payload = `${expiresAt}.${nonce}`;
  const sig = signPassPayload(payload, secret);
  return { token: `${payload}.${sig}`, expiresAt };
}

export function verifyTurnstilePassToken(cookieValue: string | null | undefined): {
  valid: boolean;
  expiresAt?: number;
} {
  if (!cookieValue || typeof cookieValue !== "string") {
    return { valid: false };
  }
  const secret = getPassSigningKey();
  if (!secret) {
    return { valid: false };
  }

  const parts = cookieValue.split(".");
  if (parts.length !== 3) {
    return { valid: false };
  }

  const [expiresAtStr, nonce, providedSig] = parts;
  const expiresAt = Number(expiresAtStr);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now() || !nonce || !providedSig) {
    return { valid: false };
  }

  const expectedSig = signPassPayload(`${expiresAtStr}.${nonce}`, secret);
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { valid: false };
  }

  return { valid: true, expiresAt };
}
