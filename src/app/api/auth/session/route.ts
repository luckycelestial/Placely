import { NextResponse } from "next/server";
import { handleApiError } from "@/shared/errors/api-error";
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from "@/shared/security/rate-limit";
import { serverDb } from "@/infrastructure/database/server-db";
import {
  resolveRequestAuth,
  applyAuthCookiesToResponse,
  setSessionCookiesOnResponse,
  clearSessionCookiesOnResponse,
  AUTH_COOKIE_NAME,
  extractCookieToken,
} from "@/modules/auth/server";

export const runtime = "nodejs";

/**
 * Resolves the caller's verified identity, role, and student ID server-side,
 * automatically refreshing expired access tokens via the HttpOnly refresh cookie.
 */
export async function GET(req: Request) {
  try {
    const authResult = await resolveRequestAuth(req);
    const { authUser } = authResult;

    if (!authUser) {
      const res = NextResponse.json(
        { authenticated: false, role: "guest" },
        { status: 401 }
      );
      return applyAuthCookiesToResponse(res, authResult);
    }

    const res = NextResponse.json({
      authenticated: true,
      userId: authUser.id,
      email: authUser.email,
      role: authUser.role,
      studentId: authUser.studentId,
    });
    return applyAuthCookiesToResponse(res, authResult);
  } catch (err: unknown) {
    return handleApiError(err, "Auth Session Error", { authenticated: false, role: "guest" });
  }
}

/**
 * Exchanges a verified Supabase access token (and optional refresh token) for HttpOnly
 * session cookies so browser requests authenticate and refresh without storing JWTs in localStorage.
 */
export async function POST(req: Request) {
  try {
    const rl = checkRateLimit({ key: `auth-session:${getClientIp(req)}`, limit: 20, windowMs: 60_000 });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds, { authenticated: false, role: "guest" });
    }

    const body = await req.json().catch(() => ({}));
    const accessToken = typeof body?.access_token === "string" ? body.access_token.trim() : "";
    const refreshToken = typeof body?.refresh_token === "string" ? body.refresh_token.trim() : undefined;
    const expiresIn = typeof body?.expires_in === "number" ? body.expires_in : undefined;

    if (!accessToken) {
      return NextResponse.json(
        { authenticated: false, role: "guest", error: "Missing access token" },
        { status: 400 }
      );
    }

    const syntheticReq = new Request(req.url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const { authUser } = await resolveRequestAuth(syntheticReq);

    if (!authUser) {
      return NextResponse.json(
        { authenticated: false, role: "guest", error: "Invalid or expired session token" },
        { status: 401 }
      );
    }

    const res = NextResponse.json({
      authenticated: true,
      userId: authUser.id,
      email: authUser.email,
      role: authUser.role,
      studentId: authUser.studentId,
    });

    setSessionCookiesOnResponse(res, {
      accessToken,
      refreshToken,
      expiresIn,
    });

    return res;
  } catch (err: unknown) {
    return handleApiError(err, "Auth Session Cookie Error", { authenticated: false, role: "guest" });
  }
}

/**
 * Clears HttpOnly session cookies on sign-out and revokes the active Supabase session if present.
 */
export async function DELETE(req: Request) {
  const accessToken = extractCookieToken(req, AUTH_COOKIE_NAME);
  if (accessToken) {
    await serverDb.auth.admin.signOut(accessToken, "global").catch(() => {});
  }

  const res = NextResponse.json({ authenticated: false, role: "guest" });
  clearSessionCookiesOnResponse(res);
  return res;
}
