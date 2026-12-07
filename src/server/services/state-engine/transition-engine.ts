import 'server-only';
import { prisma } from '@/lib/prisma';
import { enqueueJob } from '../queue';
import { resolveCanonicalStatus, parseDriveStages } from '@/lib/state-engine/stage-resolver';
import { validateTransition } from '@/lib/state-engine/transition-rules';
import type {
  TransitionRequest,
  TransitionResult,
  BulkTransitionRequest,
  BulkTransitionResult,
  CanonicalApplicationStatus,
  CanonicalStudentPlacementStatus,
} from '@/lib/state-engine/types';

/**
 * Recomputes and updates a student's placement status based on confirmed accepted offers and active applications.
 * Guarantees that placement_status is strictly derived from verified facts, never loose stage names.
 */
export async function recalculateStudentPlacementStatus(
  studentId: string,
  tx?: any
): Promise<CanonicalStudentPlacementStatus> {
  const db = tx || prisma;

  // 1. Check for any accepted, non-revoked offers
  const acceptedOffers = await db.offer.findMany({
    where: {
      studentId,
      acceptanceStatus: 'accepted',
      offerStatus: { not: 'revoked' },
      deletedAt: null,
    },
    select: { id: true },
  });

  // 2. Check for any applications where status is 'Joined'
  const joinedApps = await db.application.findMany({
    where: {
      studentId,
      status: 'Joined',
      deletedAt: null,
    },
    select: { id: true },
  });

  let targetStatus: CanonicalStudentPlacementStatus = 'unplaced';

  if (acceptedOffers.length > 0 || joinedApps.length > 0) {
    targetStatus = 'placed';
  } else {
    // Check if student has active in-flight applications
    const activeApps = await db.application.findMany({
      where: {
        studentId,
        status: { in: ['Applied', 'Shortlisted', 'In Review', 'Selected', 'Offered'] },
        deletedAt: null,
      },
      select: { id: true },
    });

    if (activeApps.length > 0) {
      targetStatus = 'applied';
    } else {
      targetStatus = 'unplaced';
    }
  }

  // Update student placement_status
  await db.student.update({
    where: { id: studentId },
    data: {
      placementStatus: targetStatus,
      updatedAt: new Date(),
    },
  });

  return targetStatus;
}

/**
 * Executes an atomic, database-backed transition of an application to a new stage.
 * Updates application, records immutable timeline, manages offer lifecycle, and recalculates student status.
 */
