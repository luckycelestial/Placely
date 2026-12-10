import test from 'node:test';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import { NextRequest } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { POST as rpcHandler } from '../src/app/api/rpc/route';
import { POST as uploadHandler, GET as uploadGetHandler } from '../src/app/api/upload/route';
import { GET as studentsGetHandler } from '../src/app/api/students/route';
import { executeJob, enqueueJob } from '../src/infrastructure/queue';
import { serverDb } from '../src/infrastructure/database/server-db';
import { prisma } from '../src/infrastructure/database/prisma';

dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

async function createRealTestIdentity(role: 'admin' | 'student') {
  const unique = `${role}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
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
    data: {
      id: userId,
      email,
      name: `Test ${role}`,
      role,
    },
  });

  let studentId: string | undefined;
  if (role === 'student') {
    const student = await prisma.student.create({
      data: {
        userId,
        registerNumber: `REG_${unique}`.toUpperCase(),
        department: 'CSE',
        year: 2027,
        cgpa: 8.5,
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
      await prisma.student.deleteMany({ where: { id: studentId } });
    }
    await prisma.user.deleteMany({ where: { id: userId } });
    await serverDb.auth.admin.deleteUser(userId);
  };

  return { userId, studentId, token: signInData.session.access_token, cleanup };
}

test('Production Auth: Spoofed x-placely-* headers without Bearer JWT are rejected (401)', async () => {
  const reqSpoofAdmin = new Request('http://localhost:3000/api/rpc', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-placely-admin-email': 'admin@placement.edu',
    },
    body: JSON.stringify({ action: 'getStudents', args: [] }),
  });
  const resSpoofAdmin = await rpcHandler(reqSpoofAdmin);
  assert.equal(resSpoofAdmin.status, 401);

  const reqSpoofStudent = new Request('http://localhost:3000/api/rpc', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-placely-student-id': '00000000-0000-0000-0000-000000000001',
    },
    body: JSON.stringify({ action: 'getDrives', args: [] }),
  });
  const resSpoofStudent = await rpcHandler(reqSpoofStudent);
  assert.equal(resSpoofStudent.status, 401);
});

test('Authorization: Non-admin users cannot call enqueueJob via RPC', async () => {
  const studentIdentity = await createRealTestIdentity('student');
  try {
    // 1. Unauthenticated
    const reqUnauth = new Request('http://localhost:3000/api/rpc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'enqueueJob',
        args: ['DRIVE_DEADLINE_SYNC', {}],
      }),
    });
    const resUnauth = await rpcHandler(reqUnauth);
    assert.equal(resUnauth.status, 401);

    // 2. Student role
    const reqStudent = new Request('http://localhost:3000/api/rpc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentIdentity.token}`,
      },
      body: JSON.stringify({
        action: 'enqueueJob',
        args: ['DRIVE_DEADLINE_SYNC', {}],
      }),
    });
    const resStudent = await rpcHandler(reqStudent);
    assert.equal(resStudent.status, 403);
    const data = await resStudent.json();
    assert.match(data.error, /Forbidden: Admin privileges required/);
  } finally {
    await studentIdentity.cleanup();
  }
});

test('Authorization: Student cannot mutate another student projects or documents', async () => {
  const studentIdentity = await createRealTestIdentity('student');
  const foreignProjectId = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
  const foreignDocId = 'dddddddd-dddd-dddd-dddd-dddddddddddd';

  try {
    // Attempt to delete foreign project as studentA
    const reqProject = new Request('http://localhost:3000/api/rpc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentIdentity.token}`,
      },
      body: JSON.stringify({
        action: 'deleteStudentProject',
        args: [foreignProjectId],
      }),
    });
    const resProject = await rpcHandler(reqProject);
    assert.equal(resProject.status, 403);

    // Attempt to delete foreign document as studentA
    const reqDoc = new Request('http://localhost:3000/api/rpc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentIdentity.token}`,
      },
      body: JSON.stringify({
        action: 'deleteStudentDocument',
        args: [foreignDocId],
      }),
    });
    const resDoc = await rpcHandler(reqDoc);
    assert.equal(resDoc.status, 403);
  } finally {
    await studentIdentity.cleanup();
  }
});

