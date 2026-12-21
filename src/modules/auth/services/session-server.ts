import "server-only";
import crypto from "node:crypto";
import { createClient, type User as SupabaseAuthUser } from "@supabase/supabase-js";
import type { NextResponse } from "next/server";
import { serverDb } from "@/infrastructure/database/server-db";
import {
  findUserByEmail,
  findUserById,
  mapDbRoleToUserRole,
  provisionSeceStudentAccount,
} from "../repositories/user-repo";
import type { AuthenticatedUser } from "../types";
import { isAllowedInstitutionalEmail } from "../utils/domain-policy";

export const AUTH_COOKIE_NAME = "placely-access-token";
export const REFRESH_COOKIE_NAME = "placely-refresh-token";
export const REMEMBER_ME_COOKIE_NAME = "placely-remember-me";

const DEFAULT_ACCESS_MAX_AGE_SECONDS = 60 * 60; // 1 hour (matches standard Supabase JWT expiry)
const REFRESH_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days
const RECENT_REFRESH_TTL_MS = 5_000;

export interface RefreshedSessionTokens {
  user: SupabaseAuthUser;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface ResolvedRequestAuth {
  authUser: AuthenticatedUser | null;
  refreshedSession?: {
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
    rememberMe?: boolean;
  };
  clearCookies?: boolean;
}

const inflightRefreshes = new Map<string, Promise<RefreshedSessionTokens | null>>();
const recentRefreshes = new Map<string, { result: RefreshedSessionTokens; expiresAt: number }>();

const JWKS_CACHE_TTL_MS = 60 * 60_000;
const JWKS_REFRESH_COOLDOWN_MS = 60_000;
let jwksKeysCache: { keys: Map<string, crypto.KeyObject>; fetchedAt: number } | null = null;

async function getSupabaseJwksKey(kid: string, supabaseUrl: string): Promise<crypto.KeyObject | null> {
  const now = Date.now();
  const cached = jwksKeysCache?.keys.get(kid);
  if (cached && now - jwksKeysCache!.fetchedAt < JWKS_CACHE_TTL_MS) {
    return cached;
  }
  if (jwksKeysCache && !cached && now - jwksKeysCache.fetchedAt < JWKS_REFRESH_COOLDOWN_MS) {
    return null;
  }

  try {
    const base = supabaseUrl.replace(/\/$/, "");
    const res = await fetch(`${base}/auth/v1/.well-known/jwks.json`, {
      signal: AbortSignal.timeout(4_000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { keys?: Array<Record<string, unknown>> };
    const nextKeys = new Map<string, crypto.KeyObject>();
    for (const jwk of body.keys || []) {
      if (typeof jwk.kid === "string" && jwk.kty === "EC") {
        try {
          nextKeys.set(jwk.kid, crypto.createPublicKey({ key: jwk as crypto.JsonWebKey, format: "jwk" }));
        } catch {
          // Ignore malformed JWK entries
        }
      }
    }
    jwksKeysCache = { keys: nextKeys, fetchedAt: now };
    return nextKeys.get(kid) ?? null;
  } catch {
    return null;
  }
}

/**
 * Verifies Supabase ES256 JWTs locally using cached JWKS public keys to avoid
 * an external HTTPS round-trip to Supabase Auth on every request.
 * Returns:
 * - `{ id, email }` if cryptographically valid and unexpired
 * - `null` if invalid/expired
 * - `undefined` if algorithm/JWKS requires falling back to `serverDb.auth.getUser`
 */
async function verifyAccessTokenFast(
  token: string
): Promise<{ id: string; email?: string; user_metadata?: Record<string, unknown> } | null | undefined> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;

  let header: { alg?: string; kid?: string };
  let payload: {
    sub?: string;
    email?: string;
    exp?: number;
    iss?: string;
    aud?: string;
    role?: string;
    user_metadata?: Record<string, unknown>;
  };
  try {
    header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8"));
    payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  if (header.alg !== "ES256" || !header.kid) {
    return undefined;
  }

  const config = getSupabasePublicConfig();
  if (!config) return undefined;

  const expectedIss = `${config.url.replace(/\/$/, "")}/auth/v1`;
  const nowSec = Math.floor(Date.now() / 1000);
  if (
    typeof payload.sub !== "string" ||
    typeof payload.exp !== "number" ||
    payload.exp <= nowSec + 5 ||
    payload.iss !== expectedIss
  ) {
    return null;
  }

  const publicKey = await getSupabaseJwksKey(header.kid, config.url);
  if (!publicKey) return undefined;

  const sigBytes = Buffer.from(sigB64, "base64url");
  const valid = crypto.verify(
    "sha256",
    Buffer.from(`${headerB64}.${payloadB64}`, "utf8"),
    { key: publicKey, dsaEncoding: "ieee-p1363" },
    sigBytes
  );
  if (!valid) return null;

  return {
    id: payload.sub,
    email: typeof payload.email === "string" ? payload.email : undefined,
    user_metadata: payload.user_metadata,
  };
}

function hashTokenKey(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function getSupabasePublicConfig(): { url: string; anonKey: string } | null {
  const isProd = process.env.NODE_ENV === "production";
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || (isProd ? "" : "http://127.0.0.1:54321");
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  if (!url || !anonKey) return null;
  return { url, anonKey };
}

export function extractCookieToken(req: Request, name: string): string | null {
  const cookieHeader = req.headers.get("cookie");
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (rawKey === name) {
      const value = rest.join("=").trim();
      return value ? decodeURIComponent(value) : null;
    }
  }
  return null;
}

function getBaseCookieOptions(maxAge?: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    ...(typeof maxAge === "number" ? { maxAge } : {}),
  };
}

export function setSessionCookiesOnResponse(
  res: NextResponse,
  tokens: { accessToken: string; refreshToken?: string; expiresIn?: number; rememberMe?: boolean }
) {
  const persistent = tokens.rememberMe !== false;
  const accessMaxAge =
    typeof tokens.expiresIn === "number" && tokens.expiresIn > 0
      ? Math.floor(tokens.expiresIn)
      : DEFAULT_ACCESS_MAX_AGE_SECONDS;

  res.cookies.set(
    AUTH_COOKIE_NAME,
    tokens.accessToken,
    getBaseCookieOptions(persistent ? accessMaxAge : undefined)
  );

  if (tokens.refreshToken) {
    res.cookies.set(
      REFRESH_COOKIE_NAME,
      tokens.refreshToken,
      getBaseCookieOptions(persistent ? REFRESH_COOKIE_MAX_AGE_SECONDS : undefined)
    );
  }

  res.cookies.set(
    REMEMBER_ME_COOKIE_NAME,
    persistent ? "1" : "0",
    getBaseCookieOptions(persistent ? REFRESH_COOKIE_MAX_AGE_SECONDS : undefined)
  );
}

export function clearSessionCookiesOnResponse(res: NextResponse) {
  res.cookies.set(AUTH_COOKIE_NAME, "", getBaseCookieOptions(0));
  res.cookies.set(REFRESH_COOKIE_NAME, "", getBaseCookieOptions(0));
  res.cookies.set(REMEMBER_ME_COOKIE_NAME, "", getBaseCookieOptions(0));
}

export function applyAuthCookiesToResponse(
  res: NextResponse,
  authResult: ResolvedRequestAuth
): NextResponse {
  if (authResult.refreshedSession) {
    setSessionCookiesOnResponse(res, authResult.refreshedSession);
  } else if (authResult.clearCookies) {
    clearSessionCookiesOnResponse(res);
  }
  return res;
}

export async function resolveDbUserIdentity(
  user: Pick<SupabaseAuthUser, "id" | "email"> & { user_metadata?: Record<string, unknown> }
): Promise<AuthenticatedUser | null> {
  if (!isAllowedInstitutionalEmail(user.email)) {
    return {
      id: user.id,
      email: user.email,
      role: "guest",
      studentId: undefined,
    };
  }

  let dbUser =
    (await findUserById(user.id)) ??
    (user.email ? await findUserByEmail(user.email) : null);

  let provisionedStudentId: string | undefined;
  if (!dbUser && user.email) {
    const meta = user.user_metadata;
    const rawDisplayName =
      typeof meta?.full_name === "string"
        ? meta.full_name
        : typeof meta?.name === "string"
          ? meta.name
          : undefined;
    const provisioned = await provisionSeceStudentAccount({
      authUserId: user.id,
      email: user.email,
      displayName: rawDisplayName,
    });
    if (provisioned) {
      dbUser = provisioned.user;
      provisionedStudentId = provisioned.studentId;
    }
  }

  if (dbUser?.status && dbUser.status !== "active") {
    if (dbUser.status === "deactivated" || dbUser.status === "erased") {
      return {
        id: dbUser.id,
        email: user.email || dbUser.email,
        role: "guest",
        studentId: undefined,
      };
    }
    return null;
  }

  const resolvedRole = mapDbRoleToUserRole(dbUser?.role);
  const studentId: string | undefined =
    provisionedStudentId ?? (resolvedRole === "student" ? dbUser?.studentId : undefined);

  return {
    id: dbUser?.id || user.id,
    email: user.email || dbUser?.email,
    role: resolvedRole,
    studentId,
  };
}

/**
 * Refreshes a Supabase session using a refresh token with single-flight deduplication
 * so concurrent requests with the same rotated token do not invalidate each other.
 */
export async function refreshSupabaseSession(
  refreshToken: string
): Promise<RefreshedSessionTokens | null> {
  if (!refreshToken) return null;

  const key = hashTokenKey(refreshToken);
  const now = Date.now();
  const cached = recentRefreshes.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.result;
  }

  const inflight = inflightRefreshes.get(key);
  if (inflight) {
    return inflight;
  }

  const refreshPromise = (async (): Promise<RefreshedSessionTokens | null> => {
    const config = getSupabasePublicConfig();
    if (!config) return null;

    try {
      const client = createClient(config.url, config.anonKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      });

      const { data, error } = await client.auth.refreshSession({
        refresh_token: refreshToken,
      });

      if (error || !data.session || !data.user) {
        return null;
      }

      const result: RefreshedSessionTokens = {
        user: data.user,
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
        expiresIn: data.session.expires_in || DEFAULT_ACCESS_MAX_AGE_SECONDS,
      };

      recentRefreshes.set(key, {
        result,
        expiresAt: Date.now() + RECENT_REFRESH_TTL_MS,
      });

      // Prune expired entries opportunistically
      for (const [k, entry] of recentRefreshes.entries()) {
        if (entry.expiresAt <= Date.now()) {
          recentRefreshes.delete(k);
        }
      }

      return result;
    } catch {
      return null;
    } finally {
      inflightRefreshes.delete(key);
    }
  })();

  inflightRefreshes.set(key, refreshPromise);
  return refreshPromise;
}

/**
 * Resolves the caller's verified identity from Authorization Bearer JWT or HttpOnly cookies.
 * Automatically refreshes an expired/missing access token when a valid refresh token cookie exists.
 */
export async function resolveRequestAuth(req: Request): Promise<ResolvedRequestAuth> {
  const authHeader = req.headers.get("authorization");

  // Explicit Bearer header takes precedence; do not fall back to cookies if it is invalid
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const bearerToken = authHeader.substring(7).trim();
    if (!bearerToken) return { authUser: null };

    try {
      const fastUser = await verifyAccessTokenFast(bearerToken);
      if (fastUser) {
        const authUser = await resolveDbUserIdentity(fastUser);
        return { authUser };
      }
      if (fastUser === undefined) {
        const {
          data: { user },
          error,
        } = await serverDb.auth.getUser(bearerToken);
        if (!error && user) {
          const authUser = await resolveDbUserIdentity(user);
          return { authUser };
        }
      }
      return { authUser: null };
    } catch {
      return { authUser: null };
    }
  }

