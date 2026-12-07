import 'server-only';
import {
  transitionApplication,
  bulkTransitionApplications,
  safeRemoveDriveStage,
} from '@/modules/state-engine/server';
import { validatePlacementFormResponses, type FormQuestion } from '@/modules/placements/server';
import {
  createApplicationAtomic,
  findApplicationsFiltered,
  findDriveForApplication,
  findStudentApplications,
  findStudentApplicationAndOfferStats,
  findStudentAppliedDriveIds,
  updateApplicationOutcome,
} from '../repositories/application-repo';
import type { ApplicationFilterOptions } from '../types';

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
  if (!studentId || typeof studentId !== 'string' || studentId.trim() === '') {
    throw new Error('Student ID is required to apply. Please select a student profile.');
  }
  if (!driveId || typeof driveId !== 'string' || driveId.trim() === '') {
    throw new Error('Drive ID is required to apply.');
  }

  return createApplicationAtomic({ studentId, driveId });
}

export async function applyToDriveWithForm(params: {
  studentId: string;
  driveId: string;
  responses?: Record<string, unknown>;
}) {
  const { studentId, driveId, responses = {} } = params;

  if (!studentId || typeof studentId !== 'string' || studentId.trim() === '') {
    throw new Error('Student ID is required.');
  }
  if (!driveId || typeof driveId !== 'string' || driveId.trim() === '') {
    throw new Error('Drive ID is required.');
  }

  const drive = await findDriveForApplication(driveId);
  if (!drive) {
    throw new Error('Job drive not found.');
  }

  if (drive.status === 'closed' || drive.status === 'archived') {
    throw new Error('This placement drive is closed for applications.');
  }

  const rules = (drive.eligibility_rules as Record<string, unknown>) || {};
  const questions = (rules.custom_questions || rules.formQuestions || []) as FormQuestion[];

  if (questions.length > 0) {
    const validation = validatePlacementFormResponses(questions, responses);
    if (!validation.valid) {
      throw new Error(`Validation failed: ${JSON.stringify(validation.errors)}`);
    }
  }

  const notes =
    Object.keys(responses).length > 0
      ? JSON.stringify({ formResponses: responses, submittedAt: new Date().toISOString() })
      : null;

  return createApplicationAtomic({ studentId, driveId, notes });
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
