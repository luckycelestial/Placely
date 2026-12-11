import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { handleApiError } from "@/shared/errors/api-error";
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from "@/shared/security/rate-limit";
import {
  verifyTurnstileToken,
  createTurnstilePassToken,
  verifyTurnstilePassToken,
  TURNSTILE_PASS_COOKIE,
  TURNSTILE_PASS_TTL_SECONDS,
} from "@/infrastructure/integrations";

const ALLOWED_TURNSTILE_ACTIONS = new Set([
  "login",
  "job_apply",
  "offer_accept",
  "profile_update",
  "document_upload",
]);

export async function GET() {
  try {
    const cookieStore = await cookies();
    const passCookie = cookieStore.get(TURNSTILE_PASS_COOKIE)?.value;
    const status = verifyTurnstilePassToken(passCookie);
    return NextResponse.json({
      ok: true,
      verified: status.valid,
      expiresAt: status.expiresAt ?? null,
    });
  } catch (error: unknown) {
    return handleApiError(error, "Turnstile Status Error", { ok: false, verified: false });
  }
}

export async function POST(req: Request) {
  try {
    const rl = checkRateLimit({ key: `turnstile:${getClientIp(req)}`, limit: 20, windowMs: 60_000 });
    if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds, { ok: false });

    const body = await req.json();
    const { token, action } = body;
    const remoteIp = getClientIp(req);

    if (typeof action !== "string" || !ALLOWED_TURNSTILE_ACTIONS.has(action)) {
      return NextResponse.json(
        { ok: false, error: "Invalid or missing Turnstile token or action" },
        { status: 400 }
      );
    }

    const cookieStore = await cookies();
    const existingPass = verifyTurnstilePassToken(cookieStore.get(TURNSTILE_PASS_COOKIE)?.value);
    if (existingPass.valid) {
      return NextResponse.json({ ok: true, action, cached: true, expiresAt: existingPass.expiresAt });
    }

    if (!token || typeof token !== "string") {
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

    const res = NextResponse.json({ ok: true, action: result.action });
    const pass = createTurnstilePassToken(TURNSTILE_PASS_TTL_SECONDS);
    if (pass) {
      res.cookies.set(TURNSTILE_PASS_COOKIE, pass.token, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: TURNSTILE_PASS_TTL_SECONDS,
      });
    }
    return res;
  } catch (error: unknown) {
    return handleApiError(error, "Turnstile Verify Error", { ok: false });
  }
}