  const accessToken = extractCookieToken(req, AUTH_COOKIE_NAME) || "";
  const refreshToken = extractCookieToken(req, REFRESH_COOKIE_NAME) || "";

  if (!accessToken && !refreshToken) {
    return { authUser: null };
  }

  if (accessToken) {
    try {
      const fastUser = await verifyAccessTokenFast(accessToken);
      if (fastUser) {
        const authUser = await resolveDbUserIdentity(fastUser);
        if (!authUser) {
          return { authUser: null, clearCookies: true };
        }
        return { authUser };
      }
      if (fastUser === undefined) {
        const {
          data: { user },
          error,
        } = await serverDb.auth.getUser(accessToken);
        if (!error && user) {
          const authUser = await resolveDbUserIdentity(user);
          if (!authUser) {
            return { authUser: null, clearCookies: true };
          }
          return { authUser };
        }
      }
    } catch {
      // Fall through to refresh token attempt
    }
  }

  if (refreshToken) {
    const rememberMe = extractCookieToken(req, REMEMBER_ME_COOKIE_NAME) !== "0";
    const refreshed = await refreshSupabaseSession(refreshToken);
    if (refreshed) {
      const authUser = await resolveDbUserIdentity(refreshed.user);
      if (!authUser) {
        return { authUser: null, clearCookies: true };
      }
      return {
        authUser,
        refreshedSession: {
          accessToken: refreshed.accessToken,
          refreshToken: refreshed.refreshToken,
          expiresIn: refreshed.expiresIn,
          rememberMe,
        },
      };
    }
    return { authUser: null, clearCookies: true };
  }

