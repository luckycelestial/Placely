import test from "node:test";
import assert from "node:assert/strict";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";

dotenv.config({ path: ".env.local" });
dotenv.config({ path: ".env" });

import { prisma } from "../src/infrastructure/database/prisma";
import { POST as rpcHandler } from "../src/app/api/rpc/route";
import {
  reviewErasureRequest,
  retryErasureExternalOperations,
  resolveErasureExternalOperation,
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

async function createUser(role: "student" | "staff" | "admin") {
  const unique = `p0eh_${role}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const email = `${unique}@placely.test`;
  const password = `TestPass!_${unique}`;

  const { data: created, error } = await adminAuth.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !created.user) throw new Error(error?.message || "auth create failed");
  const userId = created.user.id;

  await prisma.user.create({
    data: { id: userId, email, name: `P0EH ${role}`, role },
  });

  let studentId: string | undefined;
  if (role === "student") {
    const student = await prisma.student.create({
      data: {
        userId,
        registerNumber: `REG_${unique}`.toUpperCase(),
        name: `Student ${unique}`,
        department: "CSE",
        year: 2027,
        cgpa: 8.5,
        activeArrears: 0,
      },
    });
    studentId = student.id;
  }

  const { data: signInData, error: signInErr } = await anonAuth.auth.signInWithPassword({
    email,
    password,
  });
  if (signInErr || !signInData.session) throw new Error(signInErr?.message || "sign-in failed");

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
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action, args }),
  });
  const res = await rpcHandler(req);
  const body = await res.json();
  return { status: res.status, body };
}

test("P0-E-H RLS: direct SQL/PostgREST role boundaries on user_consents, erasure_requests, and erasure_external_operations", async () => {
  const studentA = await createUser("student");
  const studentB = await createUser("student");
  const staff = await createUser("staff");

  try {
    // Seed records via trusted RPCs
    await callRpc(studentA.token, "recordMyConsent", [{ policyType: "privacy_notice", granted: true }]);
    await callRpc(studentB.token, "recordMyConsent", [{ policyType: "privacy_notice", granted: true }]);
    const reqA = await callRpc(studentA.token, "submitMyErasureRequest", [{ reason: "RLS test A" }]);
    const reqB = await callRpc(studentB.token, "submitMyErasureRequest", [{ reason: "RLS test B" }]);
    const reqAId = reqA.body.data.id as string;
    const reqBId = reqB.body.data.id as string;

    // 1. anon role denied
    for (const table of ["user_consents", "erasure_requests", "erasure_external_operations"]) {
      await assert.rejects(
        () =>
          prisma.$transaction(async (tx) => {
            await tx.$executeRawUnsafe(`SET LOCAL ROLE anon`);
            await tx.$queryRawUnsafe(`SELECT id FROM public.${table} LIMIT 1`);
          }),
        /permission denied/i
      );
    }

    // 2. authenticated Student A can read own records, cannot read Student B's, cannot UPDATE/DELETE/INSERT directly
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE authenticated`);
      await tx.$executeRawUnsafe(`SELECT set_config('request.jwt.claim.sub', '${studentA.userId}', true)`);

      const ownConsents = await tx.$queryRawUnsafe<Array<{ user_id: string }>>(
        `SELECT user_id FROM public.user_consents`
      );
      assert.equal(ownConsents.length, 1);
      assert.equal(ownConsents[0].user_id, studentA.userId);

      const ownRequests = await tx.$queryRawUnsafe<Array<{ id: string; user_id: string }>>(
        `SELECT id, user_id FROM public.erasure_requests`
      );
      assert.equal(ownRequests.length, 1);
      assert.equal(ownRequests[0].id, reqAId);

      // Cannot read Student B's request
      const peerReq = await tx.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM public.erasure_requests WHERE id = '${reqBId}'::uuid`
      );
      assert.equal(peerReq.length, 0);
    });

    // Student A cannot UPDATE or DELETE user_consents directly
    await assert.rejects(
      () =>
        prisma.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(`SET LOCAL ROLE authenticated`);
          await tx.$executeRawUnsafe(`SELECT set_config('request.jwt.claim.sub', '${studentA.userId}', true)`);
          await tx.$executeRawUnsafe(`DELETE FROM public.user_consents WHERE user_id = '${studentA.userId}'::uuid`);
        }),
      /permission denied/i
    );

    // Student A cannot UPDATE erasure_requests status to completed (0 rows updated due to staff-only WITH CHECK/USING)
    const studentUpdateCount = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE authenticated`);
      await tx.$executeRawUnsafe(`SELECT set_config('request.jwt.claim.sub', '${studentA.userId}', true)`);
      return tx.$executeRawUnsafe(
        `UPDATE public.erasure_requests SET status = 'completed' WHERE id = '${reqAId}'::uuid`
      );
    });
    assert.equal(studentUpdateCount, 0);

    // Student A cannot DELETE erasure_requests directly
    await assert.rejects(
      () =>
        prisma.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(`SET LOCAL ROLE authenticated`);
          await tx.$executeRawUnsafe(`SELECT set_config('request.jwt.claim.sub', '${studentA.userId}', true)`);
          await tx.$executeRawUnsafe(`DELETE FROM public.erasure_requests WHERE id = '${reqAId}'::uuid`);
        }),
      /permission denied/i
    );

    // Student A cannot read erasure_external_operations
    const studentOps = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE authenticated`);
      await tx.$executeRawUnsafe(`SELECT set_config('request.jwt.claim.sub', '${studentA.userId}', true)`);
      return tx.$queryRawUnsafe<Array<{ id: string }>>(`SELECT id FROM public.erasure_external_operations`);
    });
    assert.equal(studentOps.length, 0);

    // 3. Staff can SELECT and UPDATE erasure_requests via RLS
    const staffUpdated = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE authenticated`);
      await tx.$executeRawUnsafe(`SELECT set_config('request.jwt.claim.sub', '${staff.userId}', true)`);
      return tx.$executeRawUnsafe(
        `UPDATE public.erasure_requests SET status = 'under_review' WHERE id = '${reqAId}'::uuid`
      );
    });
    assert.equal(staffUpdated, 1);

    // 4. service_role retains full access
    const serviceCount = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE service_role`);
      return tx.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM public.erasure_requests WHERE id IN ('${reqAId}'::uuid, '${reqBId}'::uuid)`
      );
    });
    assert.equal(serviceCount.length, 2);
  } finally {
    await studentA.cleanup();
    await studentB.cleanup();
    await staff.cleanup();
  }
});

