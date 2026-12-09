import 'server-only';
import { AppError } from '@/shared/errors/api-error';
import {
  transitionApplication,
  bulkTransitionApplications,
  safeRemoveDriveStage,
} from '@/modules/state-engine/server';
import { validatePlacementFormResponses, type FormQuestion } from '@/modules/placements/server';
import { evaluateStudentEligibility, type DriveEligibilityRules } from '@/modules/eligibility/server';
import {
  createApplicationAtomic,
  findApplicationsFiltered,
  findStudentApplications,
  findStudentApplicationAndOfferStats,
  findStudentAppliedDriveIds,
  updateApplicationOutcome,
  type ApplicationCreationContext,
} from '../repositories/application-repo';
import type { ApplicationFilterOptions } from '../types';

const OPEN_DRIVE_STATUSES = new Set(['published', 'active', 'open']);

function parsePlacementLock(workModePreference: string | null): boolean {
  if (!workModePreference) return false;
  const trimmed = workModePreference.trim();
  if (!trimmed.startsWith('{')) return false;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    return parsed.placement_lock === 'Active';
  } catch {
    return false;
  }
}

function parseBatchGraduationYear(batch: string | null | undefined): number | undefined {
  if (!batch) return undefined;
  const normalized = batch.trim().toLowerCase();
  if (!normalized || normalized.startsWith('all')) return undefined;
  const match = batch.match(/(\d{4})\s*$/);
  if (!match) return undefined;
  const yr = Number(match[1]);
  return Number.isInteger(yr) && yr >= 2000 ? yr : undefined;
}

