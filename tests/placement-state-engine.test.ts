import test from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/lib/prisma';
import {
  resolveCanonicalStatus,
  getMetaStageId,
  DEFAULT_STAGES,
} from '../src/lib/state-engine/stage-resolver';
import {
  validateTransition,
  canTransition,
} from '../src/lib/state-engine/transition-rules';
import {
  transitionApplication,
  bulkTransitionApplications,
  recalculateStudentPlacementStatus,
  safeRemoveDriveStage,
} from '../src/server/services/state-engine/transition-engine';
import { POST as rpcHandler } from '../src/app/api/rpc/route';

test('Stage Resolver: Correctly resolves canonical statuses without naive substring flaws', () => {
  // 1. "upload", "road", "broad" must not map to "interview" via false "oa" match
  assert.equal(getMetaStageId('upload-documents'), 'interview'); // fallback default
  assert.notEqual(getMetaStageId('technical-assessment'), 'applied');

  // 2. Rejection must resolve to rejected, NOT interview
  assert.equal(getMetaStageId('rejected'), 'rejected');
  assert.equal(resolveCanonicalStatus('rejected'), 'Rejected');
  assert.equal(resolveCanonicalStatus('eliminated_round1'), 'Rejected');
  assert.equal(resolveCanonicalStatus('withdrawn'), 'Withdrawn');

  // 3. Custom Drive Stages with metaStage must be honored
  const customDriveStages = [
    { id: 'custom_hackathon', name: 'Hackathon Round', color: 'bg-yellow-500', metaStage: 'screening' },
    { id: 'custom_final', name: 'Director Interaction', color: 'bg-green-500', metaStage: 'offered' },
  ];

  assert.equal(resolveCanonicalStatus('custom_hackathon', customDriveStages), 'Shortlisted');
  assert.equal(resolveCanonicalStatus('custom_final', customDriveStages), 'Offered');
  assert.equal(getMetaStageId('custom_hackathon', customDriveStages), 'screening');
  assert.equal(getMetaStageId('custom_final', customDriveStages), 'offered');
});

test('Transition Rules: Enforces transition graph and permission boundaries', () => {
  // Valid transitions
  assert.equal(canTransition('Applied', 'Shortlisted', 'admin'), true);
  assert.equal(canTransition('Shortlisted', 'In Review', 'admin'), true);
  assert.equal(canTransition('In Review', 'Selected', 'admin'), true);
  assert.equal(canTransition('Selected', 'Offered', 'admin'), true);
  assert.equal(canTransition('Offered', 'Accepted', 'student'), true);
  assert.equal(canTransition('Accepted', 'Joined', 'admin'), true);

  // Invalid / Forbidden transitions
  assert.equal(canTransition('Applied', 'Joined', 'admin'), false);
  assert.equal(canTransition('Applied', 'Accepted', 'student'), false);
  assert.equal(canTransition('Applied', 'Selected', 'student'), false);

  // Rollback detection
  const rollbackCheck = validateTransition('Offered', 'In Review', { actorRole: 'admin' });
  assert.equal(rollbackCheck.allowed, true);
  assert.equal(rollbackCheck.isRollback, true);
  assert.equal(rollbackCheck.requiresOfferRevocation, true);
});