test("P0-E-H Concurrency: simultaneous duplicate erasure submissions and staff transition locking", async () => {
  const student = await createUser("student");
  const staff1 = await createUser("staff");
  const staff2 = await createUser("staff");

  try {
    // 1. 3 simultaneous submissions -> exactly 1 succeeds (200), 2 fail (409)
    const submissions = await Promise.all([
      callRpc(student.token, "submitMyErasureRequest", [{ reason: "Race 1" }]),
      callRpc(student.token, "submitMyErasureRequest", [{ reason: "Race 2" }]),
      callRpc(student.token, "submitMyErasureRequest", [{ reason: "Race 3" }]),
    ]);
    const okSubs = submissions.filter((r) => r.status === 200);
    const conflictSubs = submissions.filter((r) => r.status === 409);
    assert.equal(okSubs.length, 1);
    assert.equal(conflictSubs.length, 2);

    const activeRows = await prisma.erasureRequest.findMany({ where: { userId: student.userId } });
    assert.equal(activeRows.length, 1);
    const requestId = activeRows[0].id;

    // 2. Concurrent identical transitions (pending -> under_review) -> 1 succeeds, 1 conflicts (409)
    const sameTransition = await Promise.all([
      callRpc(staff1.token, "reviewErasureRequest", [{ requestId, nextStatus: "under_review" }]),
      callRpc(staff2.token, "reviewErasureRequest", [{ requestId, nextStatus: "under_review" }]),
    ]);
    assert.equal(sameTransition.filter((r) => r.status === 200).length, 1);
    assert.equal(sameTransition.filter((r) => r.status === 409).length, 1);

    // 3. Concurrent incompatible transitions (approved -> completed vs approved -> rejected) -> 1 commits, 1 conflicts (409)
    await callRpc(staff1.token, "reviewErasureRequest", [{ requestId, nextStatus: "approved" }]);
    const incompat = await Promise.all([
      callRpc(staff1.token, "reviewErasureRequest", [{ requestId, nextStatus: "completed" }]),
      callRpc(staff2.token, "reviewErasureRequest", [{ requestId, nextStatus: "rejected" }]),
    ]);
    assert.equal(incompat.filter((r) => r.status === 200).length, 1);
    assert.equal(incompat.filter((r) => r.status === 409).length, 1);

    // Concurrent update against completed/completing/rejected request fails (409)
    const staleUpdate = await callRpc(staff1.token, "reviewErasureRequest", [
      { requestId, nextStatus: "approved" },
    ]);
    assert.equal(staleUpdate.status, 409);

    // After terminal 'rejected' state on a separate student, submitting a new request succeeds
    const studentRejected = await createUser("student");
    try {
      const r1 = await callRpc(studentRejected.token, "submitMyErasureRequest", [{ reason: "First" }]);
      assert.equal(r1.status, 200);
      await callRpc(staff1.token, "reviewErasureRequest", [
        { requestId: r1.body.data.id, nextStatus: "rejected" },
      ]);
      const r2 = await callRpc(studentRejected.token, "submitMyErasureRequest", [{ reason: "Second after reject" }]);
      assert.equal(r2.status, 200);
    } finally {
      await studentRejected.cleanup();
    }
  } finally {
    await student.cleanup();
    await staff1.cleanup();
    await staff2.cleanup();
  }
});