  return { authUser: null, clearCookies: Boolean(accessToken) };
}

/**
 * Lightweight session-cookie check for Next.js proxy/middleware on HTML page navigations.
 * Verifies valid access tokens locally via cached JWKS without hitting PostgreSQL.
 * Only refreshes via Supabase Auth when the access token is missing/expired and a refresh cookie exists.
 */
export async function refreshSessionCookiesIfNeeded(req: Request): Promise<Pick<ResolvedRequestAuth, "refreshedSession" | "clearCookies">> {
  const accessToken = extractCookieToken(req, AUTH_COOKIE_NAME) || "";
  const refreshToken = extractCookieToken(req, REFRESH_COOKIE_NAME) || "";

  if (!accessToken && !refreshToken) {
    return {};
  }

  if (accessToken) {
    try {
      const fastUser = await verifyAccessTokenFast(accessToken);
      if (fastUser) {
        return {};
      }
      if (fastUser === undefined) {
        const {
          data: { user },
          error,
        } = await serverDb.auth.getUser(accessToken);
        if (!error && user) {
          return {};
        }
      }
    } catch {
      // Fall through to refresh token attempt
    }
  }

  if (refreshToken) {
    const rememberMe = extractCookieToken(req, REMEMBER_ME_COOKIE_NAME) !== "0";
    const refreshed = await refreshSupabaseSession(refreshToken);
    if (refreshed) {
      return {
        refreshedSession: {
          accessToken: refreshed.accessToken,
          refreshToken: refreshed.refreshToken,
          expiresIn: refreshed.expiresIn,
          rememberMe,
        },
      };
    }
    return { clearCookies: true };
  }

  return { clearCookies: Boolean(accessToken) };
}

/**
 * Extracts and verifies the caller's Supabase Bearer JWT (from Authorization header
 * or HttpOnly cookie) and resolves their registered role and student profile.
 */
export async function getAuthenticatedUser(req: Request): Promise<AuthenticatedUser | null> {
  const resolved = await resolveRequestAuth(req);
  return resolved.authUser;
}