function parseNumericCtc(ctc: unknown): number {
  if (typeof ctc === 'number') return Number.isFinite(ctc) ? ctc : 0;
  if (typeof ctc !== 'string') return 0;
  const match = ctc.match(/\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : 0;
}

function assertApplicationEligible(
  ctx: ApplicationCreationContext,
  responses: Record<string, unknown>
) {
  const { drive, student, activePolicy } = ctx;
  const now = Date.now();

  // 1. Drive status must be open/published
  const normalizedStatus = (drive.status || '').trim().toLowerCase();
  if (!OPEN_DRIVE_STATUSES.has(normalizedStatus)) {
    throw new AppError(
      'This placement drive is not currently open for applications.',
      400,
      'DRIVE_NOT_OPEN'
    );
  }

  // 2. Application start & deadline checks
  if (drive.applicationStart && now < drive.applicationStart.getTime()) {
    throw new AppError(
      'Applications for this placement drive have not opened yet.',
      400,
      'DRIVE_NOT_OPEN'
    );
  }
  if (drive.applicationEnd && now > drive.applicationEnd.getTime()) {
    throw new AppError(
      'The application deadline for this placement drive has passed.',
      400,
      'APPLICATION_DEADLINE_PASSED'
    );
  }
  if (drive.driveEnd && now > drive.driveEnd.getTime()) {
    throw new AppError(
      'This placement drive has already ended.',
      400,
      'DRIVE_NOT_OPEN'
    );
  }

  // 3. Authoritative academic & drive eligibility evaluation
  const rulesObj =
    drive.eligibilityRules && typeof drive.eligibilityRules === 'object'
      ? (drive.eligibilityRules as Record<string, unknown>)
      : {};
  const criteria: DriveEligibilityRules = {
    ...(rulesObj as DriveEligibilityRules),
    targetGraduationYear:
      (rulesObj.targetGraduationYear as number | undefined) ??
      parseBatchGraduationYear(drive.batch),
  };

  const isPlacementLocked = parsePlacementLock(student.workModePreference);
  const studentCgpa =
    student.cgpa !== null && student.cgpa !== undefined ? Number(student.cgpa) : 0;

  const evalResult = evaluateStudentEligibility(
    {
      id: student.id,
      register_number: student.registerNumber,
      department: student.department,
      branch: student.department,
      year: student.year,
      cgpa: studentCgpa,
      active_arrears: student.activeArrears,
      backlogs: student.activeArrears,
      history_of_backlogs: student.historyOfBacklogs,
      history_of_arrears: student.historyOfBacklogs,
      isPlacementLocked,
    },
    criteria
  );

  const reasons = [...evalResult.reasons];

  // 4. Active PlacementPolicy enforcement
  if (activePolicy) {
    const policyMinCgpa = activePolicy.minCgpa !== null && activePolicy.minCgpa !== undefined
      ? Number(activePolicy.minCgpa)
      : 0;
    if (policyMinCgpa > 0 && (Number.isNaN(studentCgpa) || studentCgpa < policyMinCgpa)) {
      reasons.push(`CGPA ${Number.isNaN(studentCgpa) ? 'N/A' : studentCgpa} is below institutional policy minimum (${policyMinCgpa})`);
    }
    if (
      activePolicy.maxActiveArrears !== null &&
      activePolicy.maxActiveArrears !== undefined &&
      student.activeArrears > activePolicy.maxActiveArrears
    ) {
      reasons.push(`Active arrears (${student.activeArrears}) exceeds institutional policy limit (${activePolicy.maxActiveArrears})`);
    }
    if (activePolicy.allowHistoryOfBacklogs === false && student.historyOfBacklogs) {
      reasons.push('History of backlogs is not permitted under active placement policy');
    }
    if (
      activePolicy.maxOffersAllowed !== null &&
      activePolicy.maxOffersAllowed !== undefined &&
      activePolicy.maxOffersAllowed > 0 &&
      student.acceptedOffers.length >= activePolicy.maxOffersAllowed
    ) {
      const multiplier =
        activePolicy.upgradePolicyCtcMultiplier !== null &&
        activePolicy.upgradePolicyCtcMultiplier !== undefined
          ? Number(activePolicy.upgradePolicyCtcMultiplier)
          : 0;
      const highestAccepted = Math.max(
        0,
        ...student.acceptedOffers.map((o) => parseNumericCtc(o.packageCtc))
      );
      const driveCtc = parseNumericCtc(drive.packageCtc);
      const requiredUpgradeCtc = multiplier > 0 && highestAccepted > 0 ? highestAccepted * multiplier : Infinity;

      if (!(driveCtc >= requiredUpgradeCtc)) {
        reasons.push(
          `Maximum accepted offers (${activePolicy.maxOffersAllowed}) reached under active placement policy`
        );
      }
    }
  }

  if (reasons.length > 0) {
    throw new AppError(reasons.join('; '), 403, 'NOT_ELIGIBLE');
  }

  // 5. Drive form response validation
  const questions = (rulesObj.custom_questions || rulesObj.formQuestions || []) as FormQuestion[];
  if (questions.length > 0) {
    const validation = validatePlacementFormResponses(questions, responses);
    if (!validation.valid) {
      throw new AppError(
        `Invalid form response: ${JSON.stringify(validation.errors)}`,
        400,
        'INVALID_FORM_RESPONSE'
      );
    }
  }
}

async function submitDriveApplication(params: {
  studentId: string;
  driveId: string;
  responses?: Record<string, unknown>;
}) {
  const { studentId, driveId, responses = {} } = params;

  if (!studentId || typeof studentId !== 'string' || studentId.trim() === '') {
    throw new AppError('Student ID is required to apply.', 400, 'FORBIDDEN');
  }
  if (!driveId || typeof driveId !== 'string' || driveId.trim() === '') {
    throw new AppError('Drive ID is required to apply.', 400, 'DRIVE_NOT_FOUND');
  }

  const notes =
    Object.keys(responses).length > 0
      ? JSON.stringify({ formResponses: responses, submittedAt: new Date().toISOString() })
      : null;

  return createApplicationAtomic({
    studentId,
    driveId,
    notes,
    validateBeforeCreate: (ctx) => assertApplicationEligible(ctx, responses),
  });
}

export async function getApplications(options: ApplicationFilterOptions = {}) {
  return findApplicationsFiltered(options);
}

export async function getStudentApplications(studentId: string) {
  return findStudentApplications(studentId);
}

export async function getStudentAppliedDriveIds(studentId: string): Promise<string[]> {
  return findStudentAppliedDriveIds(studentId);
}

export async function applyToDrive(studentId: string, driveId: string) {
  return submitDriveApplication({ studentId, driveId });
}

export async function applyToDriveWithForm(params: {
  studentId: string;
  driveId: string;
  responses?: Record<string, unknown>;
}) {
  return submitDriveApplication(params);
}

export async function updateApplicationStage(id: string, stageId: string, actorId?: string, force?: boolean) {
  return transitionApplication({
    applicationId: id,
    targetStageId: stageId,
    actorId,
    force,
    source: 'manual',
  });
}

export async function bulkUpdateApplicationStage(ids: string[], stageId: string, actorId?: string, force?: boolean) {
  return bulkTransitionApplications({
    applicationIds: ids,
    targetStageId: stageId,
    actorId,
    force,
    source: 'bulk',
  });
}

export async function resetApplicationsStage(driveId: string, oldStageId: string, newStageId: string = 'applied') {
  return safeRemoveDriveStage({
    driveId,
    stageIdToRemove: oldStageId,
    replacementStageId: newStageId,
  });
}

export async function updateApplicationCtc(id: string, ctc: string) {
  return updateApplicationOutcome(id, ctc);
}

export async function getStudentApplicationStats(studentId: string) {
  return findStudentApplicationAndOfferStats(studentId);
}
