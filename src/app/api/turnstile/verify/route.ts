import { NextResponse } from "next/server";
import { handleApiError } from "@/shared/errors/api-error";
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from "@/shared/security/rate-limit";
import { verifyTurnstileToken } from "@/infrastructure/integrations";

const ALLOWED_TURNSTILE_ACTIONS = new Set([
  "login",
  "job_apply",
  "offer_accept",
  "profile_update",
  "document_upload",
]);

export async function POST(req: Request) {
  try {
    const rl = checkRateLimit({ key: `turnstile:${getClientIp(req)}`, limit: 20, windowMs: 60_000 });
    if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds, { ok: false });

    const body = await req.json();
    const { token, action } = body;
    const remoteIp = getClientIp(req);

    if (!token || typeof action !== "string" || !ALLOWED_TURNSTILE_ACTIONS.has(action)) {
      return NextResponse.json(
        { ok: false, error: "Invalid or missing Turnstile token or action" },
        { status: 400 }
      );
    }

    const result = await verifyTurnstileToken({
      token,
      expectedAction: action,
      remoteIp
    });

    if (!result.success) {
      return NextResponse.json(
        { ok: false, error: result.error || "Bot verification failed" },
        { status: 403 }
      );
    }

    return NextResponse.json({ ok: true, action: result.action });
  } catch (error: unknown) {
    return handleApiError(error, "Turnstile Verify Error", { ok: false });
  }
}