test("P0-E-H Outbox & Retry Safety: Drive failure, Auth failure, idempotent 404/already-banned, permanent failure resolution", async () => {
  const student1 = await createUser("student");
  const student2 = await createUser("student");
  const staff = await createUser("staff");

  try {
    // Seed Drive docs for student1
    await prisma.studentDocument.create({
      data: {
        studentId: student1.studentId!,
        documentType: "resume",
        title: "Resume PDF",
        url: "https://drive.google.com/file/d/drive-file-fail-then-ok/view",
        driveFileId: "drive-file-fail-then-ok",
        storageProvider: "google_drive",
      },
    });
    await prisma.studentDocument.create({
      data: {
        studentId: student1.studentId!,
        documentType: "marksheet",
        title: "Marksheet PDF",
        url: "https://drive.google.com/file/d/drive-file-already-404/view",
        driveFileId: "drive-file-already-404",
        storageProvider: "google_drive",
      },
    });

    const req1Res = await callRpc(student1.token, "submitMyErasureRequest", [{ reason: "Outbox test" }]);
    const req1Id = req1Res.body.data.id as string;

    // Invalid transition before approval leaves 0 external ops
    await assert.rejects(
      () => reviewErasureRequest({ requestId: req1Id, reviewerUserId: staff.userId, nextStatus: "completed" }),
      /Invalid erasure request transition/
    );
    assert.equal(await prisma.erasureExternalOperation.count({ where: { erasureRequestId: req1Id } }), 0);

    await reviewErasureRequest({ requestId: req1Id, reviewerUserId: staff.userId, nextStatus: "approved" });

    // Both Drive (for first file) and Auth ban fail on first attempt; second file returns 404 (idempotent success)
    const completing = await reviewErasureRequest(
      { requestId: req1Id, reviewerUserId: staff.userId, nextStatus: "completed" },
      {
        deleteDriveFile: async (fileId) => {
          if (fileId === "drive-file-already-404") throw new Error("404 File not found");
          throw new Error("Transient Drive 503");
        },
        banAuthUser: async () => {
          throw new Error("Transient Auth timeout");
        },
      }
    );

    assert.equal(completing.status, "completing");
    assert.equal(completing.completedAt, null);
    assert.equal(completing.externalOps?.length, 3);
    assert.equal(completing.externalOps?.find((o) => o.lastError?.includes("Drive"))?.status, "failed_retryable");
    assert.equal(completing.externalOps?.find((o) => o.lastError?.includes("Auth"))?.status, "failed_retryable");

    // Student view does NOT expose externalOps or Drive file IDs
    const studentView = await callRpc(student1.token, "getMyErasureRequests");
    assert.equal(studentView.status, 200);
    assert.equal(studentView.body.data[0].externalOps, undefined);
    assert.equal(JSON.stringify(studentView.body.data).includes("drive-file-fail-then-ok"), false);

    // Retry Drive only (Auth still fails) -> stays completing
    const partialRetry = await retryErasureExternalOperations(
      { requestId: req1Id, reviewerUserId: staff.userId },
      {
        deleteDriveFile: async () => true,
        banAuthUser: async () => {
          throw new Error("Auth still down");
        },
      }
    );
    assert.equal(partialRetry.status, "completing");

    // Retry Auth (already banned idempotent success) -> transitions to completed
    const finalRetry = await retryErasureExternalOperations(
      { requestId: req1Id, reviewerUserId: staff.userId },
      {
        deleteDriveFile: async () => true,
        banAuthUser: async () => {
          throw new Error("User already banned");
        },
      }
    );
    assert.equal(finalRetry.status, "completed");
    assert.ok(finalRetry.completedAt);

    // Retrying an already completed request is rejected cleanly
    await assert.rejects(
      () => retryErasureExternalOperations({ requestId: req1Id, reviewerUserId: staff.userId }),
      /Cannot retry external operations/
    );

    // Test permanent failure + manual staff resolution on student2
    const req2Res = await callRpc(student2.token, "submitMyErasureRequest", [{ reason: "Permanent fail test" }]);
    const req2Id = req2Res.body.data.id as string;
    await reviewErasureRequest({ requestId: req2Id, reviewerUserId: staff.userId, nextStatus: "approved" });
    await reviewErasureRequest(
      { requestId: req2Id, reviewerUserId: staff.userId, nextStatus: "completed" },
      {
        deleteDriveFile: async () => true,
        banAuthUser: async () => {
          throw new Error("Auth error");
        },
      }
    );
    // Exhaust maxAttempts=5
    await prisma.erasureExternalOperation.updateMany({
      where: { erasureRequestId: req2Id },
      data: { attempts: 4, nextRetryAt: null },
    });
    const permRes = await retryErasureExternalOperations(
      { requestId: req2Id, reviewerUserId: staff.userId },
      {
        banAuthUser: async () => {
          throw new Error("Permanent Auth failure");
        },
      }
    );
    assert.equal(permRes.status, "completing");
    const permOp = permRes.externalOps?.[0];
    assert.equal(permOp?.status, "failed_permanent");

    // Staff manually resolves permanent failure -> completes request
    const resolved = await resolveErasureExternalOperation({
      operationId: permOp!.id,
      reviewerUserId: staff.userId,
      resolutionNotes: "Verified user disabled manually in Supabase dashboard",
    });
    assert.equal(resolved.status, "completed");
  } finally {
    await student1.cleanup();
    await student2.cleanup();
    await staff.cleanup();
  }
});

