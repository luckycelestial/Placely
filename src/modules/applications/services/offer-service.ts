import 'server-only';
import { transitionApplication } from '@/modules/state-engine/server';
import {
  bulkInsertOffersWithCompanyResolution,
  deleteOfferById,
  findAllOffersWithDetails,
  findApplicationIdForStudentDrive,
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
  _companyId: string,
  _roleTitle: string,
  _packageCtc: string,
  applicationId: string
) {
  const resolvedApplicationId = applicationId || (await findApplicationIdForStudentDrive(studentId, driveId));
  if (!resolvedApplicationId) {
    throw new Error('Application record not found for offer acceptance.');
  }

  await transitionApplication({
    applicationId: resolvedApplicationId,
    targetStageId: 'accepted',
    actorId: studentId,
    actorRole: 'student',
    source: 'api',
    remarks: 'Offer accepted by student',
  });

  const offerId = await findOfferIdForStudentDrive(studentId, driveId);
  return { success: true, offerId };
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
