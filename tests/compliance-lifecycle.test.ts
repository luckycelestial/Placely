import test from "node:test";
import assert from "node:assert/strict";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";

dotenv.config({ path: ".env.local" });
dotenv.config({ path: ".env" });

import { prisma } from "../src/infrastructure/database/prisma";
import { POST as rpcHandler } from "../src/app/api/rpc/route";
import { POST as cronPostHandler } from "../src/app/api/cron/process-jobs/route";
import {
  PRIVACY_POLICY_VERSION,
  TERMS_VERSION,
  OPTIONAL_ANALYTICS_VERSION,
  runTransientRetentionCleanup,
} from "../src/modules/compliance/server";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const anonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
  "";

const adminAuth = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const anonAuth = createClient(supabaseUrl, anonKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function createTestUser(role: "student" | "staff" | "admin") {
  const unique = `p0e_${role}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const email = `${unique}@placely.test`;
  const password = `TestPass!_${unique}`;

  const { data: created, error } = await adminAuth.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !created.user) {
    throw new Error(`Failed to create auth user: ${error?.message}`);
  }
  const userId = created.user.id;

  await prisma.user.create({
    data: {
      id: userId,
      email,
      name: `P0E ${role.toUpperCase()}`,
      role,
    },
  });

  let studentId: string | undefined;
  if (role === "student") {
    const student = await prisma.student.create({
      data: {
        userId,
        registerNumber: `REG_${unique.toUpperCase()}`,
        rollNumber: `ROLL_${unique.toUpperCase()}`,
        name: `Student ${unique.slice(-4)}`,
        department: "CSE",
        year: 2027,
        cgpa: 8.9,
        activeArrears: 0,
        collegeEmail: email,
        personalEmail: `personal_${unique}@example.com`,
        phone: "9999999999",
        address: "123 Secret Campus Hostel",
      },
    });
    studentId = student.id;
    await prisma.studentProfile.create({
      data: {
        studentId,
        githubUrl: "https://github.com/test-student",
        linkedinUrl: "https://linkedin.com/in/test-student",
      },
    });
  }

  const { data: signInData, error: signInErr } = await anonAuth.auth.signInWithPassword({
    email,
    password,
  });
  if (signInErr || !signInData.session) {
    throw new Error(`Failed to sign in: ${signInErr?.message}`);
  }

  return {
    userId,
    studentId,
    token: signInData.session.access_token,
    cleanup: async () => {
      await prisma.auditLog.deleteMany({ where: { actorUserId: userId } }).catch(() => {});
      await prisma.erasureRequest.deleteMany({ where: { userId } }).catch(() => {});
      await prisma.userConsent.deleteMany({ where: { userId } }).catch(() => {});
      if (studentId) {
        await prisma.studentDocument.deleteMany({ where: { studentId } }).catch(() => {});
        await prisma.studentProject.deleteMany({ where: { studentId } }).catch(() => {});
        await prisma.studentProfile.deleteMany({ where: { studentId } }).catch(() => {});
        await prisma.application.deleteMany({ where: { studentId } }).catch(() => {});
        await prisma.offer.deleteMany({ where: { studentId } }).catch(() => {});
        await prisma.student.deleteMany({ where: { id: studentId } }).catch(() => {});
      }
      await prisma.user.deleteMany({ where: { id: userId } }).catch(() => {});
      await adminAuth.auth.admin.deleteUser(userId).catch(() => {});
    },
  };
}

async function callRpc(token: string, action: string, args: unknown[] = []) {
  const req = new Request("http://127.0.0.1:3000/api/rpc", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ action, args }),
  });
  const res = await rpcHandler(req);
  const body = await res.json();
  return { status: res.status, body };
}

test("P0-E Compliance: consent lifecycle, renewal on version change, and anti-spoofing", async () => {
  const studentA = await createTestUser("student");
  try {
    // Initially requires renewal
    const initial = await callRpc(studentA.token, "getMyConsentStatus");
    assert.equal(initial.status, 200);
    assert.equal(initial.body.data.requiresRenewal, true);
    assert.equal(initial.body.data.currentVersions.privacy_notice, PRIVACY_POLICY_VERSION);
    assert.equal(initial.body.data.currentVersions.terms_of_service, TERMS_VERSION);
    assert.equal(initial.body.data.currentVersions.optional_analytics, OPTIONAL_ANALYTICS_VERSION);

    // Reject spoofed userId / policyVersion via .strict() Zod schema
    const spoofed = await callRpc(studentA.token, "recordMyConsent", [
      {
        policyType: "privacy_notice",
        granted: true,
        userId: "00000000-0000-0000-0000-000000000000",
      },
    ]);
    assert.equal(spoofed.status, 400);

    // Cannot decline required privacy_notice
    const declinedRequired = await callRpc(studentA.token, "recordMyConsent", [
      { policyType: "privacy_notice", granted: false },
    ]);
    assert.equal(declinedRequired.status, 400);

    // Accept privacy_notice & terms_of_service; opt out of optional_analytics
    const pRes = await callRpc(studentA.token, "recordMyConsent", [
      { policyType: "privacy_notice", granted: true },
    ]);
    assert.equal(pRes.status, 200);
    assert.equal(pRes.body.data.policyVersion, PRIVACY_POLICY_VERSION);

    const tRes = await callRpc(studentA.token, "recordMyConsent", [
      { policyType: "terms_of_service", granted: true },
    ]);
    assert.equal(tRes.status, 200);

    const optRes = await callRpc(studentA.token, "recordMyConsent", [
      { policyType: "optional_analytics", granted: false },
    ]);
    assert.equal(optRes.status, 200);
    assert.equal(optRes.body.data.granted, false);

    const afterAccept = await callRpc(studentA.token, "getMyConsentStatus");
    assert.equal(afterAccept.status, 200);
    assert.equal(afterAccept.body.data.requiresRenewal, false);
    assert.equal(afterAccept.body.data.records.length, 3);

    // Simulate policy version bump by deleting current privacy record & inserting older version
    await prisma.userConsent.deleteMany({
      where: { userId: studentA.userId, policyType: "privacy_notice" },
    });
    await prisma.userConsent.create({
      data: {
        userId: studentA.userId,
        policyType: "privacy_notice",
        policyVersion: "2025-01-01",
        consentCategory: "notice_acknowledgement",
        granted: true,
      },
    });
    const staleStatus = await callRpc(studentA.token, "getMyConsentStatus");
    assert.equal(staleStatus.status, 200);
    assert.equal(staleStatus.body.data.privacyAccepted, false);
    assert.equal(staleStatus.body.data.requiresRenewal, true);
  } finally {
    await studentA.cleanup();
  }
});

test("P0-E Compliance: student data export enforces ownership, excludes secrets & peers, and audits without payload", async () => {
  const studentA = await createTestUser("student");
  const studentB = await createTestUser("student");
  try {
    // Attempt IDOR by passing studentB ID in args -> rejected by noArgsSchema (400)
    const idorAttempt = await callRpc(studentA.token, "exportMyPersonalData", [studentB.studentId]);
    assert.equal(idorAttempt.status, 400);

    const res = await callRpc(studentA.token, "exportMyPersonalData");
    assert.equal(res.status, 200);
    const exported = res.body.data;
    assert.equal(exported.account.id, studentA.userId);
    assert.equal(exported.student.id, studentA.studentId);

    const serialized = JSON.stringify(exported);
    assert.equal(serialized.includes(studentB.userId), false);
    assert.equal(serialized.includes(studentB.studentId!), false);
    assert.equal(serialized.includes("SUPABASE_SERVICE_ROLE_KEY"), false);

    // Audit log created without dumping student PII payload
    const audit = await prisma.auditLog.findFirst({
      where: { actorUserId: studentA.userId, action: "student_data_exported" },
      orderBy: { createdAt: "desc" },
    });
    assert.ok(audit);
    assert.equal(JSON.stringify(audit.newDataJson).includes("123 Secret Campus Hostel"), false);
  } finally {
    await studentA.cleanup();
    await studentB.cleanup();
  }
});

test("P0-E Compliance: erasure request, duplicate guard, staff review RBAC, anonymization & institutional retention", async () => {
  const student = await createTestUser("student");
  const staff = await createTestUser("staff");
  let companyId = "";
  let driveId = "";
  let appId = "";

  try {
    // Seed an institutional application record that must be retained on erasure
    const company = await prisma.company.create({
      data: { name: `Retention Test Co ${Date.now()}` },
    });
    companyId = company.id;
    const drive = await prisma.jobDrive.create({
      data: {
        companyId,
        title: "Retention Test Drive",
        roleTitle: "QA Engineer",
        driveType: "Full-Time",
        status: "published",
        eligibilityRules: { allowedDepartments: ["CSE"], targetGraduationYear: 2027 },
      },
    });
    driveId = drive.id;
    const app = await prisma.application.create({
      data: {
        studentId: student.studentId!,
        driveId,
        status: "Applied",
        currentStage: "Applied",
      },
    });
    appId = app.id;

    // Student submits erasure request
    const submitRes = await callRpc(student.token, "submitMyErasureRequest", [
      { reason: "Graduated", scope: "personal_profile_and_documents" },
    ]);
    assert.equal(submitRes.status, 200);
    const requestId = submitRes.body.data.id;
    assert.equal(submitRes.body.data.status, "pending");

    // Duplicate active request rejected with 409
    const dupRes = await callRpc(student.token, "submitMyErasureRequest", [
      { reason: "Duplicate attempt" },
    ]);
    assert.equal(dupRes.status, 409);

    // Student cannot review own or any erasure request (403)
    const unauthList = await callRpc(student.token, "getAdminErasureRequests");
    assert.equal(unauthList.status, 403);
    const unauthReview = await callRpc(student.token, "reviewErasureRequest", [
      { requestId, nextStatus: "approved" },
    ]);
    assert.equal(unauthReview.status, 403);

    // Staff transitions: pending -> under_review -> approved -> completed
    for (const nextStatus of ["under_review", "approved", "completed"] as const) {
      const rev = await callRpc(staff.token, "reviewErasureRequest", [
        { requestId, nextStatus, reviewNotes: `Moved to ${nextStatus}` },
      ]);
      assert.equal(rev.status, 200);
      assert.equal(rev.body.data.status, nextStatus);
    }

    // Verify personal data anonymized, account deactivated, and application retained
    const updatedStudent = await prisma.student.findUnique({ where: { id: student.studentId! } });
    assert.equal(updatedStudent?.name, "Anonymized Student");
    assert.equal(updatedStudent?.personalEmail, null);
    assert.equal(updatedStudent?.address, null);
    assert.ok(updatedStudent?.deletedAt);

    const retainedApp = await prisma.application.findUnique({ where: { id: appId } });
    assert.ok(retainedApp, "Institutional application record must be retained after erasure");
  } finally {
    if (appId) await prisma.application.deleteMany({ where: { id: appId } }).catch(() => {});
    if (driveId) await prisma.jobDrive.deleteMany({ where: { id: driveId } }).catch(() => {});
    if (companyId) await prisma.company.deleteMany({ where: { id: companyId } }).catch(() => {});
    await student.cleanup();
    await staff.cleanup();
  }
});

test("P0-E Compliance: bounded retention cleanup is idempotent, preserves institutional records, and cron enforces auth", async () => {
  const oldDate = new Date(Date.now() - 120 * 24 * 60 * 60 * 1000);
  const user = await createTestUser("student");
  let oldNotifId = "";
  let unreadNotifId = "";
  let oldJobId = "";

  try {
    const oldNotif = await prisma.notification.create({
      data: {
        userId: user.userId,
        title: "Old read notice",
        message: "Should be cleaned",
        isRead: true,
        createdAt: oldDate,
      },
    });
    oldNotifId = oldNotif.id;

    const unreadNotif = await prisma.notification.create({
      data: {
        userId: user.userId,
        title: "Old unread notice",
        message: "Should remain",
        isRead: false,
        createdAt: oldDate,
      },
    });
    unreadNotifId = unreadNotif.id;

    const oldJob = await prisma.backgroundJob.create({
      data: {
        jobType: "P0E_RETENTION_TEST",
        payload: {},
        status: "completed",
        updatedAt: oldDate,
      },
    });
    oldJobId = oldJob.id;

    const prevSecret = process.env.QUEUE_SECRET_KEY;
    process.env.QUEUE_SECRET_KEY = prevSecret || "test-p0e-cron-secret";
    try {
      // Cron auth rejection
      const unauthCron = await cronPostHandler(
        new Request("http://127.0.0.1:3000/api/cron/process-jobs", { method: "POST" })
      );
      assert.equal(unauthCron.status, 401);

      // Authorized cron execution runs bounded retention cleanup
      const cronRes = await cronPostHandler(
        new Request("http://127.0.0.1:3000/api/cron/process-jobs", {
          method: "POST",
          headers: { Authorization: `Bearer ${process.env.QUEUE_SECRET_KEY}` },
        })
      );
      assert.equal(cronRes.status, 200);
      const cronJson = await cronRes.json();
      assert.equal(cronJson.ok, true);
      assert.ok(cronJson.retention.deletedReadNotifications >= 1);
      assert.ok(cronJson.retention.deletedFinishedJobs >= 1);
    } finally {
      if (prevSecret === undefined) delete process.env.QUEUE_SECRET_KEY;
      else process.env.QUEUE_SECRET_KEY = prevSecret;
    }

    // Idempotent retry deletes 0 of those already-purged rows & preserves unread/student records
    const retryCleanup = await runTransientRetentionCleanup(500);
    assert.equal(retryCleanup.deletedReadNotifications, 0);
    assert.equal(retryCleanup.deletedFinishedJobs, 0);

    const unreadStillExists = await prisma.notification.findUnique({ where: { id: unreadNotifId } });
    assert.ok(unreadStillExists);
    const studentStillExists = await prisma.student.findUnique({ where: { id: user.studentId! } });
    assert.ok(studentStillExists);
  } finally {
    if (oldNotifId) await prisma.notification.deleteMany({ where: { id: oldNotifId } }).catch(() => {});
    if (unreadNotifId) await prisma.notification.deleteMany({ where: { id: unreadNotifId } }).catch(() => {});
    if (oldJobId) await prisma.backgroundJob.deleteMany({ where: { id: oldJobId } }).catch(() => {});
    await user.cleanup();
  }
});
