import 'server-only';
import { prisma } from '@/infrastructure/database/prisma';
import { bulkTransitionApplications } from '@/modules/state-engine/server';
import { evaluateStudentEligibility } from './evaluator';
import type { DriveEligibilityRules } from '../types';

/**
 * Evaluates all students against a drive's eligibility rules to produce a shortlist.
 */
export async function generateDriveEligibilityShortlist(driveId: string) {
  const drive = await prisma.jobDrive.findUnique({
    where: { id: driveId },
    select: { id: true, roleTitle: true, eligibilityRules: true },
  });

  if (!drive) {
    throw new Error('Drive not found.');
  }

  const criteria: DriveEligibilityRules = (drive.eligibilityRules as DriveEligibilityRules) || {};

  const studentRows = await prisma.student.findMany({
    select: {
      id: true,
      name: true,
      registerNumber: true,
      department: true,
      year: true,
      cgpa: true,
      activeArrears: true,
      historyOfBacklogs: true,
      collegeEmail: true,
    },
    orderBy: { registerNumber: 'asc' },
  });

  const students = studentRows.map((s) => ({
    id: s.id,
    name: s.name,
    register_number: s.registerNumber,
    department: s.department,
    year: s.year,
    cgpa: Number(s.cgpa),
    active_arrears: s.activeArrears ?? 0,
    history_of_backlogs: Boolean(s.historyOfBacklogs),
    college_email: s.collegeEmail,
  }));

  const eligible: typeof students = [];
  const ineligible: Array<(typeof students)[number] & { ineligibleReasons: string[] }> = [];

  for (const s of students) {
    const evalResult = evaluateStudentEligibility(s, criteria);
    if (evalResult.isEligible) {
      eligible.push(s);
    } else {
      ineligible.push({ ...s, ineligibleReasons: evalResult.reasons });
    }
  }

  return {
    driveId,
    roleTitle: drive.roleTitle,
    criteria,
    totalEvaluated: students.length,
    eligibleCount: eligible.length,
    ineligibleCount: ineligible.length,
    eligible,
    ineligible,
  };
}

/**
 * Automatically shortlists eligible applicants for a drive and updates their stage.
 */
export async function autoShortlistDriveApplicants(driveId: string) {
  const drive = await prisma.jobDrive.findUnique({
    where: { id: driveId },
    select: { id: true, eligibilityRules: true },
  });

  if (!drive) {
    throw new Error('Drive not found.');
  }

  const criteria: DriveEligibilityRules = (drive.eligibilityRules as DriveEligibilityRules) || {};

  const applications = await prisma.application.findMany({
    where: { driveId },
    select: {
      id: true,
      studentId: true,
      status: true,
      currentStage: true,
      student: {
        select: {
          id: true,
          cgpa: true,
          department: true,
          activeArrears: true,
          historyOfBacklogs: true,
          year: true,
        },
      },
    },
  });

  const eligibleIds: string[] = [];
  const rejectedIds: string[] = [];

  for (const app of applications) {
    if (!app.student) continue;

    const { isEligible } = evaluateStudentEligibility(
      {
        cgpa: Number(app.student.cgpa),
        department: app.student.department,
        active_arrears: app.student.activeArrears ?? 0,
        history_of_backlogs: Boolean(app.student.historyOfBacklogs),
        year: app.student.year,
      },
      criteria
    );

    if (isEligible) {
      eligibleIds.push(app.id);
    } else {
      rejectedIds.push(app.id);
    }
  }

  let shortlistedCount = 0;
  let rejectedCount = 0;

  if (eligibleIds.length > 0) {
    const res = await bulkTransitionApplications({
      applicationIds: eligibleIds,
      targetStageId: 'shortlisted',
      actorRole: 'system',
      source: 'automation',
      remarks: 'Auto-shortlisted by drive eligibility criteria',
    });
    shortlistedCount = res.successCount;
  }

  if (rejectedIds.length > 0) {
    const res = await bulkTransitionApplications({
      applicationIds: rejectedIds,
      targetStageId: 'rejected_eligibility',
      actorRole: 'system',
      source: 'automation',
      remarks: 'Auto-rejected by drive eligibility criteria',
    });
    rejectedCount = res.successCount;
  }

  return { driveId, shortlistedCount, rejectedCount };
}