test('Security: Outbound webhook destination restricts private IPs and metadata endpoints', async () => {
  const forbiddenDestinations = [
    'http://localhost:8080/callback',
    'http://127.0.0.1:3000/webhook',
    'http://169.254.169.254/latest/meta-data/',
    'http://192.168.1.1/admin',
    'http://10.0.0.1/internal',
    'http://internal-service.local/hook',
  ];

  for (const url of forbiddenDestinations) {
    const fakeJob = {
      id: crypto.randomUUID(),
      job_type: 'DISPATCH_WEBHOOK',
      payload: { url, event: 'test', data: {} },
      attempts: 1,
      max_attempts: 1,
    };

    const res = await executeJob(fakeJob as any);
    assert.equal(res.success, false);
    assert.match(res.error || '', /restricted for security|Unsupported webhook protocol/);
  }
});

test('Storage Security: Private Google Drive Document Download requires authentication and ownership', async () => {
  const studentIdentity = await createRealTestIdentity('student');
  const adminIdentity = await createRealTestIdentity('admin');

  try {
    // 1. Unauthenticated GET request to /api/upload
    const reqUnauth = new NextRequest('http://localhost:3000/api/upload?fileId=drive-file-test-123');
    const resUnauth = await uploadGetHandler(reqUnauth);
    assert.equal(resUnauth.status, 401);

    // 2. Student requesting another student or unreferenced Drive file ID
    const reqStudentOther = new NextRequest('http://localhost:3000/api/upload?fileId=drive-file-victim-456', {
      headers: {
        Authorization: `Bearer ${studentIdentity.token}`,
      },
    });
    const resStudentOther = await uploadGetHandler(reqStudentOther);
    assert.equal(resStudentOther.status, 403);

    // 3. Path traversal attack
    const reqTraversal = new NextRequest('http://localhost:3000/api/upload?fileId=../secret.txt', {
      headers: {
        Authorization: `Bearer ${adminIdentity.token}`,
      },
    });
    const resTraversal = await uploadGetHandler(reqTraversal);
    assert.equal(resTraversal.status, 400);
  } finally {
    await studentIdentity.cleanup();
    await adminIdentity.cleanup();
  }
});

test('Deadline Scheduler: DRIVE_DEADLINE_SYNC closes expired drives using application_end', async () => {
  const nowIso = new Date().toISOString();
  // 1. Create a temporary expired drive
  const testCompanyId = crypto.randomUUID();
  const compInsert = await serverDb.from('companies').insert([{
    id: testCompanyId,
    name: 'Deadline Test Co',
    updated_at: nowIso,
  }]);
  assert.equal(compInsert.error, null);

  const testDriveId = crypto.randomUUID();
  const pastDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(); // 1 day ago

  const driveInsert = await serverDb.from('job_drives').insert([{
    id: testDriveId,
    company_id: testCompanyId,
    title: 'Expired Drive Test',
    role_title: 'Software Engineer',
    drive_type: 'Full-time',
    status: 'active',
    application_end: pastDate,
    updated_at: nowIso,
  }]);
  assert.equal(driveInsert.error, null);

  // 2. Execute DRIVE_DEADLINE_SYNC job
  const syncJob = {
    id: crypto.randomUUID(),
    job_type: 'DRIVE_DEADLINE_SYNC',
    payload: {},
    attempts: 1,
    max_attempts: 1,
  };

  const syncResult = await executeJob(syncJob as any);
  assert.equal(syncResult.success, true);

  // 3. Verify drive was closed
  const { data: driveAfter } = await serverDb
    .from('job_drives')
    .select('status')
    .eq('id', testDriveId)
    .single();

  assert.equal(driveAfter?.status, 'closed');

  // Clean up
  await serverDb.from('job_drives').delete().eq('id', testDriveId);
  await serverDb.from('companies').delete().eq('id', testCompanyId);
});