test('State Engine Integration: Full Lifecycle, Timeline Auditing, Offer Creation and Rollback', async () => {
  const studentReg = `STATE-TEST-${Date.now()}`;
  const companyName = `Test Company ${Date.now()}`;

  // 1. Create Test Fixtures in Database
  const company = await prisma.company.create({
    data: {
      name: companyName,
      industry: 'Technology',
    },
  });

  const drive = await prisma.jobDrive.create({
    data: {
      companyId: company.id,
      title: 'State Engine Test Drive',
      roleTitle: 'Software Engineer',
      driveType: 'Full Time',
      packageCtc: '12 LPA',
      eligibilityRules: {
        stages: DEFAULT_STAGES as any,
      },
    },
  });

  const student = await prisma.student.create({
    data: {
      registerNumber: studentReg,
      name: 'State Engine Candidate',
      department: 'CSE',
      year: 2026,
      placementStatus: 'unplaced',
    },
  });

  const app = await prisma.application.create({
    data: {
      studentId: student.id,
      driveId: drive.id,
      currentStage: 'applied',
      status: 'Applied',
    },
  });

  try {
    // 2. Step: Applied -> Shortlisted
    const t1 = await transitionApplication({
      applicationId: app.id,
      targetStageId: 'shortlisted',
      actorId: undefined,
      remarks: 'Cleared initial resume screening',
    });
    assert.equal(t1.toStatus, 'Shortlisted');
    assert.equal(t1.toStage, 'shortlisted');

    // 3. Step: Shortlisted -> Tech Round 1
    const t2 = await transitionApplication({
      applicationId: app.id,
      targetStageId: 'interview1',
      remarks: 'Scheduled for technical round 1',
    });
    assert.equal(t2.toStatus, 'In Review');

    // Check student placement status is NOT placed
    const studentAfterInterview = await prisma.student.findUnique({ where: { id: student.id } });
    assert.equal(studentAfterInterview?.placementStatus, 'applied');

    // 4. Step: Tech Round 1 -> Selection (Offered)
    const t3 = await transitionApplication({
      applicationId: app.id,
      targetStageId: 'selection',
      remarks: 'Candidate selected for final offer',
    });
    assert.equal(t3.toStatus, 'Offered');
    assert.equal(t3.offerCreated, true);

    // CRITICAL INVARIANT: Student MUST NOT be marked placed yet because acceptance is pending!
    const studentAfterOffer = await prisma.student.findUnique({ where: { id: student.id } });
    assert.notEqual(studentAfterOffer?.placementStatus, 'placed', 'Student must not be prematurely marked placed upon stage move');

    // Verify offer created in DB with pending acceptance
    const offer = await prisma.offer.findUnique({
      where: {
        studentId_driveId: {
          studentId: student.id,
          driveId: drive.id,
        },
      },
    });
    assert.ok(offer);
    assert.equal(offer?.acceptanceStatus, 'pending');
    assert.equal(offer?.offerStatus, 'offered');

    // 5. Step: Student Accepts Offer
    const t4 = await transitionApplication({
      applicationId: app.id,
      targetStageId: 'accepted',
      actorRole: 'student',
      remarks: 'Student accepted the job offer',
    });
    assert.equal(t4.toStatus, 'Accepted');

    // NOW student must be placed!
    const studentAfterAccept = await prisma.student.findUnique({ where: { id: student.id } });
    assert.equal(studentAfterAccept?.placementStatus, 'placed');

    // 6. Rollback Test: Admin corrects mistake by moving candidate back to Tech Round 2
    const t5 = await transitionApplication({
      applicationId: app.id,
      targetStageId: 'interview2',
      actorRole: 'admin',
      remarks: 'Dispute review: candidate reassigned to Tech Round 2',
      force: true,
    });
    assert.equal(t5.toStatus, 'In Review');
    assert.equal(t5.offerRevoked, true);

    // Offer must now be revoked
    const offerAfterRollback = await prisma.offer.findUnique({
      where: {
        studentId_driveId: {
          studentId: student.id,
          driveId: drive.id,
        },
      },
    });
    assert.equal(offerAfterRollback?.offerStatus, 'revoked');
    assert.equal(offerAfterRollback?.acceptanceStatus, 'declined');

    // Student placement status must automatically revert to applied (or unplaced)!
    const studentAfterRollback = await prisma.student.findUnique({ where: { id: student.id } });
    assert.equal(studentAfterRollback?.placementStatus, 'applied');

    // 7. Verify Application Timeline Audit Trail
    const timeline = await prisma.applicationTimeline.findMany({
      where: { applicationId: app.id },
      orderBy: { eventAt: 'asc' },
    });
    assert.ok(timeline.length >= 5, 'Every transition must write to application_timeline');
    assert.equal(timeline[0].fromStage, 'applied');
    assert.equal(timeline[0].toStage, 'shortlisted');

    // 8. Test Safe Remove Stage Guard
    await assert.rejects(
      async () => {
        // Should fail because app is currently sitting in 'interview2'
        await safeRemoveDriveStage({
          driveId: drive.id,
          stageIdToRemove: 'interview2',
        });
      },
      /Cannot remove stage 'interview2': 1 candidate\(s\) currently reside in this stage/
    );

    // With explicit migration target, safeRemoveDriveStage must succeed
    const removeRes = await safeRemoveDriveStage({
      driveId: drive.id,
      stageIdToRemove: 'interview2',
      replacementStageId: 'interview1',
    });
    assert.equal(removeRes.success, true);
    assert.equal(removeRes.migratedCount, 1);

    const appAfterMigration = await prisma.application.findUnique({ where: { id: app.id } });
    assert.equal(appAfterMigration?.currentStage, 'interview1');
  } finally {
    // Clean up test records
    await prisma.applicationTimeline.deleteMany({ where: { applicationId: app.id } });
    await prisma.offer.deleteMany({ where: { studentId: student.id } });
    await prisma.application.deleteMany({ where: { id: app.id } });
    await prisma.student.deleteMany({ where: { id: student.id } });
    await prisma.jobDrive.deleteMany({ where: { id: drive.id } });
    await prisma.company.deleteMany({ where: { id: company.id } });
  }
});

