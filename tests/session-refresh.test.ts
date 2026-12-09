import test from "node:test";
import assert from "node:assert/strict";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { GET as sessionGet, POST as sessionPost, DELETE as sessionDelete } from "../src/app/api/auth/session/route";
import { POST as rpcHandler } from "../src/app/api/rpc/route";
import { proxy } from "../src/proxy";
import { serverDb } from "../src/infrastructure/database/server-db";
import { prisma } from "../src/infrastructure/database/prisma";
import { AUTH_COOKIE_NAME, REFRESH_COOKIE_NAME } from "../src/modules/auth/server";

dotenv.config({ path: ".env.local" });
dotenv.config({ path: ".env" });

function extractCookieValue(setCookies: string[], name: string): string | null {
  for (const header of setCookies) {
    const firstPart = header.split(";")[0];
    const eqIdx = firstPart.indexOf("=");
    if (eqIdx === -1) continue;
    const cookieName = firstPart.slice(0, eqIdx).trim();
    if (cookieName === name) {
      return decodeURIComponent(firstPart.slice(eqIdx + 1));
    }
  }
  return null;
}

function findSetCookieHeader(setCookies: string[], name: string): string | undefined {
  return setCookies.find((h) => h.startsWith(`${name}=`));
}

function getSetCookies(res: Response): string[] {
  const headers = res.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === "function") {
    return headers.getSetCookie();
  }
  const single = res.headers.get("set-cookie");
  return single ? [single] : [];
}