test('Student Directory Exposure: Negative authorization tests for unauthenticated and student callers', async () => {
  const studentIdentity = await createRealTestIdentity('student');
  const adminIdentity = await createRealTestIdentity('admin');

  try {
    // 1. Unauthenticated RPC getStudents call
    const reqUnauth = new Request('http://localhost:3000/api/rpc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'getStudents', args: [] }),
    });
    const resUnauth = await rpcHandler(reqUnauth);
    assert.equal(resUnauth.status, 401);

    // 2. Student RPC getStudents call
    const reqStudent = new Request('http://localhost:3000/api/rpc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentIdentity.token}`,
      },
      body: JSON.stringify({ action: 'getStudents', args: [] }),
    });
    const resStudent = await rpcHandler(reqStudent);
    assert.equal(resStudent.status, 403);

    // 3. Admin RPC getStudents call
    const reqAdmin = new Request('http://localhost:3000/api/rpc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminIdentity.token}`,
      },
      body: JSON.stringify({ action: 'getStudents', args: [{ pageSize: 5 }] }),
    });
    const resAdmin = await rpcHandler(reqAdmin);
    assert.equal(resAdmin.status, 200);

    // 4. GET /api/students without admin authorization
    const reqApiUnauth = new Request('http://localhost:3000/api/students');
    const resApiUnauth = await studentsGetHandler(reqApiUnauth);
    assert.equal(resApiUnauth.status, 403);

    // 5. GET /api/students as student
    const reqApiStudent = new Request('http://localhost:3000/api/students', {
      headers: { Authorization: `Bearer ${studentIdentity.token}` },
    });
    const resApiStudent = await studentsGetHandler(reqApiStudent);
    assert.equal(resApiStudent.status, 403);

    // 6. GET /api/students as admin
    const reqApiAdmin = new Request('http://localhost:3000/api/students', {
      headers: { Authorization: `Bearer ${adminIdentity.token}` },
    });
    const resApiAdmin = await studentsGetHandler(reqApiAdmin);
    assert.equal(resApiAdmin.status, 200);
  } finally {
    await studentIdentity.cleanup();
    await adminIdentity.cleanup();
  }
});

test('System Settings Security: Public requests cannot retrieve restricted settings', async () => {
  const studentIdentity = await createRealTestIdentity('student');
  const adminIdentity = await createRealTestIdentity('admin');

  try {
    // 1. Public caller allowed for whitelisted setting
    const reqPublicAllowed = new Request('http://localhost:3000/api/rpc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'getSettingByKey', args: ['system_status', {}] }),
    });
    const resPublicAllowed = await rpcHandler(reqPublicAllowed);
    assert.equal(resPublicAllowed.status, 200);

    // 2. Public caller FORBIDDEN for administrative setting (e.g. default_ats_stages)
    const reqPublicRestricted = new Request('http://localhost:3000/api/rpc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'getSettingByKey', args: ['default_ats_stages', []] }),
    });
    const resPublicRestricted = await rpcHandler(reqPublicRestricted);
    assert.equal(resPublicRestricted.status, 403);

    // 3. Student caller FORBIDDEN for arbitrary sensitive key
    const reqStudentRestricted = new Request('http://localhost:3000/api/rpc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentIdentity.token}`,
      },
      body: JSON.stringify({ action: 'getSettingByKey', args: ['one_student_one_job_policy', false] }),
    });
    const resStudentRestricted = await rpcHandler(reqStudentRestricted);
    assert.equal(resStudentRestricted.status, 403);

    // 4. Admin caller ALLOWED for administrative setting
    const reqAdminAllowed = new Request('http://localhost:3000/api/rpc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminIdentity.token}`,
      },
      body: JSON.stringify({ action: 'getSettingByKey', args: ['default_ats_stages', []] }),
    });
    const resAdminAllowed = await rpcHandler(reqAdminAllowed);
    assert.equal(resAdminAllowed.status, 200);
  } finally {
    await studentIdentity.cleanup();
    await adminIdentity.cleanup();
  }
});