test('State Engine: Multi-Offer Management and Recalculation', async () => {
  const studentReg = `MULTI-OFFER-${Date.now()}`;
  const company = await prisma.company.create({
    data: { name: `Multi-Offer Corp ${Date.now()}` },
  });

  const drive1 = await prisma.jobDrive.create({
    data: {
      companyId: company.id,
      title: 'Drive Tier 1',
      roleTitle: 'Developer 1',
      driveType: 'Full Time',
      packageCtc: '6 LPA',
    },
  });

  const drive2 = await prisma.jobDrive.create({
    data: {
      companyId: company.id,
      title: 'Drive Tier 2 (Dream)',
      roleTitle: 'Developer 2',
      driveType: 'Full Time',
      packageCtc: '14 LPA',
    },
  });

  const student = await prisma.student.create({
    data: {
      registerNumber: studentReg,
      name: 'Multi Offer Student',
      department: 'ECE',
      year: 2026,
      placementStatus: 'unplaced',
    },
  });

  try {
    // 1. Student receives Offer 1 (pending)
    await prisma.offer.create({
      data: {
        studentId: student.id,
        driveId: drive1.id,
        companyId: company.id,
        roleTitle: 'Developer 1',
        packageCtc: 6.0,
        offerStatus: 'offered',
        acceptanceStatus: 'pending',
      },
    });

    let status = await recalculateStudentPlacementStatus(student.id);
    assert.equal(status, 'unplaced', 'Pending offer must not mark student as placed');

    // 2. Student accepts Offer 1
    await prisma.offer.update({
      where: {
        studentId_driveId: {
          studentId: student.id,
          driveId: drive1.id,
        },
      },
      data: {
        acceptanceStatus: 'accepted',
        offerStatus: 'accepted',
      },
    });

    status = await recalculateStudentPlacementStatus(student.id);
    assert.equal(status, 'placed', 'Accepted offer must mark student as placed');

    // 3. Student receives higher tier Offer 2 (pending)
    await prisma.offer.create({
      data: {
        studentId: student.id,
        driveId: drive2.id,
        companyId: company.id,
        roleTitle: 'Developer 2',
        packageCtc: 14.0,
        offerStatus: 'offered',
        acceptanceStatus: 'pending',
      },
    });

    status = await recalculateStudentPlacementStatus(student.id);
    assert.equal(status, 'placed', 'Student remains placed with existing accepted offer');

    // 4. Student accepts Offer 2 and revokes Offer 1
    await prisma.offer.update({
      where: {
        studentId_driveId: {
          studentId: student.id,
          driveId: drive1.id,
        },
      },
      data: {
        offerStatus: 'revoked',
        acceptanceStatus: 'declined',
      },
    });

    await prisma.offer.update({
      where: {
        studentId_driveId: {
          studentId: student.id,
          driveId: drive2.id,
        },
      },
      data: {
        offerStatus: 'accepted',
        acceptanceStatus: 'accepted',
      },
    });

    status = await recalculateStudentPlacementStatus(student.id);
    assert.equal(status, 'placed', 'Student remains placed under new accepted offer');

    // 5. Both offers revoked -> student placement status must revert to unplaced
    await prisma.offer.update({
      where: {
        studentId_driveId: {
          studentId: student.id,
          driveId: drive2.id,
        },
      },
      data: {
        offerStatus: 'revoked',
        acceptanceStatus: 'declined',
      },
    });

    status = await recalculateStudentPlacementStatus(student.id);
    assert.equal(status, 'unplaced', 'When all offers are revoked, student reverts to unplaced');
  } finally {
    await prisma.offer.deleteMany({ where: { studentId: student.id } });
    await prisma.student.deleteMany({ where: { id: student.id } });
    await prisma.jobDrive.deleteMany({ where: { id: { in: [drive1.id, drive2.id] } } });
    await prisma.company.deleteMany({ where: { id: company.id } });
  }
});

test('RPC Security: transitionApplication requires admin authorization', async () => {
  // 1. Unauthenticated request must return 401
  const reqUnauth = new Request('http://localhost:3000/api/rpc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'transitionApplication',
      args: [{ applicationId: '00000000-0000-0000-0000-000000000001', targetStageId: 'shortlisted' }],
    }),
  });
  const resUnauth = await rpcHandler(reqUnauth);
  assert.equal(resUnauth.status, 401);

  // 2. Student caller must return 403 Forbidden
  const reqStudent = new Request('http://localhost:3000/api/rpc', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-placely-student-id': '00000000-0000-0000-0000-000000000001',
    },
    body: JSON.stringify({
      action: 'transitionApplication',
      args: [{ applicationId: '00000000-0000-0000-0000-000000000001', targetStageId: 'selection' }],
    }),
  });
  const resStudent = await rpcHandler(reqStudent);
  assert.equal(resStudent.status, 403);
});