export async function transitionApplication(req: TransitionRequest): Promise<TransitionResult> {
  const {
    applicationId,
    targetStageId,
    actorId,
    actorRole = 'admin',
    remarks,
    source = 'manual',
    force = false,
  } = req;

  if (!applicationId || !targetStageId) {
    throw new Error('Application ID and Target Stage ID are required.');
  }

  // 1. Fetch current application with drive and student context
  const app = await prisma.application.findUnique({
    where: { id: applicationId },
    include: {
      drive: {
        select: {
          id: true,
          companyId: true,
          roleTitle: true,
          packageCtc: true,
          eligibilityRules: true,
        },
      },
      student: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  });

  if (!app) {
    throw new Error(`Application ${applicationId} not found.`);
  }

  const driveStages = parseDriveStages(app.drive);
  const fromStage = app.currentStage || 'applied';
  const fromStatus = (app.status || 'Applied') as CanonicalApplicationStatus;
  const toStatus = resolveCanonicalStatus(targetStageId, driveStages);

  // 2. Validate transition
  const validation = validateTransition(fromStatus, toStatus, {
    actorRole,
    force,
    remarks,
  });

  if (!validation.allowed) {
    throw new Error(validation.reason || `Transition from '${fromStatus}' to '${toStatus}' is forbidden.`);
  }

  let offerCreated = false;
  let offerRevoked = false;
  let newPlacementStatus: CanonicalStudentPlacementStatus | undefined;

  // 3. Execute atomic database transaction
  await prisma.$transaction(async (tx) => {
    // a. Update Application record
    await tx.application.update({
      where: { id: applicationId },
      data: {
        currentStage: targetStageId,
        status: toStatus,
        updatedAt: new Date(),
      },
    });

    // b. Append immutable Application Timeline entry
    await tx.applicationTimeline.create({
      data: {
        applicationId,
        stageName: targetStageId,
        fromStage,
        toStage: targetStageId,
        fromStatus,
        toStatus,
        actorId: actorId || null,
        eventType: source,
        notes: remarks || null,
        eventAt: new Date(),
      },
    });

    // c. Offer Lifecycle Management
    if (app.studentId && app.driveId) {
      const studentId = app.studentId;
      const driveId = app.driveId;

      // When moving to Offered or Selected
      if (toStatus === 'Offered' || toStatus === 'Selected') {
        const existingOffer = await tx.offer.findUnique({
          where: {
            studentId_driveId: {
              studentId,
              driveId,
            },
          },
        });

        if (!existingOffer) {
          // Parse CTC safely
          let numericCtc = 6.0;
          if (app.drive.packageCtc) {
            const parsed = parseFloat(String(app.drive.packageCtc).replace(/[^0-9.]/g, ''));
            if (!isNaN(parsed) && parsed > 0) numericCtc = parsed;
          }

          await tx.offer.create({
            data: {
              studentId,
              driveId,
              applicationId: app.id,
              companyId: app.drive.companyId,
              roleTitle: app.drive.roleTitle,
              packageCtc: numericCtc,
              offerStatus: 'offered',
              acceptanceStatus: 'pending',
              joiningStatus: 'pending',
            },
          });
          offerCreated = true;
        } else if (existingOffer.offerStatus === 'revoked') {
          // Un-revoke offer if it was previously revoked
          await tx.offer.update({
            where: { id: existingOffer.id },
            data: {
              offerStatus: 'offered',
              acceptanceStatus: 'pending',
              applicationId: app.id,
              updatedAt: new Date(),
            },
          });
        }
      }

      // If student accepted or joined
      if (toStatus === 'Accepted' || toStatus === 'Joined') {
        const existingOffer = await tx.offer.findUnique({
          where: {
            studentId_driveId: {
              studentId,
              driveId,
            },
          },
        });

        if (existingOffer) {
          await tx.offer.update({
            where: { id: existingOffer.id },
            data: {
              acceptanceStatus: 'accepted',
              offerStatus: 'accepted',
              joiningStatus: toStatus === 'Joined' ? 'joined' : existingOffer.joiningStatus,
              updatedAt: new Date(),
            },
          });
        }
      }

      // Rollback / Revocation: If rolled back from Offered/Accepted to an earlier round or Rejected
      if (validation.requiresOfferRevocation) {
        const existingOffer = await tx.offer.findUnique({
          where: {
            studentId_driveId: {
              studentId,
              driveId,
            },
          },
        });

        if (existingOffer) {
          await tx.offer.update({
            where: { id: existingOffer.id },
            data: {
              offerStatus: 'revoked',
              acceptanceStatus: 'declined',
              updatedAt: new Date(),
            },
          });
          offerRevoked = true;
        }
      }

      // d. Recalculate Student Placement Status inside the transaction
      newPlacementStatus = await recalculateStudentPlacementStatus(studentId, tx);
    }
  });

  // 4. Enqueue background notification asynchronously
  enqueueJob('SEND_APPLICATION_NOTIFICATION', {
    applicationIds: [applicationId],
    stageName: targetStageId,
    status: toStatus,
  }).catch((err) => console.warn('[Queue] Application notification enqueue error:', err));

  return {
    success: true,
    applicationId,
    fromStage,
    toStage: targetStageId,
    fromStatus,
    toStatus,
    studentPlacementStatus: newPlacementStatus,
    offerCreated,
    offerRevoked,
  };
}

/**
 * Executes bulk stage transitions with item-level reporting and isolation.
 */
export async function bulkTransitionApplications(
  req: BulkTransitionRequest
): Promise<BulkTransitionResult> {
  const {
    applicationIds,
    targetStageId,
    actorId,
    actorRole = 'admin',
    remarks,
    source = 'bulk',
    force = false,
  } = req;

  const results: TransitionResult[] = [];
  const errors: Array<{ applicationId: string; error: string }> = [];

  for (const id of applicationIds) {
    try {
      const res = await transitionApplication({
        applicationId: id,
        targetStageId,
        actorId,
        actorRole,
        remarks,
        source,
        force,
      });
      results.push(res);
    } catch (err: any) {
      errors.push({
        applicationId: id,
        error: err.message || 'Transition failed',
      });
    }
  }

  return {
    success: errors.length === 0,
    totalRequested: applicationIds.length,
    successCount: results.length,
    failureCount: errors.length,
    results,
    errors,
  };
}

/**
 * Safely removes a stage from a drive only if no active candidates reside in it,
 * or safely re-migrates all candidates to a designated replacement stage.
 */
export async function safeRemoveDriveStage(params: {
  driveId: string;
  stageIdToRemove: string;
  replacementStageId?: string;
  actorId?: string;
}): Promise<{ success: boolean; migratedCount: number; message: string }> {
  const { driveId, stageIdToRemove, replacementStageId, actorId } = params;

  // 1. Check for active applications currently sitting in this stage
  const activeApps = await prisma.application.findMany({
    where: {
      driveId,
      currentStage: stageIdToRemove,
      deletedAt: null,
    },
    select: { id: true },
  });

  if (activeApps.length > 0 && !replacementStageId) {
    throw new Error(
      `Cannot remove stage '${stageIdToRemove}': ${activeApps.length} candidate(s) currently reside in this stage. Please select a migration target stage.`
    );
  }

  let migratedCount = 0;
  if (activeApps.length > 0 && replacementStageId) {
    const bulkRes = await bulkTransitionApplications({
      applicationIds: activeApps.map((a) => a.id),
      targetStageId: replacementStageId,
      actorId,
      remarks: `Automated migration due to deletion of stage '${stageIdToRemove}'`,
      source: 'automation',
      force: true,
    });
    migratedCount = bulkRes.successCount;
  }

  // 2. Update drive's eligibility_rules.stages JSON
  const drive = await prisma.jobDrive.findUnique({
    where: { id: driveId },
    select: { eligibilityRules: true },
  });

  if (drive) {
    let rules = (drive.eligibilityRules as any) || {};
    if (typeof rules === 'string') {
      try {
        rules = JSON.parse(rules);
      } catch {}
    }

    if (Array.isArray(rules.stages)) {
      const updatedStages = rules.stages.filter(
        (s: { id: string }) => s.id !== stageIdToRemove
      );
      await prisma.jobDrive.update({
        where: { id: driveId },
        data: {
          eligibilityRules: {
            ...rules,
            stages: updatedStages,
          },
          updatedAt: new Date(),
        },
      });
    }
  }

  return {
    success: true,
    migratedCount,
    message: `Stage '${stageIdToRemove}' safely removed. ${migratedCount} candidate(s) migrated.`,
  };
}
