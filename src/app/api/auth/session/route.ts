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
  REFRESH_COOKIE_NAME,
  extractCookieToken,
  isAllowedInstitutionalEmail,
} from "@/modules/auth/server";

export const runtime = "nodejs";

/**
 * Resolves the caller's verified identity, role, and student ID server-side,
 * automatically refreshing expired access tokens via the HttpOnly refresh cookie.
 */
export async function GET(req: Request) {
  try {
    const rl = checkRateLimit({ key: `auth-session-get:${getClientIp(req)}`, limit: 60, windowMs: 60_000 });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds, { authenticated: false, role: "guest" });
    }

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

function resolveExpectedOrigin(req: Request): string {
  const reqUrl = new URL(req.url);
  const forwardedProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || req.headers.get("host")?.split(",")[0]?.trim() || reqUrl.host;
  const proto = forwardedProto || reqUrl.protocol.replace(/:$/, "");
  return `${proto}://${host}`;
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

    const origin = req.headers.get("origin");
    if (origin) {
      const expectedOrigin = resolveExpectedOrigin(req);
      if (origin !== expectedOrigin) {
        return NextResponse.json(
          { authenticated: false, role: "guest", error: "Cross-origin session mutation rejected" },
          { status: 403 }
        );
      }
    }

    const body = await req.json().catch(() => ({}));
    const accessToken = typeof body?.access_token === "string" ? body.access_token.trim() : "";
    const rawRefreshToken = typeof body?.refresh_token === "string" ? body.refresh_token.trim() : undefined;
    if (rawRefreshToken !== undefined && (rawRefreshToken.length < 10 || rawRefreshToken.length > 2048 || /\s/.test(rawRefreshToken))) {
      return NextResponse.json(
        { authenticated: false, role: "guest", error: "Invalid refresh token format" },
        { status: 400 }
      );
    }
    const refreshToken = rawRefreshToken;
    const rawExpiresIn = typeof body?.expires_in === "number" && Number.isFinite(body.expires_in) ? body.expires_in : undefined;
    const expiresIn = rawExpiresIn !== undefined ? Math.max(60, Math.min(86_400, Math.floor(rawExpiresIn))) : undefined;
    const rememberMe = body?.remember_me !== false;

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

    if (!isAllowedInstitutionalEmail(authUser.email)) {
      return NextResponse.json(
        {
          authenticated: false,
          role: "guest",
          error: "Only @sece.ac.in institutional email accounts are allowed.",
        },
        { status: 403 }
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
      rememberMe,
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
  const rl = checkRateLimit({ key: `auth-session-del:${getClientIp(req)}`, limit: 20, windowMs: 60_000 });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl.retryAfterSeconds, { authenticated: false, role: "guest" });
  }

  let accessToken = extractCookieToken(req, AUTH_COOKIE_NAME);
  if (!accessToken) {
    const refreshToken = extractCookieToken(req, REFRESH_COOKIE_NAME);
    if (refreshToken) {
      const refreshed = await serverDb.auth.refreshSession({ refresh_token: refreshToken }).catch(() => null);
      accessToken = refreshed?.data?.session?.access_token ?? null;
    }
  }
  if (accessToken) {
    await serverDb.auth.admin.signOut(accessToken, "global").catch(() => {});
  }

  const res = NextResponse.json({ authenticated: false, role: "guest" });
  clearSessionCookiesOnResponse(res);
  return res;
}
