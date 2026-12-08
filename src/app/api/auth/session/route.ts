import { NextResponse } from "next/server";
import { handleApiError } from "@/shared/errors/api-error";
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from "@/shared/security/rate-limit";
import { AUTH_COOKIE_NAME, getAuthenticatedUser } from "@/modules/auth/server";

export const runtime = "nodejs";

/**
 * Resolves the caller's verified identity, role, and student ID server-side
 * without exposing raw database queries to browser Supabase clients.
 */
export async function GET(req: Request) {
  try {
    const authUser = await getAuthenticatedUser(req);
    if (!authUser) {
      return NextResponse.json(
        { authenticated: false, role: "guest" },
        { status: 401 }
      );
    }

    return NextResponse.json({
      authenticated: true,
      userId: authUser.id,
      email: authUser.email,
      role: authUser.role,
      studentId: authUser.studentId,
    });
  } catch (err: unknown) {
    return handleApiError(err, "Auth Session Error", { authenticated: false, role: "guest" });
  }
}

/**
 * Exchanges a verified Supabase access token for an HttpOnly session cookie
 * so browser requests authenticate without storing JWTs in localStorage.
 */
export async function POST(req: Request) {
  try {
    const rl = checkRateLimit({ key: `auth-session:${getClientIp(req)}`, limit: 20, windowMs: 60_000 });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds, { authenticated: false, role: "guest" });
    }

    const body = await req.json().catch(() => ({}));
    const accessToken = typeof body?.access_token === "string" ? body.access_token.trim() : "";

    if (!accessToken) {
      return NextResponse.json(
        { authenticated: false, role: "guest", error: "Missing access token" },
        { status: 400 }
      );
    }

    const syntheticReq = new Request(req.url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const authUser = await getAuthenticatedUser(syntheticReq);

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

    res.cookies.set(AUTH_COOKIE_NAME, accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    return res;
  } catch (err: unknown) {
    return handleApiError(err, "Auth Session Cookie Error", { authenticated: false, role: "guest" });
  }
}

/**
 * Clears the HttpOnly session cookie on sign-out.
 */
export async function DELETE() {
  const res = NextResponse.json({ authenticated: false, role: "guest" });
  res.cookies.set(AUTH_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}
