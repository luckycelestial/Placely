import 'server-only';
import { prisma } from '@/infrastructure/database/prisma';
import { AppError } from '@/shared/errors/api-error';
import { transitionApplication } from '@/modules/state-engine/server';
import {
  bulkInsertOffersWithCompanyResolution,
  deleteOfferById,
  findAllOffersWithDetails,
  findOfferIdForStudentDrive,
  findPendingApprovals,
  findStudentOffers,
  reviewOfferApprovalAtomic,
  updateOfferRecord,
  upsertOfferJoiningDateRecord,
} from '../repositories/application-repo';
import type { BulkOfferInput } from '../types';

export async function getOffers() {
  return findAllOffersWithDetails();
}

export async function deleteOffer(id: string) {
  return deleteOfferById(id);
}

export async function updateOffer(
  id: string,
  updates: {
    offer_status?: string;
    verification_status?: string;
    joining_date?: string | null;
    acceptance_status?: string;
    mismatch_flag?: boolean;
  }
) {
  return updateOfferRecord(id, updates);
}

export async function updateOfferStatus(id: string, status: string) {
  return updateOffer(id, { offer_status: status });
}

export async function updateOfferVerification(id: string, status: string) {
  return updateOffer(id, { verification_status: status });
}

export async function bulkCreateOffers(offersData: BulkOfferInput[]) {
  return bulkInsertOffersWithCompanyResolution(offersData);
}

export async function getStudentOffers(studentId: string) {
  return findStudentOffers(studentId);
}

export async function acceptOffer(
  studentId: string,
  driveId: string,
  actorRole: 'student' | 'admin' | 'staff' = 'student',
  actorId?: string
) {
  if (!studentId || !driveId) {
    throw new AppError('Student ID and Drive ID are required to accept an offer.', 400, 'INVALID_INPUT');
  }

  const app = await prisma.application.findFirst({
    where: { studentId, driveId, deletedAt: null },
    select: {
      id: true,
      currentStage: true,
      status: true,
      drive: { select: { status: true, deletedAt: true } },
    },
  });
  if (!app) {
    throw new AppError('Application record not found for offer acceptance.', 404, 'APPLICATION_NOT_FOUND');
  }
  if (
    !app.drive ||
    app.drive.deletedAt ||
    ['draft', 'cancelled', 'archived'].includes((app.drive.status || '').toLowerCase())
  ) {
    throw new AppError('Associated placement drive is no longer valid for offer acceptance.', 400, 'INVALID_DRIVE_STATE');
  }

  const offer = await prisma.offer.findUnique({
    where: { studentId_driveId: { studentId, driveId } },
    select: { id: true, deletedAt: true },
  });
  if (!offer || offer.deletedAt) {
    throw new AppError('Offer record not found.', 404, 'OFFER_NOT_FOUND');
  }

  const result = await transitionApplication({
    applicationId: app.id,
    targetStageId: 'accepted',
    expectedCurrentStage: app.currentStage || 'applied',
    actorId: actorId || studentId,
    actorRole,
    source: 'api',
    remarks: actorRole === 'student' ? 'Offer accepted by student' : 'Offer accepted by placement staff',
  });

  const offerId = await findOfferIdForStudentDrive(studentId, driveId);
  return {
    success: true,
    offerId,
    applicationId: result.applicationId,
    studentPlacementStatus: result.studentPlacementStatus,
  };
}

export async function setOfferJoiningDate(
  studentId: string,
  driveId: string,
  companyId: string,
  roleTitle: string,
  packageCtc: string,
  joiningDate: string
) {
  return upsertOfferJoiningDateRecord(studentId, driveId, companyId, roleTitle, packageCtc, joiningDate);
}

export async function getPendingApprovals() {
  return findPendingApprovals();
}

export async function reviewOfferApproval(params: {
  offerId: string;
  approved: boolean;
  remarks?: string;
  reviewerId?: string;
}) {
  return reviewOfferApprovalAtomic(params);
}
