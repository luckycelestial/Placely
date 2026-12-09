import test from 'node:test';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { POST as rpcHandler } from '../src/app/api/rpc/route';
import { applyToDrive, applyToDriveWithForm } from '../src/modules/applications/server';
import { serverDb } from '../src/infrastructure/database/server-db';
import { prisma } from '../src/infrastructure/database/prisma';

dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

async function createRealTestUser(
  role: 'admin' | 'student',
  studentOverrides: Partial<{
    department: string;
    year: number;
    cgpa: number;
    activeArrears: number;
    historyOfBacklogs: boolean;
  }> = {}
) {
  const unique = `elig_${role}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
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
        department: studentOverrides.department ?? 'CSE',
        year: studentOverrides.year ?? 2027,
        cgpa: studentOverrides.cgpa ?? 8.5,
        activeArrears: studentOverrides.activeArrears ?? 0,
        historyOfBacklogs: studentOverrides.historyOfBacklogs ?? false,
      },
    });
    studentId = student.id;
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

async function createTestCompanyAndDrive(overrides: {
  status?: string;
  batch?: string | null;
  packageCtc?: string;
  applicationStart?: Date | null;
  applicationEnd?: Date | null;
  eligibilityRules?: Record<string, unknown>;
} = {}) {
  const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const company = await prisma.company.create({
    data: { name: `EligCo_${unique}`, industry: 'Software' },
  });
  const drive = await prisma.jobDrive.create({
    data: {
      companyId: company.id,
      title: `Drive_${unique}`,
      roleTitle: 'Software Engineer',
      driveType: 'Full-time',
      status: overrides.status ?? 'published',
      batch: overrides.batch !== undefined ? overrides.batch : '2027',
      packageCtc: overrides.packageCtc ?? '10 LPA',
      applicationStart: overrides.applicationStart ?? new Date(Date.now() - 3600_000),
      applicationEnd: overrides.applicationEnd ?? new Date(Date.now() + 86400_000),
      eligibilityRules: (overrides.eligibilityRules ?? {
        minCgpa: 7.5,
        allowedDepartments: ['CSE', 'IT'],
        maxActiveArrears: 0,
        allowHistoryOfBacklogs: false,
      }) as object,
    },
  });

  const cleanup = async () => {
    await prisma.application.deleteMany({ where: { driveId: drive.id } });
    await prisma.jobDrive.deleteMany({ where: { id: drive.id } });
    await prisma.company.deleteMany({ where: { id: company.id } });
  };

  return { company, drive, cleanup };
}

test('P0-B1 RPC AuthZ: Unauthenticated, non-student, and cross-student applyToDrive requests are rejected', async () => {
  const studentA = await createRealTestUser('student');
  const studentB = await createRealTestUser('student');
  const admin = await createRealTestUser('admin');
  const { drive, cleanup: cleanupDrive } = await createTestCompanyAndDrive();

  try {
    // 1. Unauthenticated -> 401
    const resUnauth = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'applyToDrive', args: [studentA.studentId, drive.id] }),
      })
    );
    assert.equal(resUnauth.status, 401);

    // 2. Non-student (admin) -> 403
    const resAdmin = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${admin.token}`,
        },
        body: JSON.stringify({ action: 'applyToDrive', args: [studentA.studentId, drive.id] }),
      })
    );
    assert.equal(resAdmin.status, 403);

    // 3. Cross-student ID tampering -> 403
    const resCross = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studentA.token}`,
        },
        body: JSON.stringify({ action: 'applyToDrive', args: [studentB.studentId, drive.id] }),
      })
    );
    assert.equal(resCross.status, 403);

    const resCrossForm = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studentA.token}`,
        },
        body: JSON.stringify({
          action: 'applyToDriveWithForm',
          args: [{ studentId: studentB.studentId, driveId: drive.id, responses: {} }],
        }),
      })
    );
    assert.equal(resCrossForm.status, 403);

    const appCount = await prisma.application.count({ where: { driveId: drive.id } });
    assert.equal(appCount, 0, 'Rejected RPC calls must not create application records');
  } finally {
    await cleanupDrive();
    await studentA.cleanup();
    await studentB.cleanup();
    await admin.cleanup();
  }
});