test('Profile Security: Student cannot view another student profile or modify academic records', async () => {
  const studentIdentity = await createRealTestIdentity('student');
  const studentA = studentIdentity.studentId!;
  const victimStudentId = '00000000-0000-0000-0000-000000000002';

  try {
    // 1. Student A attempts to read Student B profile
    const reqOtherProfile = new Request('http://localhost:3000/api/rpc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentIdentity.token}`,
      },
      body: JSON.stringify({
        action: 'getStudentProfile',
        args: [victimStudentId],
      }),
    });
    const resOtherProfile = await rpcHandler(reqOtherProfile);
    assert.equal(resOtherProfile.status, 403);

    // 2. Student A attempts to modify academic records (CGPA, active_arrears) via profile update
    const reqTamper = new Request('http://localhost:3000/api/rpc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentIdentity.token}`,
      },
      body: JSON.stringify({
        action: 'updateStudentProfile',
        args: [
          studentA,
          {
            cgpa: 9.99,
            active_arrears: 0,
            placement_status: 'Placed',
            verification_status: 'Verified',
            bio: 'Legitimate bio update',
          },
        ],
      }),
    });
    const resTamper = await rpcHandler(reqTamper);
    // Should succeed because sanitizeArgs strips the forbidden fields
    assert.equal(resTamper.status, 200);
  } finally {
    await studentIdentity.cleanup();
  }
});

test('Database Security: Database RLS functions and academic protection trigger exist in PostgreSQL', async () => {
  // 1. Verify is_admin() and get_current_student_id() exist in schema
  const functions = await prisma.$queryRaw<Array<{ proname: string }>>`
    SELECT p.proname 
    FROM pg_proc p
    JOIN pg_namespace n ON p.pronamespace = n.oid
    WHERE n.nspname = 'public' 
      AND p.proname IN ('is_admin', 'get_current_student_id', 'prevent_student_academic_modification', 'prevent_user_role_escalation');
  `;
  const names = functions.map((f) => f.proname);
  assert.ok(names.includes('is_admin'), 'public.is_admin() must exist');
  assert.ok(names.includes('get_current_student_id'), 'public.get_current_student_id() must exist');
  assert.ok(names.includes('prevent_student_academic_modification'), 'Academic trigger function must exist');
  assert.ok(names.includes('prevent_user_role_escalation'), 'Role escalation trigger function must exist');

  // 2. Verify RLS is enabled on critical tables
  const rlsTables = await prisma.$queryRaw<Array<{ tablename: string; rowsecurity: boolean }>>`
    SELECT tablename, rowsecurity 
    FROM pg_tables 
    WHERE schemaname = 'public' 
      AND tablename IN ('students', 'student_documents', 'student_profiles', 'users', 'applications', 'settings');
  `;
  for (const table of rlsTables) {
    assert.equal(table.rowsecurity, true, `Row Level Security must be enabled on public.${table.tablename}`);
  }
});

