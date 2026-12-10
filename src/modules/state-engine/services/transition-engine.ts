import 'server-only';
import { prisma } from '@/infrastructure/database/prisma';
import { AppError } from '@/shared/errors/api-error';
import { enqueueJob } from '@/infrastructure/queue';
import { resolveCanonicalStatus, parseDriveStages } from '../domain/stage-resolver';
import { validateTransition } from '../domain/transition-rules';
import type {
  TransitionRequest,
  TransitionResult,
  BulkTransitionRequest,
  BulkTransitionResult,
  CanonicalApplicationStatus,
  CanonicalStudentPlacementStatus,
} from '../types';

export function parseNumericCtc(ctc: unknown): number {
  if (typeof ctc === 'number') return Number.isFinite(ctc) ? ctc : 0;
  if (typeof ctc !== 'string') return 0;
  const match = ctc.match(/\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : 0;
}

/**
 * Recomputes and updates a student's placement status based on confirmed accepted offers and active applications.
 * Guarantees that placement_status is strictly derived from verified facts, never loose stage names.
 */
export async function recalculateStudentPlacementStatus(
  studentId: string,
  tx?: any
): Promise<CanonicalStudentPlacementStatus> {
  const db = tx || prisma;

  const acceptedOffers = await db.offer.findMany({
    where: {
      studentId,
      acceptanceStatus: 'accepted',
      offerStatus: { not: 'revoked' },
      deletedAt: null,
    },
    select: { id: true },
  });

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
    const activeApps = await db.application.findMany({
      where: {
        studentId,
        status: { in: ['Applied', 'Shortlisted', 'In Review', 'Selected', 'Offered'] },
        deletedAt: null,
      },
      select: { id: true },
    });

    targetStatus = activeApps.length > 0 ? 'applied' : 'unplaced';
  }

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
 * Reads state inside the transaction, enforces optimistic stage locking (when expectedCurrentStage provided),
 * checks FSM rules, writes immutable timeline, manages offer lifecycle, and recalculates student placement status.
 */
export async function transitionApplication(req: TransitionRequest): Promise<TransitionResult> {
  const {
    applicationId,
    targetStageId,
    expectedCurrentStage,
    actorId,
    actorRole = 'admin',
    remarks,
    source = 'manual',
    force = false,
  } = req;

  if (!applicationId || !targetStageId) {
    throw new Error('Application ID and Target Stage ID are required.');
  }

  let offerCreated = false;
  let offerRevoked = false;
  let newPlacementStatus: CanonicalStudentPlacementStatus | undefined;
  let fromStage = 'applied';
  let fromStatus: CanonicalApplicationStatus = 'Applied';
  let toStatus: CanonicalApplicationStatus = 'Applied';
  let unchanged = false;

  await prisma.$transaction(async (tx) => {
    // 1. Lock the student row first (if present) to serialize concurrent offer/application transitions
    const appMeta = await tx.application.findUnique({
      where: { id: applicationId },
      select: { studentId: true },
    });
    if (appMeta?.studentId) {
      await tx.$executeRawUnsafe(
        'SELECT id FROM public.students WHERE id = $1::uuid FOR UPDATE',
        appMeta.studentId
      );
    }

    // 2. Read authoritative application, drive, and student inside the locked transaction
    const app = await tx.application.findUnique({
      where: { id: applicationId },
      include: {
        drive: {
          select: {
            id: true,
            companyId: true,
            roleTitle: true,
            packageCtc: true,
            eligibilityRules: true,
            status: true,
            deletedAt: true,
            driveEnd: true,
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

    if (!app || app.deletedAt) {
      throw new AppError(`Application ${applicationId} not found.`, 404, 'APPLICATION_NOT_FOUND');
    }

    fromStage = app.currentStage || 'applied';
    fromStatus = (app.status || 'Applied') as CanonicalApplicationStatus;

    // 3. Optimistic concurrency check if caller supplied expectedCurrentStage
    if (expectedCurrentStage && fromStage !== expectedCurrentStage) {
      throw new AppError(
        `Concurrent update conflict: application moved to '${fromStage}' by another user (expected '${expectedCurrentStage}').`,
        409,
        'CONCURRENT_CONFLICT'
      );
    }

    const driveStages = parseDriveStages(app.drive);
    toStatus = resolveCanonicalStatus(targetStageId, driveStages);

    // 4. Student offer-acceptance specific guards (must happen before idempotent no-op)
    if (toStatus === 'Accepted' && actorRole === 'student') {
      if (fromStatus === 'Accepted') {
        throw new AppError('This offer has already been accepted.', 409, 'OFFER_ALREADY_ACCEPTED');
      }
      if (
        !app.drive ||
        app.drive.deletedAt ||
        ['cancelled', 'archived'].includes((app.drive.status || '').toLowerCase())
      ) {
        throw new AppError('Associated placement drive is no longer valid for offer acceptance.', 400, 'INVALID_DRIVE_STATE');
      }
      if (app.studentId && app.driveId) {
        const offer = await tx.offer.findUnique({
          where: { studentId_driveId: { studentId: app.studentId, driveId: app.driveId } },
          select: { id: true, offerStatus: true, acceptanceStatus: true, deletedAt: true },
        });
        if (offer) {
          if (offer.deletedAt) {
            throw new AppError('Offer record not found.', 404, 'OFFER_NOT_FOUND');
          }
          if (['revoked', 'withdrawn', 'expired'].includes((offer.offerStatus || '').toLowerCase())) {
            throw new AppError(`Offer cannot be accepted because its status is '${offer.offerStatus}'.`, 400, 'OFFER_NOT_VALID');
          }
          if (['declined', 'withdrawn'].includes((offer.acceptanceStatus || '').toLowerCase())) {
            throw new AppError(`Offer cannot be accepted because it was '${offer.acceptanceStatus}'.`, 400, 'OFFER_NOT_VALID');
          }
          if (offer.acceptanceStatus === 'accepted') {
            throw new AppError('This offer has already been accepted.', 409, 'OFFER_ALREADY_ACCEPTED');
          }
        }
      }
    }

    // 5. Idempotent no-op guard (prevent duplicate timeline & duplicate notifications)
    if (fromStage === targetStageId && fromStatus === toStatus) {
      unchanged = true;
      return;
    }

    // 6. Validate FSM transition rules
    const validation = validateTransition(fromStatus, toStatus, {
      actorRole,
      force,
      remarks,
    });

    if (!validation.allowed) {
      throw new AppError(
        validation.reason || `Transition from '${fromStatus}' to '${toStatus}' is forbidden.`,
        400,
        'INVALID_TRANSITION'
      );
    }

    // 7. Enforce active PlacementPolicy limits when accepting an additional offer (unless forced)
    if (toStatus === 'Accepted' && app.studentId && !force) {
      const policy = await tx.placementPolicy.findFirst({
        where: { isActive: true },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
      });

      if (policy && policy.maxOffersAllowed && policy.maxOffersAllowed > 0) {
        const acceptedOtherOffers = await tx.offer.findMany({
          where: {
            studentId: app.studentId,
            driveId: { not: app.driveId },
            acceptanceStatus: 'accepted',
            offerStatus: { not: 'revoked' },
            deletedAt: null,
          },
          select: { packageCtc: true },
        });

        if (acceptedOtherOffers.length >= policy.maxOffersAllowed) {
          const rawMultiplier = policy.upgradePolicyCtcMultiplier;
          const multiplier =
            rawMultiplier !== null && rawMultiplier !== undefined ? Number(rawMultiplier) : 1.5;
          if (!Number.isFinite(multiplier) || multiplier <= 0) {
            throw new AppError(
              `Placement policy limit reached (${acceptedOtherOffers.length}/${policy.maxOffersAllowed} accepted offers; upgrade multiplier is disabled).`,
              403,
              'POLICY_LIMIT_REACHED'
            );
          }
          const currentMaxCtc = Math.max(...acceptedOtherOffers.map((o) => Number(o.packageCtc)));
          const newCtc = parseNumericCtc(app.drive.packageCtc);
          if (newCtc < currentMaxCtc * multiplier) {
            throw new AppError(
              `Placement policy limit reached (${acceptedOtherOffers.length}/${policy.maxOffersAllowed} accepted offers; upgrade requires CTC >= ${(currentMaxCtc * multiplier).toFixed(2)} LPA).`,
              403,
              'POLICY_LIMIT_REACHED'
            );
          }
        }
      }
    }

    // 6. Update Application record
    await tx.application.update({
      where: { id: applicationId },
      data: {
        currentStage: targetStageId,
        status: toStatus,
        updatedAt: new Date(),
      },
    });

    // 7. Append immutable Application Timeline entry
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

    // 8. Offer Lifecycle Management
    if (app.studentId && app.driveId) {
      const studentId = app.studentId;
      const driveId = app.driveId;

      if (toStatus === 'Offered' || toStatus === 'Selected') {
        const existingOffer = await tx.offer.findUnique({
          where: {
            studentId_driveId: { studentId, driveId },
          },
        });

        if (!existingOffer) {
          const parsed = parseNumericCtc(app.drive.packageCtc);
          const numericCtc = parsed > 0 ? parsed : 6.0;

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
        } else if (existingOffer.offerStatus === 'revoked' || existingOffer.acceptanceStatus === 'accepted') {
          await tx.offer.update({
            where: { id: existingOffer.id },
            data: {
              offerStatus: 'offered',
              acceptanceStatus: 'pending',
              joiningStatus: 'pending',
              applicationId: app.id,
              updatedAt: new Date(),
            },
          });
        }
      }

      if (toStatus === 'Accepted' || toStatus === 'Joined') {
        const existingOffer = await tx.offer.findUnique({
          where: {
            studentId_driveId: { studentId, driveId },
          },
        });

        if (existingOffer) {
          await tx.offer.update({
            where: { id: existingOffer.id },
            data: {
              acceptanceStatus: 'accepted',
              offerStatus: 'accepted',
              joiningStatus: toStatus === 'Joined' ? 'joined' : 'pending',
              updatedAt: new Date(),
            },
          });
        } else {
          const parsed = parseNumericCtc(app.drive.packageCtc);
          const numericCtc = parsed > 0 ? parsed : 6.0;
          await tx.offer.create({
            data: {
              studentId,
              driveId,
              applicationId: app.id,
              companyId: app.drive.companyId,
              roleTitle: app.drive.roleTitle,
              packageCtc: numericCtc,
              offerStatus: 'accepted',
              acceptanceStatus: 'accepted',
              joiningStatus: toStatus === 'Joined' ? 'joined' : 'pending',
            },
          });
          offerCreated = true;
        }
      }

      if (validation.requiresOfferRevocation) {
        const existingOffer = await tx.offer.findUnique({
          where: {
            studentId_driveId: { studentId, driveId },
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

      // 9. Recalculate Student Placement Status inside the transaction
      newPlacementStatus = await recalculateStudentPlacementStatus(studentId, tx);
    }
  });

  // 10. Enqueue notification only when state actually changed
  if (!unchanged) {
    enqueueJob('SEND_APPLICATION_NOTIFICATION', {
      applicationIds: [applicationId],
      stageName: targetStageId,
      status: toStatus,
    }).catch((err) => console.warn('[Queue] Application notification enqueue error:', err));
  }

  return {
    success: true,
    unchanged,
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