test("P0-E-H1 Retry Limits: 5-attempt cap, concurrent manual retries, crashed 5th claim, and student RPC 403", async () => {
  const student = await createUser("student");
  const studentOther = await createUser("student");
  const staff = await createUser("staff");

  try {
    const reqRes = await callRpc(student.token, "submitMyErasureRequest", [{ reason: "Retry limit test" }]);
    const requestId = reqRes.body.data.id as string;
    await reviewErasureRequest({ requestId, reviewerUserId: staff.userId, nextStatus: "approved" });

    let providerCalls = 0;
    await reviewErasureRequest(
      { requestId, reviewerUserId: staff.userId, nextStatus: "completed" },
      {
        banAuthUser: async () => {
          providerCalls++;
          throw new Error("Auth provider down");
        },
      }
    );
    assert.equal(providerCalls, 1);

    const op = await prisma.erasureExternalOperation.findFirstOrThrow({
      where: { erasureRequestId: requestId },
    });

    // Unauthorized student cannot retry or manually resolve via /api/rpc (403)
    const unauthRetry = await callRpc(studentOther.token, "retryErasureExternalOperations", [{ requestId }]);
    assert.equal(unauthRetry.status, 403);
    const unauthResolve = await callRpc(studentOther.token, "resolveErasureExternalOperation", [
      { operationId: op.id, resolutionNotes: "Attempted student bypass" },
    ]);
    assert.equal(unauthResolve.status, 403);

    // 1 & 4. At 4 attempts, 3 concurrent manual retries allow ONLY the 5th attempt and cannot exceed 5
    await prisma.erasureExternalOperation.update({
      where: { id: op.id },
      data: { attempts: 4, status: "failed_retryable", nextRetryAt: null },
    });

    providerCalls = 0;
    const concurrentRetries = await Promise.allSettled([
      retryErasureExternalOperations(
        { requestId, reviewerUserId: staff.userId },
        {
          banAuthUser: async () => {
            providerCalls++;
            throw new Error("Auth still down on 5th attempt");
          },
        }
      ),
      retryErasureExternalOperations(
        { requestId, reviewerUserId: staff.userId },
        {
          banAuthUser: async () => {
            providerCalls++;
            throw new Error("Auth still down on 5th attempt");
          },
        }
      ),
      retryErasureExternalOperations(
        { requestId, reviewerUserId: staff.userId },
        {
          banAuthUser: async () => {
            providerCalls++;
            throw new Error("Auth still down on 5th attempt");
          },
        }
      ),
    ]);

    assert.equal(providerCalls, 1, "Exactly one 5th attempt should reach the provider");
    assert.ok(concurrentRetries.some((r) => r.status === "fulfilled"));

    const afterFifth = await prisma.erasureExternalOperation.findUniqueOrThrow({ where: { id: op.id } });
    assert.equal(afterFifth.attempts, 5);
    assert.equal(afterFifth.status, "failed_permanent");

    // 2 & 3. At 5 attempts (failed_permanent), manual retry is rejected and does NOT call provider
    providerCalls = 0;
    await assert.rejects(
      () =>
        retryErasureExternalOperations(
          { requestId, reviewerUserId: staff.userId },
          {
            banAuthUser: async () => {
              providerCalls++;
            },
          }
        ),
      /Maximum retry attempts reached/
    );
    assert.equal(providerCalls, 0);

    // 5. Simulated worker crash after 5th claim (status left 'pending' with attempts = 5) cannot trigger a 6th call
    await prisma.erasureExternalOperation.update({
      where: { id: op.id },
      data: { status: "pending", attempts: 5, nextRetryAt: null },
    });
    providerCalls = 0;
    await assert.rejects(
      () =>
        retryErasureExternalOperations(
          { requestId, reviewerUserId: staff.userId },
          {
            banAuthUser: async () => {
              providerCalls++;
            },
          }
        ),
      /Maximum retry attempts reached/
    );
    assert.equal(providerCalls, 0);

    const promotedAfterCrash = await prisma.erasureExternalOperation.findUniqueOrThrow({ where: { id: op.id } });
    assert.equal(promotedAfterCrash.attempts, 5);
    assert.equal(promotedAfterCrash.status, "failed_permanent");

    // 6. Authorized manual resolution via /api/rpc works with mandatory notes and audit log
    const resolvedRpc = await callRpc(staff.token, "resolveErasureExternalOperation", [
      { operationId: op.id, resolutionNotes: "Manually banned user in Supabase Auth console" },
    ]);
    assert.equal(resolvedRpc.status, 200);
    assert.equal(resolvedRpc.body.data.status, "completed");

    const audit = await prisma.auditLog.findFirst({
      where: { entityId: op.id, action: "erasure_external_op_resolved" },
    });
    assert.ok(audit);
  } finally {
    await student.cleanup();
    await studentOther.cleanup();
    await staff.cleanup();
  }
});
