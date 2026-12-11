import test from "node:test";
import assert from "node:assert/strict";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { POST as rpcHandler } from "../src/app/api/rpc/route";
import { POST as sessionPostHandler } from "../src/app/api/auth/session/route";
import { POST as turnstilePostHandler } from "../src/app/api/turnstile/verify/route";
import { getClientIp } from "../src/shared/security/rate-limit";
import { prisma } from "../src/infrastructure/database/prisma";
import { serverDb } from "../src/infrastructure/database/server-db";
import { parseNumericCtc } from "../src/modules/state-engine/server";
import { getLeaderboardData } from "../src/modules/analytics/server";

dotenv.config({ path: ".env.local", quiet: true });
dotenv.config({ path: ".env", quiet: true });
process.env.APP_ENV = "test";
process.env.TURNSTILE_SECRET = "1x0000000000000000000000000000000AA";
process.env.TURNSTILE_HOSTNAMES = "localhost,127.0.0.1";

async function createPhase4Student(withConsent = true) {
  const unique = `p4_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const email = `${unique}@placely.test`;
  const password = `P4Pass!_${unique}`;

  const { data: created, error } = await serverDb.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !created.user) throw new Error(`Create user failed: ${error?.message}`);
  const userId = created.user.id;

  await prisma.user.create({ data: { id: userId, email, name: `Phase4 ${unique}`, role: "student" } });
  const student = await prisma.student.create({
    data: {
      userId,
      name: `Phase4 ${unique}`,
      registerNumber: `P4_${unique}`.toUpperCase(),
      department: "CSE",
      year: 2027,
      cgpa: 8.8,
      activeArrears: 0,
      historyOfBacklogs: false,
    },
  });

  if (withConsent) {
    await prisma.userConsent.createMany({
      data: [
        { userId, policyType: "privacy_notice", policyVersion: "2026-12-09", consentCategory: "required", granted: true },
        { userId, policyType: "terms_of_service", policyVersion: "2026-12-09", consentCategory: "required", granted: true },
      ],
    });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  const client = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: signInData, error: signInErr } = await client.auth.signInWithPassword({ email, password });
  if (signInErr || !signInData.session?.access_token) {
    throw new Error(`SignIn failed: ${signInErr?.message}`);
  }

  return {
    userId,
    studentId: student.id,
    token: signInData.session.access_token,
    cleanup: async () => {
      await prisma.offer.deleteMany({ where: { studentId: student.id } });
      await prisma.application.deleteMany({ where: { studentId: student.id } });
      await prisma.studentDocument.deleteMany({ where: { studentId: student.id } });
      await prisma.userConsent.deleteMany({ where: { userId } });
      await prisma.student.deleteMany({ where: { id: student.id } });
      await prisma.user.deleteMany({ where: { id: userId } });
      await serverDb.auth.admin.deleteUser(userId);
    },
  };
}

test("Phase 4: parseNumericCtc handles CTC ranges safely", () => {
  assert.equal(parseNumericCtc("12-15 LPA"), 12);
  assert.equal(parseNumericCtc("8.5 LPA"), 8.5);
  assert.equal(parseNumericCtc("N/A"), 0);
});

test("Phase 4: applyToDriveWithForm persists formResponses via RPC and consent is enforced server-side", async (t) => {
  const unconsented = await createPhase4Student(false);
  const consented = await createPhase4Student(true);
  const company = await prisma.company.create({ data: { name: `P4Co_${Date.now()}`, industry: "Software" } });
  const drive = await prisma.jobDrive.create({
    data: {
      companyId: company.id,
      title: "P4 Form Drive",
      roleTitle: "SDE",
      driveType: "Full-time",
      status: "published",
      batch: "2027",
      eligibilityRules: {
        min_cgpa: 7.0,
        custom_questions: [{ id: "q1", label: "Why us?", type: "text", required: true }],
      },
    },
  });

  t.after(async () => {
    await prisma.application.deleteMany({ where: { driveId: drive.id } });
    await prisma.jobDrive.deleteMany({ where: { id: drive.id } });
    await prisma.company.deleteMany({ where: { id: company.id } });
    await unconsented.cleanup();
    await consented.cleanup();
  });

  // 1. Student without consent is blocked (403)
  const blockedRes = await rpcHandler(
    new Request("http://localhost:3000/api/rpc", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${unconsented.token}`,
        "x-forwarded-for": "198.51.100.141",
      },
      body: JSON.stringify({
        action: "applyToDriveWithForm",
        args: [{ studentId: unconsented.studentId, driveId: drive.id, formResponses: { q1: "Interested" } }],
      }),
    })
  );
  assert.equal(blockedRes.status, 403);

  // 2. Student with consent succeeds and formResponses are persisted in DB
  const okRes = await rpcHandler(
    new Request("http://localhost:3000/api/rpc", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${consented.token}`,
        "x-forwarded-for": "198.51.100.142",
      },
      body: JSON.stringify({
        action: "applyToDriveWithForm",
        args: [{ studentId: consented.studentId, driveId: drive.id, formResponses: { q1: "Strong systems skills" } }],
        turnstileToken: "test-turnstile-token",
      }),
    })
  );
  assert.equal(okRes.status, 200);
  const savedApp = await prisma.application.findUnique({
    where: { studentId_driveId: { studentId: consented.studentId, driveId: drive.id } },
    include: { timeline: true },
  });
  assert.ok(savedApp?.timeline.some((t) => t.notes?.includes("Strong systems skills")));

  // 3. Leaderboard exposes peer display names while keeping opaque peer-* IDs (no student UUID leak)
  const lb = await getLeaderboardData({ viewerRole: "student", viewerStudentId: consented.studentId });
  const peerRows = lb.students.filter((s) => s.id !== consented.studentId);
  assert.ok(peerRows.length > 0);
  for (const peer of peerRows) {
    assert.ok(peer.id.startsWith("peer-"), `Expected opaque peer-* id, got ${peer.id}`);
    assert.ok(peer.name === null || typeof peer.name === "string");
  }

  // 4. Reject javascript: URLs in upsertStudentDocument and updateStudentProfile
  const badDocRes = await rpcHandler(
    new Request("http://localhost:3000/api/rpc", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${consented.token}`,
        "x-forwarded-for": "198.51.100.143",
      },
      body: JSON.stringify({
        action: "upsertStudentDocument",
        args: [{ title: "XSS Doc", url: "javascript:alert(1)" }],
      }),
    })
  );
  assert.equal(badDocRes.status, 400);

  const badProfileUrlRes = await rpcHandler(
    new Request("http://localhost:3000/api/rpc", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${consented.token}`,
        "x-forwarded-for": "198.51.100.144",
      },
      body: JSON.stringify({
        action: "updateStudentProfile",
        args: [consented.studentId, { linkedin_url: "javascript:alert(1)" }],
      }),
    })
  );
  assert.equal(badProfileUrlRes.status, 400);
});

test("Phase 5: Proxy IP extraction, 1 MiB RPC body cap, Turnstile action allowlist, and session route guards", async () => {
  // 1. Rightmost XFF IP is selected (blocks leftmost spoofing)
  const ip = getClientIp(
    new Request("http://localhost:3000/api/rpc", {
      headers: { "x-forwarded-for": "1.2.3.4, 203.0.113.99" },
    })
  );
  assert.equal(ip, "203.0.113.99");

  // 2. Oversized RPC payload (>1 MiB) returns 413
  const bigBody = JSON.stringify({ action: "getDrives", args: ["x".repeat(1_100_000)] });
  const bigRes = await rpcHandler(
    new Request("http://localhost:3000/api/rpc", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.150" },
      body: bigBody,
    })
  );
  assert.equal(bigRes.status, 413);

  // 3. Invalid Turnstile action rejected with 400
  const turnstileRes = await turnstilePostHandler(
    new Request("http://localhost:3000/api/turnstile/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.151" },
      body: JSON.stringify({ token: "test-token", action: "arbitrary_unknown_action" }),
    })
  );
  assert.equal(turnstileRes.status, 400);

  // 4. Cross-origin POST /api/auth/session rejected with 403
  const crossOriginSessionRes = await sessionPostHandler(
    new Request("http://localhost:3000/api/auth/session", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://evil.example",
        "x-forwarded-for": "198.51.100.152",
      },
      body: JSON.stringify({ access_token: "abc" }),
    })
  );
  assert.equal(crossOriginSessionRes.status, 403);

  // 5. Malformed refresh_token rejected with 400
  const badRefreshRes = await sessionPostHandler(
    new Request("http://localhost:3000/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.153" },
      body: JSON.stringify({ access_token: "abc", refresh_token: "short" }),
    })
  );
  assert.equal(badRefreshRes.status, 400);
});