test('P0-B1 Eligibility: Enforces CGPA, department, batch/year, backlogs, drive status, deadline, and form validation', async () => {
  const eligibleStudent = await createRealTestUser('student', {
    department: 'CSE',
    year: 2027,
    cgpa: 8.5,
    activeArrears: 0,
    historyOfBacklogs: false,
  });
  const lowCgpaStudent = await createRealTestUser('student', { cgpa: 6.8 });
  const wrongDeptStudent = await createRealTestUser('student', { department: 'MECH' });
  const wrongBatchStudent = await createRealTestUser('student', { year: 2028 });
  const arrearsStudent = await createRealTestUser('student', { activeArrears: 1 });
  const historyStudent = await createRealTestUser('student', { historyOfBacklogs: true });

  const openDrive = await createTestCompanyAndDrive({ status: 'published', batch: '2027' });
  const draftDrive = await createTestCompanyAndDrive({ status: 'draft' });
  const closedDrive = await createTestCompanyAndDrive({ status: 'closed' });
  const expiredDrive = await createTestCompanyAndDrive({
    status: 'published',
    applicationEnd: new Date(Date.now() - 60_000),
  });
  const formDrive = await createTestCompanyAndDrive({
    status: 'published',
    eligibilityRules: {
      minCgpa: 7.0,
      allowedDepartments: ['CSE'],
      custom_questions: [{ id: 'q1', label: 'Why join?', type: 'text', required: true }],
    },
  });

  try {
    // Ineligible CGPA
    await assert.rejects(
      () => applyToDrive(lowCgpaStudent.studentId!, openDrive.drive.id),
      (err: any) => err.code === 'NOT_ELIGIBLE' && /CGPA/i.test(err.message)
    );

    // Ineligible Department
    await assert.rejects(
      () => applyToDrive(wrongDeptStudent.studentId!, openDrive.drive.id),
      (err: any) => err.code === 'NOT_ELIGIBLE' && /Department/i.test(err.message)
    );

    // Ineligible Batch/Year
    await assert.rejects(
      () => applyToDrive(wrongBatchStudent.studentId!, openDrive.drive.id),
      (err: any) => err.code === 'NOT_ELIGIBLE' && /Graduation year/i.test(err.message)
    );

    // Active Arrears
    await assert.rejects(
      () => applyToDrive(arrearsStudent.studentId!, openDrive.drive.id),
      (err: any) => err.code === 'NOT_ELIGIBLE' && /arrears/i.test(err.message)
    );

    // Backlog History
    await assert.rejects(
      () => applyToDrive(historyStudent.studentId!, openDrive.drive.id),
      (err: any) => err.code === 'NOT_ELIGIBLE' && /backlogs/i.test(err.message)
    );

    // Draft Drive
    await assert.rejects(
      () => applyToDrive(eligibleStudent.studentId!, draftDrive.drive.id),
      (err: any) => err.code === 'DRIVE_NOT_OPEN'
    );

    // Closed Drive
    await assert.rejects(
      () => applyToDrive(eligibleStudent.studentId!, closedDrive.drive.id),
      (err: any) => err.code === 'DRIVE_NOT_OPEN'
    );

    // Expired Deadline
    await assert.rejects(
      () => applyToDrive(eligibleStudent.studentId!, expiredDrive.drive.id),
      (err: any) => err.code === 'APPLICATION_DEADLINE_PASSED'
    );

    // Missing Form Answers (via applyToDrive and applyToDriveWithForm)
    await assert.rejects(
      () => applyToDrive(eligibleStudent.studentId!, formDrive.drive.id),
      (err: any) => err.code === 'INVALID_FORM_RESPONSE'
    );
    await assert.rejects(
      () =>
        applyToDriveWithForm({
          studentId: eligibleStudent.studentId!,
          driveId: formDrive.drive.id,
          responses: { q1: '' },
        }),
      (err: any) => err.code === 'INVALID_FORM_RESPONSE'
    );

    // Valid applyToDriveWithForm succeeds
    const formApp = await applyToDriveWithForm({
      studentId: eligibleStudent.studentId!,
      driveId: formDrive.drive.id,
      responses: { q1: 'Excited to build scalable systems.' },
    });
    assert.equal(formApp.drive_id, formDrive.drive.id);

    // Valid applyToDrive succeeds
    const openApp = await applyToDrive(eligibleStudent.studentId!, openDrive.drive.id);
    assert.equal(openApp.drive_id, openDrive.drive.id);

    // Duplicate application rejected
    await assert.rejects(
      () => applyToDrive(eligibleStudent.studentId!, openDrive.drive.id),
      (err: any) => err.code === 'ALREADY_APPLIED'
    );

    // Verify rejected drives have 0 applications
    const rejectedCounts = await prisma.application.count({
      where: {
        driveId: { in: [draftDrive.drive.id, closedDrive.drive.id, expiredDrive.drive.id] },
      },
    });
    assert.equal(rejectedCounts, 0);
  } finally {
    await openDrive.cleanup();
    await draftDrive.cleanup();
    await closedDrive.cleanup();
    await expiredDrive.cleanup();
    await formDrive.cleanup();
    await eligibleStudent.cleanup();
    await lowCgpaStudent.cleanup();
    await wrongDeptStudent.cleanup();
    await wrongBatchStudent.cleanup();
    await arrearsStudent.cleanup();
    await historyStudent.cleanup();
  }
});

test('P0-B1 Concurrency & Policy: Concurrent duplicate applies create only 1 row and PlacementPolicy is enforced', async () => {
  const student = await createRealTestUser('student', { cgpa: 7.2 });
  const drive = await createTestCompanyAndDrive({
    eligibilityRules: { minCgpa: 6.5 },
  });
  const policy = await prisma.placementPolicy.create({
    data: {
      name: `StrictPolicy_${Date.now()}`,
      minCgpa: 8.0,
      maxActiveArrears: 0,
      allowHistoryOfBacklogs: false,
      maxOffersAllowed: 1,
      isActive: true,
      isDefault: true,
    },
  });

  try {
    // 1. Blocked by active PlacementPolicy (7.2 < 8.0) even though drive minCgpa is 6.5
    await assert.rejects(
      () => applyToDrive(student.studentId!, drive.drive.id),
      (err: any) => err.code === 'NOT_ELIGIBLE' && /policy/i.test(err.message)
    );

    // Lower policy minCgpa so student becomes eligible, then fire concurrent duplicate applications
    await prisma.placementPolicy.update({
      where: { id: policy.id },
      data: { minCgpa: 6.0 },
    });

    const results = await Promise.allSettled([
      applyToDrive(student.studentId!, drive.drive.id),
      applyToDrive(student.studentId!, drive.drive.id),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 1, 'Exactly one concurrent apply should succeed');
    assert.equal(rejected.length, 1, 'Second concurrent apply must be rejected');

    const count = await prisma.application.count({
      where: { studentId: student.studentId!, driveId: drive.drive.id },
    });
    assert.equal(count, 1, 'Only one application record may exist in DB');
  } finally {
    await prisma.placementPolicy.deleteMany({ where: { id: policy.id } });
    await drive.cleanup();
    await student.cleanup();
  }
});
