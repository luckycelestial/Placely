import "server-only";
import { AppError } from "@/shared/errors/api-error";
import {
  buildStudentDataExport,
  createErasureRequestRecord,
  getConsentStatusForUser,
  listAdminErasureRequests,
  listUserErasureRequests,
  processErasureExternalOperations,
  purgeExpiredTransientRecords,
  recordUserConsentItem,
  resolveErasureExternalOperationRecord,
  retryErasureExternalOperationsRecord,
  reviewErasureRequestRecord,
  type ErasureExternalDeps,
} from "../repositories/compliance-repo";
import type {
  ConsentPolicyType,
  ConsentRecordDTO,
  ConsentStatusSummary,
  ErasureRequestDTO,
  ErasureStatus,
  StudentDataExportDTO,
} from "../types";

export async function getMyConsentStatus(userId: string): Promise<ConsentStatusSummary> {
  return getConsentStatusForUser(userId);
}

export async function recordMyConsent(params: {
  userId: string;
  policyType: ConsentPolicyType;
  granted: boolean;
  userAgent?: string | null;
}): Promise<ConsentRecordDTO> {
  return recordUserConsentItem(params);
}

export async function exportMyPersonalData(
  userId: string,
  studentId?: string
): Promise<StudentDataExportDTO> {
  return buildStudentDataExport(userId, studentId);
}

export async function submitMyErasureRequest(params: {
  userId: string;
  studentId?: string;
  reason?: string;
  scope?: string;
}): Promise<ErasureRequestDTO> {
  return createErasureRequestRecord(params);
}

export async function getMyErasureRequests(userId: string): Promise<ErasureRequestDTO[]> {
  return listUserErasureRequests(userId);
}

export async function getAdminErasureRequests(
  status?: ErasureStatus
): Promise<ErasureRequestDTO[]> {
  return listAdminErasureRequests(status);
}

export async function reviewErasureRequest(
  params: {
    requestId: string;
    reviewerUserId: string;
    nextStatus: ErasureStatus;
    reviewNotes?: string;
  },
  deps?: ErasureExternalDeps
): Promise<ErasureRequestDTO> {
  return reviewErasureRequestRecord(params, deps);
}

export async function retryErasureExternalOperations(
  params: {
    requestId: string;
    reviewerUserId: string;
  },
  deps?: ErasureExternalDeps
): Promise<ErasureRequestDTO> {
  return retryErasureExternalOperationsRecord(params, deps);
}

export async function resolveErasureExternalOperation(params: {
  operationId: string;
  reviewerUserId: string;
  resolutionNotes: string;
}): Promise<ErasureRequestDTO> {
  return resolveErasureExternalOperationRecord(params);
}

export async function processDueErasureOperations(deps?: ErasureExternalDeps) {
  return processErasureExternalOperations(undefined, deps);
}

export async function runTransientRetentionCleanup(batchSize = 500) {
  return purgeExpiredTransientRecords(batchSize);
}

/**
 * Enforces that a student user has accepted the current required Privacy Policy
 * and Terms of Service versions before performing protected portal mutations.
 */
export async function assertRequiredStudentConsent(userId: string): Promise<void> {
  const status = await getConsentStatusForUser(userId);
  if (status.requiresRenewal) {
    throw new AppError(
      "Active Privacy Policy and Terms of Service consent is required before performing this action.",
      403,
      "CONSENT_REQUIRED"
    );
  }
}
