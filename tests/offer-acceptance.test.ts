import test from 'node:test';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { POST as rpcHandler } from '../src/app/api/rpc/route';
import { transitionApplication } from '../src/modules/state-engine/server';
import { serverDb } from '../src/infrastructure/database/server-db';
import { prisma } from '../src/infrastructure/database/prisma';

dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

async function createRealTestUser(role: 'admin' | 'student') {
  const unique = `offer_${role}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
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
  if (role === 'student') {
    const student = await prisma.student.create({
      data: {
        userId,
        registerNumber: `REG_${unique}`.toUpperCase(),
        department: 'CSE',
        year: 2027,
        cgpa: 8.8,
      },
    });
    studentId = student.id;
    await prisma.userConsent.createMany({
      data: [
        { userId, policyType: 'privacy_notice', policyVersion: '2026-12-09', consentCategory: 'required', granted: true },
        { userId, policyType: 'terms_of_service', policyVersion: '2026-12-09', consentCategory: 'required', granted: true },
      ],
    });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54321';
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  const client = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: signInData, error: signInErr } = await client.auth.signInWithPassword({ email, password });
  if (signInErr || !signInData.session?.access_token) {
    throw new Error(`Failed to sign in test user: ${signInErr?.message}`);
  }

  const cleanup = async () => {
    if (studentId) {
      await prisma.offer.deleteMany({ where: { studentId } });
      await prisma.application.deleteMany({ where: { studentId } });
      await prisma.student.deleteMany({ where: { id: studentId } });
    }
    await prisma.user.deleteMany({ where: { id: userId } });
    await serverDb.auth.admin.deleteUser(userId);
  };

  return { userId, studentId, token: signInData.session.access_token, cleanup };
}

async function createOfferedApplication(
  studentId: string,
  opts: {
    packageCtc?: string;
    driveStatus?: string;
    appStatus?: string;
    appStage?: string;
    offerStatus?: string;
    acceptanceStatus?: string;
    createOfferRow?: boolean;
  } = {}
) {
  const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const company = await prisma.company.create({
    data: { name: `OfferCo_${unique}`, industry: 'Software' },
  });
  const drive = await prisma.jobDrive.create({
    data: {
      companyId: company.id,
      title: `Role_${unique}`,
      roleTitle: 'Backend Engineer',
      driveType: 'Full-time',
      status: opts.driveStatus ?? 'published',
      packageCtc: opts.packageCtc ?? '10 LPA',
    },
  });
  const app = await prisma.application.create({
    data: {
      studentId,
      driveId: drive.id,
      status: opts.appStatus ?? 'Offered',
      currentStage: opts.appStage ?? 'selection',
    },
  });

  let offer = null;
  if (opts.createOfferRow !== false) {
    offer = await prisma.offer.create({
      data: {
        studentId,
        driveId: drive.id,
        applicationId: app.id,
        companyId: company.id,
        roleTitle: drive.roleTitle,
        packageCtc: parseFloat(String(opts.packageCtc ?? '10').replace(/[^0-9.]/g, '')) || 10,
        offerStatus: opts.offerStatus ?? 'offered',
        acceptanceStatus: opts.acceptanceStatus ?? 'pending',
        joiningStatus: 'pending',
      },
    });
  }

  const cleanup = async () => {
    await prisma.offer.deleteMany({ where: { driveId: drive.id } });
    await prisma.application.deleteMany({ where: { driveId: drive.id } });
    await prisma.jobDrive.deleteMany({ where: { id: drive.id } });
    await prisma.company.deleteMany({ where: { id: company.id } });
  };

  return { company, drive, app, offer, cleanup };
}

test('P0-B2 AuthZ & Schema: Validates 2-arg contract, rejects unauth, cross-student, and malformed payloads', async () => {
  const studentA = await createRealTestUser('student');
  const studentB = await createRealTestUser('student');
  const { drive, cleanup: cleanupOffer } = await createOfferedApplication(studentA.studentId!);

  try {
    // 1. Unauthenticated -> 401
    const resUnauth = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'acceptOffer', args: [studentA.studentId, drive.id] }),
      })
    );
    assert.equal(resUnauth.status, 401);

    // 2. Cross-student ID tampering -> 403
    const resCross = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentB.token}` },
        body: JSON.stringify({ action: 'acceptOffer', args: [studentA.studentId, drive.id] }),
      })
    );
    assert.equal(resCross.status, 403);

    // 3. Malformed legacy 6-arg payload -> 400
    const resMalformed = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentA.token}` },
        body: JSON.stringify({
          action: 'acceptOffer',
          args: [studentA.studentId, drive.id, 'co', 'role', '10 LPA', 'app-id'],
        }),
      })
    );
    assert.equal(resMalformed.status, 400);

    // 4. Valid 2-arg RPC call succeeds and updates Offer + Application + Student + Timeline
    const resValid = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentA.token}` },
        body: JSON.stringify({ action: 'acceptOffer', args: [studentA.studentId, drive.id] }),
      })
    );
    assert.equal(resValid.status, 200);

    const [updatedOffer, updatedApp, updatedStudent, timeline] = await Promise.all([
      prisma.offer.findUniqueOrThrow({ where: { studentId_driveId: { studentId: studentA.studentId!, driveId: drive.id } } }),
      prisma.application.findUniqueOrThrow({ where: { studentId_driveId: { studentId: studentA.studentId!, driveId: drive.id } } }),
      prisma.student.findUniqueOrThrow({ where: { id: studentA.studentId! } }),
      prisma.applicationTimeline.findFirst({ where: { toStatus: 'Accepted', application: { studentId: studentA.studentId!, driveId: drive.id } } }),
    ]);

    assert.equal(updatedOffer.acceptanceStatus, 'accepted');
    assert.equal(updatedOffer.offerStatus, 'accepted');
    assert.equal(updatedApp.status, 'Accepted');
    assert.equal(updatedStudent.placementStatus, 'placed');
    assert.ok(timeline, 'Timeline entry must be recorded');

    // 5. Re-accepting already accepted offer -> 409
    const resDup = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentA.token}` },
        body: JSON.stringify({ action: 'acceptOffer', args: [studentA.studentId, drive.id] }),
      })
    );
    assert.equal(resDup.status, 409);
  } finally {
    await cleanupOffer();
    await studentA.cleanup();
    await studentB.cleanup();
  }
});

test('P0-B2 Validity & State Consistency: Rejects missing, revoked, expired, invalid-drive, invalid-transition offers and syncs rollback', async () => {
  const student = await createRealTestUser('student');
  const admin = await createRealTestUser('admin');

  const noOffer = await createOfferedApplication(student.studentId!, { createOfferRow: false });
  const revokedOffer = await createOfferedApplication(student.studentId!, { offerStatus: 'revoked' });
  const expiredOffer = await createOfferedApplication(student.studentId!, { offerStatus: 'expired' });
  const cancelledDrive = await createOfferedApplication(student.studentId!, { driveStatus: 'cancelled' });
  const appliedOnly = await createOfferedApplication(student.studentId!, { appStatus: 'Applied', appStage: 'applied' });
  const rollbackCase = await createOfferedApplication(student.studentId!, { packageCtc: '12 LPA' });

  try {
    for (const [label, dId, expectedStatus] of [
      ['nonexistent offer', noOffer.drive.id, 404],
      ['revoked offer', revokedOffer.drive.id, 400],
      ['expired offer', expiredOffer.drive.id, 400],
      ['cancelled drive', cancelledDrive.drive.id, 400],
      ['invalid transition (Applied -> Accepted)', appliedOnly.drive.id, 400],
    ] as const) {
      const res = await rpcHandler(
        new Request('http://localhost:3000/api/rpc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${student.token}` },
          body: JSON.stringify({ action: 'acceptOffer', args: [student.studentId, dId] }),
        })
      );
      assert.equal(res.status, expectedStatus, `${label} should return HTTP ${expectedStatus}`);
    }

    // Valid accept via admin, then backward transition Accepted -> Offered must revert Offer & Student.placementStatus
    const resAdminAccept = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
        body: JSON.stringify({ action: 'acceptOffer', args: [student.studentId, rollbackCase.drive.id] }),
      })
    );
    assert.equal(resAdminAccept.status, 200);

    await transitionApplication({
      applicationId: rollbackCase.app.id,
      targetStageId: 'offered',
      actorId: admin.userId,
      actorRole: 'admin',
      remarks: 'Revert acceptance',
    });

    const [revertedOffer, revertedStudent] = await Promise.all([
      prisma.offer.findUniqueOrThrow({ where: { id: rollbackCase.offer!.id } }),
      prisma.student.findUniqueOrThrow({ where: { id: student.studentId! } }),
    ]);
    assert.equal(revertedOffer.acceptanceStatus, 'pending');
    assert.equal(revertedOffer.offerStatus, 'offered');
    assert.notEqual(revertedStudent.placementStatus, 'placed');
  } finally {
    await noOffer.cleanup();
    await revokedOffer.cleanup();
    await expiredOffer.cleanup();
    await cancelledDrive.cleanup();
    await appliedOnly.cleanup();
    await rollbackCase.cleanup();
    await student.cleanup();
    await admin.cleanup();
  }
});