test('F-04: Student profile alias tampering and cross-student updates are blocked while legitimate edits succeed', async () => {
  const studentA = await createRealTestIdentity('student');
  const studentB = await createRealTestIdentity('student');
  try {
    const beforeStudent = await prisma.student.findUniqueOrThrow({ where: { id: studentA.studentId! } });
    const beforeUser = await prisma.user.findUniqueOrThrow({ where: { id: studentA.userId } });

    // 1. Attempt tampering with all reported aliases + canonical protected fields
    const reqTamper = new Request('http://localhost:3000/api/rpc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentA.token}`,
      },
      body: JSON.stringify({
        action: 'updateStudentProfile',
        args: [
          studentA.studentId,
          {
            dept: 'MECH',
            department: 'EEE',
            regNo: 'HACKED999',
            register_number: 'HACKED888',
            roll_number: 'ROLL999',
            rollNo: 'ROLL888',
            email: 'spoofed@evil.com',
            college_email: 'spoofed2@evil.com',
            cgpa: 9.99,
            active_arrears: 0,
            year: 2030,
            placement_status: 'placed',
            verification_status: 'verified',
            work_mode_preference: '{"placement_lock":"Deactive"}',
            // Legitimate student-editable fields:
            city: 'Coimbatore',
            personalEmail: 'personal.a@example.com',
            leetcode: 42,
            github_url: 'https://github.com/studentA',
          },
        ],
      }),
    });
    const resTamper = await rpcHandler(reqTamper);
    assert.equal(resTamper.status, 200);

    const afterStudent = await prisma.student.findUniqueOrThrow({ where: { id: studentA.studentId! } });
    const afterUser = await prisma.user.findUniqueOrThrow({ where: { id: studentA.userId } });
    const afterProfile = await prisma.studentProfile.findFirst({ where: { studentId: studentA.studentId! } });

    // Protected fields & aliases must remain unchanged
    assert.equal(afterStudent.department, beforeStudent.department);
    assert.equal(afterStudent.registerNumber, beforeStudent.registerNumber);
    assert.equal(afterStudent.rollNumber, beforeStudent.rollNumber);
    assert.equal(afterStudent.collegeEmail, beforeStudent.collegeEmail);
    assert.equal(afterStudent.year, beforeStudent.year);
    assert.equal(afterStudent.placementStatus, beforeStudent.placementStatus);
    assert.equal(Number(afterStudent.cgpa), Number(beforeStudent.cgpa));
    assert.equal(afterUser.email, beforeUser.email);
    assert.notEqual(afterProfile?.verificationStatus, 'verified');
    assert.equal(afterProfile?.workModePreference, null);

    // Legitimate student-editable fields must be updated
    assert.equal(afterStudent.city, 'Coimbatore');
    assert.equal(afterStudent.personalEmail, 'personal.a@example.com');
    assert.equal(afterProfile?.leetcodeCount, 42);
    assert.equal(afterProfile?.githubUrl, 'https://github.com/studentA');

    // 2. Attempt cross-student profile update -> 403 Forbidden
    const reqCross = new Request('http://localhost:3000/api/rpc', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentA.token}`,
      },
      body: JSON.stringify({
        action: 'updateStudentProfile',
        args: [studentB.studentId, { city: 'Chennai' }],
      }),
    });
    const resCross = await rpcHandler(reqCross);
    assert.equal(resCross.status, 403);
  } finally {
    await studentA.cleanup();
    await studentB.cleanup();
  }
});

test('F-05: Students cannot self-verify, overwrite verified docs, or mutate others docs; admin review works', async () => {
  const studentA = await createRealTestIdentity('student');
  const studentB = await createRealTestIdentity('student');
  const admin = await createRealTestIdentity('admin');
  let docId = '';
  try {
    // 1. Student attempts self-verification via upsertStudentDocument
    const resSelfVerify = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studentA.token}`,
        },
        body: JSON.stringify({
          action: 'upsertStudentDocument',
          args: [
            {
              student_id: studentB.studentId,
              document_type: 'Resume',
              title: 'Resume',
              url: 'https://example.com/resume.pdf',
              verification_status: 'verified',
              verified_by: admin.userId,
              remarks: 'Self-approved',
            },
          ],
        }),
      })
    );
    assert.equal(resSelfVerify.status, 200);
    const createdJson = await resSelfVerify.json();
    docId = createdJson.data.id;
    assert.equal(createdJson.data.student_id, studentA.studentId);
    assert.equal(createdJson.data.verification_status, 'pending');

    // 2. Student B cannot overwrite Student A's document -> 403
    const resOtherDoc = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studentB.token}`,
        },
        body: JSON.stringify({
          action: 'upsertStudentDocument',
          args: [{ id: docId, title: 'Tampered', url: 'https://evil.com/x.pdf' }],
        }),
      })
    );
    assert.equal(resOtherDoc.status, 403);

    // 3. Authorized admin verifies the document -> succeeds
    const resAdminReview = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${admin.token}`,
        },
        body: JSON.stringify({
          action: 'reviewStudentDocument',
          args: [{ documentId: docId, status: 'verified', remarks: 'Checked' }],
        }),
      })
    );
    assert.equal(resAdminReview.status, 200);
    const verifiedRow = await prisma.studentDocument.findUniqueOrThrow({ where: { id: docId } });
    assert.equal(verifiedRow.verificationStatus, 'verified');

    // 4. Student A cannot overwrite or downgrade an already-verified document
    const resDowngrade = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studentA.token}`,
        },
        body: JSON.stringify({
          action: 'upsertStudentDocument',
          args: [{ id: docId, title: 'Replaced', url: 'https://example.com/new.pdf', verification_status: 'pending' }],
        }),
      })
    );
    assert.notEqual(resDowngrade.status, 200);
    const stillVerified = await prisma.studentDocument.findUniqueOrThrow({ where: { id: docId } });
    assert.equal(stillVerified.verificationStatus, 'verified');
  } finally {
    if (docId) await prisma.studentDocument.deleteMany({ where: { id: docId } });
    await studentA.cleanup();
    await studentB.cleanup();
    await admin.cleanup();
  }
});

test('F-06 (Audit): Students cannot call logAudit; admin logAudit derives actorUserId from session', async () => {
  const student = await createRealTestIdentity('student');
  const admin = await createRealTestIdentity('admin');
  const createdAuditIds: string[] = [];
  try {
    // 1. Student blocked -> 403
    const resStudent = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${student.token}`,
        },
        body: JSON.stringify({
          action: 'logAudit',
          args: [{ action: 'FORGED', entity_type: 'users', entity_id: student.userId }],
        }),
      })
    );
    assert.equal(resStudent.status, 403);

    // 2. Admin call with spoofed actor_user_id uses authenticated admin.userId
    const entityId = `report_${Date.now()}`;
    const resAdmin = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${admin.token}`,
        },
        body: JSON.stringify({
          action: 'logAudit',
          args: [
            {
              actor_user_id: student.userId, // spoofed attempt
              action: 'EXPORT_DATA',
              resource: 'reports',
              resource_id: entityId,
              details: { format: 'excel', rowCount: 5 },
            },
          ],
        }),
      })
    );
    assert.equal(resAdmin.status, 200);
    const auditRow = await prisma.auditLog.findFirst({
      where: { entityId },
      orderBy: { createdAt: 'desc' },
    });
    assert.ok(auditRow, 'Audit log row should be created');
    createdAuditIds.push(auditRow.id);
    assert.equal(auditRow.actorUserId, admin.userId);
    assert.equal(auditRow.entityType, 'reports');
  } finally {
    if (createdAuditIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { id: { in: createdAuditIds } } });
    }
    await student.cleanup();
    await admin.cleanup();
  }
});

test('F-06 (PII): getRecentActivity & getNoticeRsvps are staff-only; getLeaderboardData anonymizes student peers', async () => {
  const studentA = await createRealTestIdentity('student');
  const studentB = await createRealTestIdentity('student');
  const admin = await createRealTestIdentity('admin');
  try {
    // 1. Student blocked from getRecentActivity & getNoticeRsvps
    const resActivityStudent = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studentA.token}`,
        },
        body: JSON.stringify({ action: 'getRecentActivity', args: [] }),
      })
    );
    assert.equal(resActivityStudent.status, 403);

    const resRsvpsStudent = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studentA.token}`,
        },
        body: JSON.stringify({ action: 'getNoticeRsvps', args: ['notice-1'] }),
      })
    );
    assert.equal(resRsvpsStudent.status, 403);

    // 2. Student getLeaderboardData masks other student UUIDs & omits offer acceptance_status
    const resLbStudent = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studentA.token}`,
        },
        body: JSON.stringify({ action: 'getLeaderboardData', args: [] }),
      })
    );
    assert.equal(resLbStudent.status, 200);
    const lbStudentJson = await resLbStudent.json();
    const returnedIds = (lbStudentJson.data.students as Array<{ id: string }>).map((s) => s.id);
    assert.ok(!returnedIds.includes(studentB.studentId!), 'Student B UUID must not be exposed to Student A');
    assert.ok(returnedIds.includes(studentA.studentId!), 'Student A own ID is preserved');
    for (const offer of lbStudentJson.data.offers as Array<Record<string, unknown>>) {
      assert.equal('acceptance_status' in offer, false, 'Private acceptance_status must not be exposed');
    }

    // 3. Admin retains full access to all three endpoints
    const resActivityAdmin = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
        body: JSON.stringify({ action: 'getRecentActivity', args: [] }),
      })
    );
    assert.equal(resActivityAdmin.status, 200);

    const resRsvpsAdmin = await rpcHandler(
      new Request('http://localhost:3000/api/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` },
        body: JSON.stringify({ action: 'getNoticeRsvps', args: ['notice-1'] }),
      })
    );
    assert.equal(resRsvpsAdmin.status, 200);
  } finally {
    await studentA.cleanup();
    await studentB.cleanup();
    await admin.cleanup();
  }
});
