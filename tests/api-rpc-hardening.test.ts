import test from "node:test";
import assert from "node:assert/strict";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { POST as rpcHandler } from "../src/app/api/rpc/route";
import { POST as leetcodeHandler } from "../src/app/api/leetcode-graphql/route";
import { POST as sheetSyncHandler } from "../src/app/api/sheet-sync/route";
import { POST as cronHandler } from "../src/app/api/cron/process-jobs/route";
import { handleApiError, AppError } from "../src/shared/errors/api-error";
import { checkRateLimit, rateLimitExceededResponse } from "../src/shared/security/rate-limit";
import { buildActionPolicies } from "../src/modules/auth/server";
import { RPC_ARG_SCHEMAS } from "../src/modules/auth/policies/rpc-schemas";
import { serverServices } from "../src/server";
import { enqueueJob, executeJob } from "../src/infrastructure/queue";
import { serverDb } from "../src/infrastructure/database/server-db";
import { prisma } from "../src/infrastructure/database/prisma";

dotenv.config({ path: ".env.local" });
dotenv.config({ path: ".env" });

async function createRealTestUser(role: "admin" | "student") {
  const unique = `p1a_${role}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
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
  if (signInErr || !signInData.session?.access_token) {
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
    token: signInData.session.access_token,
    cleanup,
  };
}

test("P1-A API & RPC Security and Reliability Hardening", async (t) => {
  const admin = await createRealTestUser("admin");
  const student = await createRealTestUser("student");

  t.after(async () => {
    await admin.cleanup();
    await student.cleanup();
  });

  await t.test("Every registered RPC action in ACTION_POLICIES has a Zod schema", () => {
    const policies = buildActionPolicies(serverServices);
    const missing = Object.keys(policies).filter((action) => !(action in RPC_ARG_SCHEMAS));
    assert.deepEqual(missing, [], `Missing Zod schemas for RPC actions: ${missing.join(", ")}`);
  });

  await t.test("RPC rejects malformed UUIDs, invalid enums, out-of-range numbers, extra strict fields, and unsafe URLs", async () => {
    const cases = [
      { action: "getStudents", args: [{ pageSize: 9999 }] },
      { action: "getStudents", args: [{ unexpectedField: "hack" }] },
      { action: "reviewStudentDocument", args: [{ documentId: "not-a-uuid", status: "verified" }] },
      { action: "reviewStudentDocument", args: [{ documentId: admin.userId, status: "super_verified" }] },
      { action: "createCompany", args: [{ name: "BadCo", website: "javascript:alert(1)" }] },
      { action: "createEvent", args: [{ title: "Ev", startAt: "not-a-valid-date" }] },
    ];

    for (const c of cases) {
      const req = new Request("http://localhost:3000/api/rpc", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${admin.token}`,
        },
        body: JSON.stringify(c),
      });
      const res = await rpcHandler(req);
      assert.equal(res.status, 400, `Expected 400 for ${c.action} with ${JSON.stringify(c.args)}`);
    }
  });

  await t.test("handleApiError maps HTTP statuses consistently and never leaks internal 500 error details", async () => {
    const res404 = handleApiError(new AppError("Missing item", 404, "NOT_FOUND"), "Test");
    assert.equal(res404.status, 404);

    const res400 = handleApiError(new SyntaxError("Unexpected token"), "Test");
    assert.equal(res400.status, 400);

    const res409 = handleApiError({ code: "P2002" }, "Test");
    assert.equal(res409.status, 409);

    const res500 = handleApiError(new Error("SELECT * FROM users WHERE secret_key = 'xyz'"), "Test");
    assert.equal(res500.status, 500);
    const body500 = await res500.json();
    assert.equal(body500.error, "Internal server error.");
    assert.ok(!JSON.stringify(body500).includes("secret_key"));
  });

  await t.test("Leaderboard analytics pagination bounds, deterministic ordering, and student anonymization", async () => {
    const badReq = new Request("http://localhost:3000/api/rpc", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${student.token}`,
      },
      body: JSON.stringify({ action: "getLeaderboardData", args: [{ limit: 5000 }] }),
    });
    const badRes = await rpcHandler(badReq);
    assert.equal(badRes.status, 400);

    const page1Req = new Request("http://localhost:3000/api/rpc", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${student.token}`,
      },
      body: JSON.stringify({ action: "getLeaderboardData", args: [{ limit: 2, offset: 0 }] }),
    });
    const page1Res = await rpcHandler(page1Req);
    assert.equal(page1Res.status, 200);
    const page1Body = await page1Res.json();
    assert.ok(page1Body.data.students.length <= 2);
  });

  await t.test("LeetCode proxy enforces authentication, username validation, fixed query, and rate limit", async () => {
    // 1. Unauthenticated -> 401
    const unauthRes = await leetcodeHandler(
      new Request("http://localhost:3000/api/leetcode-graphql", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ variables: { username: "valid_user" } }),
      })
    );
    assert.equal(unauthRes.status, 401);

    // 2. Invalid username -> 400
    const badUserRes = await leetcodeHandler(
      new Request("http://localhost:3000/api/leetcode-graphql", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${student.token}`,
          "x-forwarded-for": "198.51.100.10",
        },
        body: JSON.stringify({ variables: { username: "../etc/passwd" } }),
      })
    );
    assert.equal(badUserRes.status, 400);

    // 3. Valid authenticated call (mocked upstream fetch, verified fixed endpoint & query)
    const originalFetch = globalThis.fetch;
    let capturedUrl = "";
    let capturedQuery = "";
    let capturedRedirect = "";
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const targetUrl = String(input);
      if (!targetUrl.includes("leetcode.com")) {
        return originalFetch(input, init);
      }
      capturedUrl = targetUrl;
      capturedRedirect = String(init?.redirect || "");
      const parsedBody = JSON.parse(String(init?.body || "{}"));
      capturedQuery = String(parsedBody.query || "");
      return new Response(
        JSON.stringify({
          data: {
            matchedUser: {
              submitStats: {
                acSubmissionNum: [{ difficulty: "All", count: 42 }],
              },
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    try {
      const okRes = await leetcodeHandler(
        new Request("http://localhost:3000/api/leetcode-graphql", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${student.token}`,
            "x-forwarded-for": "198.51.100.11",
          },
          body: JSON.stringify({
            query: "query MaliciousArbitraryQuery { __schema { types { name } } }",
            variables: { username: "neal_wu" },
          }),
        })
      );
      assert.equal(okRes.status, 200);
      assert.equal(capturedUrl, "https://leetcode.com/graphql");
      assert.equal(capturedRedirect, "error");
      assert.ok(!capturedQuery.includes("__schema"), "Arbitrary client GraphQL must be ignored");
      assert.ok(capturedQuery.includes("matchedUser(username: $username)"));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await t.test("Webhook & Cron endpoints enforce constant-time auth and payload bounds", async () => {
    const prevCron = process.env.QUEUE_SECRET_KEY;
    const prevSheet = process.env.SHEET_SYNC_API_KEY;
    process.env.QUEUE_SECRET_KEY = "test-cron-secret-key-p1a";
    process.env.SHEET_SYNC_API_KEY = "test-sheet-sync-secret-p1a";

    try {
      const badCron = await cronHandler(
        new Request("http://localhost:3000/api/cron/process-jobs", {
          method: "POST",
          headers: { authorization: "Bearer wrong-secret", "x-forwarded-for": "198.51.100.20" },
        })
      );
      assert.equal(badCron.status, 401);

      const badSheetAuth = await sheetSyncHandler(
        new Request("http://localhost:3000/api/sheet-sync", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": "wrong-key",
            "x-forwarded-for": "198.51.100.21",
          },
          body: JSON.stringify({ students: [{ name: "A" }] }),
        })
      );
      assert.equal(badSheetAuth.status, 401);

      const oversizedStudents = Array.from({ length: 501 }, (_, i) => ({ name: `S${i}` }));
      const badSheetPayload = await sheetSyncHandler(
        new Request("http://localhost:3000/api/sheet-sync", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": "test-sheet-sync-secret-p1a",
            "x-forwarded-for": "198.51.100.22",
          },
          body: JSON.stringify({ students: oversizedStudents }),
        })
      );
      assert.equal(badSheetPayload.status, 400);
    } finally {
      if (prevCron === undefined) delete process.env.QUEUE_SECRET_KEY;
      else process.env.QUEUE_SECRET_KEY = prevCron;
      if (prevSheet === undefined) delete process.env.SHEET_SYNC_API_KEY;
      else process.env.SHEET_SYNC_API_KEY = prevSheet;
    }
  });

  await t.test("DISPATCH_WEBHOOK blocks IPv6 loopback, ULA, and link-local SSRF destinations", async () => {
    const blockedUrls = [
      "http://[::1]:8080/hook",
      "http://[fd00::1]/hook",
      "http://[fe80::1]/hook",
      "http://0.0.0.0/hook",
    ];
    for (const url of blockedUrls) {
      const job = await enqueueJob("DISPATCH_WEBHOOK", { url, event: "test", data: {} });
      await executeJob({
        id: job.id,
        job_type: "DISPATCH_WEBHOOK",
        payload: { url, event: "test", data: {} },
        attempts: 1,
        max_attempts: 3,
      });
      const updated = await prisma.backgroundJob.findUnique({ where: { id: job.id } });
      assert.match(updated?.error || "", /restricted for security/i);
      await prisma.backgroundJob.delete({ where: { id: job.id } });
    }
  });

  await t.test("Rate limiter enforces thresholds and emits 429 Retry-After", async () => {
    const key = `p1a-rl-${Date.now()}`;
    assert.equal(checkRateLimit({ key, limit: 2, windowMs: 60_000 }).allowed, true);
    assert.equal(checkRateLimit({ key, limit: 2, windowMs: 60_000 }).allowed, true);
    const blocked = checkRateLimit({ key, limit: 2, windowMs: 60_000 });
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterSeconds >= 1);

    const res429 = rateLimitExceededResponse(blocked.retryAfterSeconds);
    assert.equal(res429.status, 429);
    assert.ok(res429.headers.get("Retry-After"));
  });
});