test('P0-B2 Concurrency & Policy: Simultaneous acceptOffer calls cannot double-accept or exceed maxOffersAllowed', async () => {
  const student = await createRealTestUser('student');
  const offer1 = await createOfferedApplication(student.studentId!, { packageCtc: '10 LPA' });
  const offer2 = await createOfferedApplication(student.studentId!, { packageCtc: '10 LPA' });
  const upgradeOffer = await createOfferedApplication(student.studentId!, { packageCtc: '20 LPA' });

  const policy = await prisma.placementPolicy.create({
    data: {
      name: `OfferCap_${Date.now()}`,
      maxOffersAllowed: 1,
      upgradePolicyCtcMultiplier: 1.5,
      isActive: true,
      isDefault: true,
    },
  });

  try {
    // 1. Two simultaneous requests accepting the SAME offer -> exactly 1 succeeds (200), 1 fails (409)
    const sameOfferResults = await Promise.all([
      rpcHandler(
        new Request('http://localhost:3000/api/rpc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${student.token}` },
          body: JSON.stringify({ action: 'acceptOffer', args: [student.studentId, offer1.drive.id] }),
        })
      ),
      rpcHandler(
        new Request('http://localhost:3000/api/rpc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${student.token}` },
          body: JSON.stringify({ action: 'acceptOffer', args: [student.studentId, offer1.drive.id] }),
        })
      ),
    ]);
    const sameStatuses = sameOfferResults.map((r) => r.status).sort();
    assert.deepEqual(sameStatuses, [200, 409]);

    // 2. Conflicting offer2 (10 LPA < 10 * 1.5) must be blocked (403)
    const resConflict = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${student.token}` },
        body: JSON.stringify({ action: 'acceptOffer', args: [student.studentId, offer2.drive.id] }),
      })
    );
    assert.equal(resConflict.status, 403);

    // 3. Upgrade offer (20 LPA >= 10 * 1.5 = 15 LPA) is permitted (200)
    const resUpgrade = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${student.token}` },
        body: JSON.stringify({ action: 'acceptOffer', args: [student.studentId, upgradeOffer.drive.id] }),
      })
    );
    assert.equal(resUpgrade.status, 200);

    // 4. Simultaneous conflicting offer test on a fresh student with maxOffersAllowed: 1
    const student2 = await createRealTestUser('student');
    const c1 = await createOfferedApplication(student2.studentId!, { packageCtc: '10 LPA' });
    const c2 = await createOfferedApplication(student2.studentId!, { packageCtc: '10 LPA' });
    try {
      const concurrentConflicts = await Promise.all([
        rpcHandler(
          new Request('http://localhost:3000/api/rpc', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${student2.token}` },
            body: JSON.stringify({ action: 'acceptOffer', args: [student2.studentId, c1.drive.id] }),
          })
        ),
        rpcHandler(
          new Request('http://localhost:3000/api/rpc', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${student2.token}` },
            body: JSON.stringify({ action: 'acceptOffer', args: [student2.studentId, c2.drive.id] }),
          })
        ),
      ]);
      const statuses = concurrentConflicts.map((r) => r.status).sort();
      assert.deepEqual(statuses, [200, 403], 'At most one conflicting offer may be accepted under concurrency');

      const acceptedCount = await prisma.offer.count({
        where: { studentId: student2.studentId!, acceptanceStatus: 'accepted', deletedAt: null },
      });
      assert.equal(acceptedCount, 1);
    } finally {
      await c1.cleanup();
      await c2.cleanup();
      await student2.cleanup();
    }
  } finally {
    await prisma.placementPolicy.deleteMany({ where: { id: policy.id } });
    await offer1.cleanup();
    await offer2.cleanup();
    await upgradeOffer.cleanup();
    await student.cleanup();
  }
});