async function createRealTestUser(role: "admin" | "student") {
  const unique = `sess_${role}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const email = `${unique}@placely.test`;
  const password = `TestPass!_${unique}`;

  const { data: created, error: createErr } = await serverDb.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (createErr || !created.user) {
    throw new Error(`Failed to create test auth user: ${createErr?.message}`);
  }
  const userId = created.user.id;

  await prisma.user.create({
    data: { id: userId, email, name: `Test ${role}`, role },
  });

  let studentId: string | undefined;
  if (role === "student") {
    const student = await prisma.student.create({
      data: {
        userId,
        registerNumber: `REG_${unique}`.toUpperCase(),
        department: "CSE",
        year: 2027,
        cgpa: 8.5,
      },
    });
    studentId = student.id;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
  const supabaseAnonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
    "";
  const client = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: signInData, error: signInErr } = await client.auth.signInWithPassword({
    email,
    password,
  });
  if (signInErr || !signInData.session?.access_token || !signInData.session?.refresh_token) {
    throw new Error(`Failed to sign in test user: ${signInErr?.message}`);
  }

  const cleanup = async () => {
    if (studentId) {
      await prisma.student.deleteMany({ where: { id: studentId } });
    }
    await prisma.user.deleteMany({ where: { id: userId } });
    await serverDb.auth.admin.deleteUser(userId);
  };

  return {
    userId,
    studentId,
    email,
    accessToken: signInData.session.access_token,
    refreshToken: signInData.session.refresh_token,
    expiresIn: signInData.session.expires_in ?? 3600,
    cleanup,
  };
}

test("P0-D Session Refresh & Authentication Reliability", async (t) => {
  const admin = await createRealTestUser("admin");
  const student = await createRealTestUser("student");

  t.after(async () => {
    await admin.cleanup();
    await student.cleanup();
  });

  let currentStudentAccess = student.accessToken;
  let currentStudentRefresh = student.refreshToken;

  await t.test("POST /api/auth/session sets HttpOnly access & refresh cookies with proper security attributes", async () => {
    const req = new Request("http://localhost:3000/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        access_token: student.accessToken,
        refresh_token: student.refreshToken,
        expires_in: student.expiresIn,
      }),
    });

    const res = await sessionPost(req);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.authenticated, true);
    assert.equal(body.role, "student");
    assert.equal(body.studentId, student.studentId);

    const setCookies = getSetCookies(res);
    const accessHeader = findSetCookieHeader(setCookies, AUTH_COOKIE_NAME);
    const refreshHeader = findSetCookieHeader(setCookies, REFRESH_COOKIE_NAME);
    assert.ok(accessHeader, "Access cookie must be set");
    assert.ok(refreshHeader, "Refresh cookie must be set");
    assert.match(accessHeader, /HttpOnly/i);
    assert.match(refreshHeader, /HttpOnly/i);
    assert.match(accessHeader, /Path=\//i);
    assert.match(accessHeader, /SameSite=lax/i);
    assert.match(accessHeader, new RegExp(`Max-Age=${student.expiresIn}`, "i"));
    assert.ok(!/Max-Age=604800/i.test(accessHeader), "Access cookie must not hardcode 7-day expiry");
  });

  await t.test("Expired access token with valid refresh token refreshes via GET /api/auth/session and rotates cookies", async () => {
    const req = new Request("http://localhost:3000/api/auth/session", {
      method: "GET",
      headers: {
        cookie: `${AUTH_COOKIE_NAME}=expired.invalid.jwt; ${REFRESH_COOKIE_NAME}=${encodeURIComponent(currentStudentRefresh)}`,
      },
    });

    const res = await sessionGet(req);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.authenticated, true);
    assert.equal(body.userId, student.userId);
    assert.equal(body.role, "student");

    const setCookies = getSetCookies(res);
    const newAccess = extractCookieValue(setCookies, AUTH_COOKIE_NAME);
    const newRefresh = extractCookieValue(setCookies, REFRESH_COOKIE_NAME);
    assert.ok(newAccess && newAccess !== "expired.invalid.jwt", "Rotated access token must be returned");
    assert.ok(newRefresh, "Rotated refresh token must be returned");
    currentStudentAccess = newAccess;
    currentStudentRefresh = newRefresh;
  });

  await t.test("Expired access token with valid refresh token works on /api/rpc and propagates rotated cookies", async () => {
    const req = new Request("http://localhost:3000/api/rpc", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: `${AUTH_COOKIE_NAME}=expired.invalid.jwt; ${REFRESH_COOKIE_NAME}=${encodeURIComponent(currentStudentRefresh)}`,
      },
      body: JSON.stringify({
        action: "getStudentProfile",
        args: [student.studentId],
      }),
    });

    const res = await rpcHandler(req);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);

    const setCookies = getSetCookies(res);
    const newAccess = extractCookieValue(setCookies, AUTH_COOKIE_NAME);
    const newRefresh = extractCookieValue(setCookies, REFRESH_COOKIE_NAME);
    assert.ok(newAccess && newAccess !== "expired.invalid.jwt");
    assert.ok(newRefresh);
    currentStudentAccess = newAccess;
    currentStudentRefresh = newRefresh;
  });

  await t.test("Next.js proxy refreshes expired access token on page navigation", async () => {
    const nextReq = new NextRequest("http://localhost:3000/student/dashboard", {
      headers: {
        cookie: `${AUTH_COOKIE_NAME}=expired.invalid.jwt; ${REFRESH_COOKIE_NAME}=${encodeURIComponent(currentStudentRefresh)}`,
      },
    });

    const res = await proxy(nextReq);
    assert.equal(res.status, 200);
    const setCookies = getSetCookies(res);
    const newAccess = extractCookieValue(setCookies, AUTH_COOKIE_NAME);
    const newRefresh = extractCookieValue(setCookies, REFRESH_COOKIE_NAME);
    assert.ok(newAccess && newAccess !== "expired.invalid.jwt", "Proxy must set refreshed access token");
    assert.ok(newRefresh, "Proxy must set refreshed refresh token");
    currentStudentAccess = newAccess;
    currentStudentRefresh = newRefresh;
  });

  await t.test("Concurrent refresh requests with same refresh token succeed without token-reuse corruption", async () => {
    const cookieHeader = `${AUTH_COOKIE_NAME}=expired.invalid.jwt; ${REFRESH_COOKIE_NAME}=${encodeURIComponent(currentStudentRefresh)}`;
    const responses = await Promise.all([
      sessionGet(new Request("http://localhost:3000/api/auth/session", { headers: { cookie: cookieHeader } })),
      sessionGet(new Request("http://localhost:3000/api/auth/session", { headers: { cookie: cookieHeader } })),
      sessionGet(new Request("http://localhost:3000/api/auth/session", { headers: { cookie: cookieHeader } })),
    ]);

    const refreshedTokens: string[] = [];
    for (const res of responses) {
      assert.equal(res.status, 200, "All concurrent refreshes must succeed");
      const setCookies = getSetCookies(res);
      const nextRefresh = extractCookieValue(setCookies, REFRESH_COOKIE_NAME);
      const nextAccess = extractCookieValue(setCookies, AUTH_COOKIE_NAME);
      assert.ok(nextAccess && nextRefresh);
      refreshedTokens.push(nextRefresh);
      currentStudentAccess = nextAccess;
    }

    // Single-flight deduplication guarantees all concurrent callers receive the same rotated refresh token
    assert.equal(new Set(refreshedTokens).size, 1);
    currentStudentRefresh = refreshedTokens[0];
  });

  await t.test("RBAC remains enforced after session refresh (student cannot invoke admin RPC)", async () => {
    const req = new Request("http://localhost:3000/api/rpc", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: `${AUTH_COOKIE_NAME}=${encodeURIComponent(currentStudentAccess)}; ${REFRESH_COOKIE_NAME}=${encodeURIComponent(currentStudentRefresh)}`,
      },
      body: JSON.stringify({
        action: "getInfrastructureMetrics",
        args: [],
      }),
    });

    const res = await rpcHandler(req);
    assert.equal(res.status, 403);
  });

  await t.test("Invalid refresh token clears cookies and returns 401", async () => {
    const req = new Request("http://localhost:3000/api/auth/session", {
      method: "GET",
      headers: {
        cookie: `${AUTH_COOKIE_NAME}=expired.invalid.jwt; ${REFRESH_COOKIE_NAME}=invalid_refresh_token_123`,
      },
    });

    const res = await sessionGet(req);
    assert.equal(res.status, 401);
    const setCookies = getSetCookies(res);
    const accessHeader = findSetCookieHeader(setCookies, AUTH_COOKIE_NAME);
    const refreshHeader = findSetCookieHeader(setCookies, REFRESH_COOKIE_NAME);
    assert.ok(accessHeader && /Max-Age=0/i.test(accessHeader), "Access cookie must be cleared");
    assert.ok(refreshHeader && /Max-Age=0/i.test(refreshHeader), "Refresh cookie must be cleared");
  });

  await t.test("Unauthenticated /api/rpc returns 401", async () => {
    const req = new Request("http://localhost:3000/api/rpc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "getDashboardStats", args: [] }),
    });
    const res = await rpcHandler(req);
    assert.equal(res.status, 401);
  });

  await t.test("DELETE /api/auth/session revokes Supabase session and clears cookies", async () => {
    const delReq = new Request("http://localhost:3000/api/auth/session", {
      method: "DELETE",
      headers: {
        cookie: `${AUTH_COOKIE_NAME}=${encodeURIComponent(currentStudentAccess)}; ${REFRESH_COOKIE_NAME}=${encodeURIComponent(currentStudentRefresh)}`,
      },
    });
    const delRes = await sessionDelete(delReq);
    assert.equal(delRes.status, 200);
    const setCookies = getSetCookies(delRes);
    const accessHeader = findSetCookieHeader(setCookies, AUTH_COOKIE_NAME);
    const refreshHeader = findSetCookieHeader(setCookies, REFRESH_COOKIE_NAME);
    assert.ok(accessHeader && /Max-Age=0/i.test(accessHeader));
    assert.ok(refreshHeader && /Max-Age=0/i.test(refreshHeader));

    // Attempting to reuse the revoked refresh token must fail cleanly
    const retryReq = new Request("http://localhost:3000/api/auth/session", {
      method: "GET",
      headers: {
        cookie: `${AUTH_COOKIE_NAME}=expired.invalid.jwt; ${REFRESH_COOKIE_NAME}=${encodeURIComponent(currentStudentRefresh)}`,
      },
    });
    const retryRes = await sessionGet(retryReq);
    assert.equal(retryRes.status, 401);
  });

  await t.test("Banned/disabled user session cannot refresh and is rejected", async () => {
    const { error: banError } = await serverDb.auth.admin.updateUserById(admin.userId, {
      ban_duration: "24h",
    });
    assert.ifError(banError);

    const req = new Request("http://localhost:3000/api/auth/session", {
      method: "GET",
      headers: {
        cookie: `${AUTH_COOKIE_NAME}=expired.invalid.jwt; ${REFRESH_COOKIE_NAME}=${encodeURIComponent(admin.refreshToken)}`,
      },
    });
    const res = await sessionGet(req);
    assert.equal(res.status, 401);
  });
});
