import "server-only";
import { prisma } from "@/infrastructure/database/prisma";
import { serverDb } from "@/infrastructure/database/server-db";
import { deleteStudentFile } from "@/infrastructure/storage";
import { AppError } from "@/shared/errors/api-error";
import {
  OPTIONAL_ANALYTICS_VERSION,
  PRIVACY_POLICY_VERSION,
  TERMS_VERSION,
} from "../constants/policies";
import type {
  ConsentCategory,
  ConsentPolicyType,
  ConsentRecordDTO,
  ConsentStatusSummary,
  ErasureExternalOperationDTO,
  ErasureRequestDTO,
  ErasureStatus,
  ExternalOperationStatus,
  StudentDataExportDTO,
} from "../types";
import { Prisma } from "@prisma/client";

const POLICY_CATEGORY_MAP: Record<ConsentPolicyType, ConsentCategory> = {
  privacy_notice: "notice_acknowledgement",
  terms_of_service: "contractual",
  optional_analytics: "optional",
};

const POLICY_CURRENT_VERSION_MAP: Record<ConsentPolicyType, string> = {
  privacy_notice: PRIVACY_POLICY_VERSION,
  terms_of_service: TERMS_VERSION,
  optional_analytics: OPTIONAL_ANALYTICS_VERSION,
};

const ALLOWED_ERASURE_TRANSITIONS: Record<ErasureStatus, ErasureStatus[]> = {
  pending: ["under_review", "approved", "rejected"],
  under_review: ["approved", "rejected"],
  approved: ["completed", "rejected"],
  completing: [],
  rejected: [],
  completed: [],
};

export interface ErasureExternalDeps {
  deleteDriveFile?: (fileId: string) => Promise<boolean>;
  banAuthUser?: (userId: string) => Promise<void>;
}

function mapExternalOpRow(row: {
  id: string;
  operationType: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  lastAttemptAt: Date | null;
  nextRetryAt: Date | null;
  lastError: string | null;
  resolutionNotes: string | null;
  completedAt: Date | null;
}): ErasureExternalOperationDTO {
  return {
    id: row.id,
    operationType: row.operationType,
    status: row.status as ExternalOperationStatus,
    attempts: row.attempts,
    maxAttempts: row.maxAttempts,
    lastAttemptAt: row.lastAttemptAt ? row.lastAttemptAt.toISOString() : null,
    nextRetryAt: row.nextRetryAt ? row.nextRetryAt.toISOString() : null,
    lastError: row.lastError,
    resolutionNotes: row.resolutionNotes,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
  };
}

function mapConsentRow(row: {
  id: string;
  policyType: string;
  policyVersion: string;
  consentCategory: string;
  granted: boolean;
  acceptedAt: Date;
  revokedAt: Date | null;
}): ConsentRecordDTO {
  return {
    id: row.id,
    policyType: row.policyType as ConsentPolicyType,
    policyVersion: row.policyVersion,
    consentCategory: row.consentCategory as ConsentCategory,
    granted: row.granted,
    acceptedAt: row.acceptedAt.toISOString(),
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
  };
}

function mapErasureRow(row: {
  id: string;
  userId: string;
  studentId: string | null;
  status: string;
  reason: string | null;
  scope: string;
  requestedAt: Date;
  reviewedByUserId: string | null;
  reviewedAt: Date | null;
  reviewNotes: string | null;
  completedAt: Date | null;
  retentionSummary: unknown;
  student?: {
    name: string | null;
    registerNumber: string;
    department: string;
  } | null;
  externalOps?: Array<{
    id: string;
    operationType: string;
    status: string;
    attempts: number;
    maxAttempts: number;
    lastAttemptAt: Date | null;
    nextRetryAt: Date | null;
    lastError: string | null;
    resolutionNotes: string | null;
    completedAt: Date | null;
  }>;
}): ErasureRequestDTO {
  return {
    id: row.id,
    userId: row.userId,
    studentId: row.studentId,
    status: row.status as ErasureStatus,
    reason: row.reason,
    scope: row.scope,
    requestedAt: row.requestedAt.toISOString(),
    reviewedByUserId: row.reviewedByUserId,
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    reviewNotes: row.reviewNotes,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    retentionSummary:
      row.retentionSummary && typeof row.retentionSummary === "object"
        ? (row.retentionSummary as Record<string, unknown>)
        : null,
    studentName: row.student?.name ?? null,
    registerNumber: row.student?.registerNumber ?? null,
    department: row.student?.department ?? null,
    ...(row.externalOps ? { externalOps: row.externalOps.map(mapExternalOpRow) } : {}),
  };
}

export async function getConsentStatusForUser(userId: string): Promise<ConsentStatusSummary> {
  const rows = await prisma.userConsent.findMany({
    where: { userId },
    orderBy: { acceptedAt: "desc" },
  });

  const records = rows.map(mapConsentRow);
  const privacyAccepted = records.some(
    (r) =>
      r.policyType === "privacy_notice" &&
      r.policyVersion === PRIVACY_POLICY_VERSION &&
      r.granted &&
      !r.revokedAt
  );
  const termsAccepted = records.some(
    (r) =>
      r.policyType === "terms_of_service" &&
      r.policyVersion === TERMS_VERSION &&
      r.granted &&
      !r.revokedAt
  );
  const optionalAnalyticsGranted = records.some(
    (r) =>
      r.policyType === "optional_analytics" &&
      r.policyVersion === OPTIONAL_ANALYTICS_VERSION &&
      r.granted &&
      !r.revokedAt
  );

  return {
    currentVersions: {
      privacy_notice: PRIVACY_POLICY_VERSION,
      terms_of_service: TERMS_VERSION,
      optional_analytics: OPTIONAL_ANALYTICS_VERSION,
    },
    privacyAccepted,
    termsAccepted,
    optionalAnalyticsGranted,
    requiresRenewal: !privacyAccepted || !termsAccepted,
    records,
  };
}

export async function recordUserConsentItem(params: {
  userId: string;
  policyType: ConsentPolicyType;
  granted: boolean;
  userAgent?: string | null;
}): Promise<ConsentRecordDTO> {
  const { userId, policyType, granted, userAgent } = params;
  const policyVersion = POLICY_CURRENT_VERSION_MAP[policyType];
  const consentCategory = POLICY_CATEGORY_MAP[policyType];

  if (!granted && policyType !== "optional_analytics") {
    throw new AppError(
      "Privacy notice and terms of service cannot be declined while maintaining an active account; submit an erasure request in Settings instead.",
      400,
      "REQUIRED_ACKNOWLEDGEMENT"
    );
  }

  const now = new Date();
  const row = await prisma.userConsent.upsert({
    where: {
      userId_policyType_policyVersion: {
        userId,
        policyType,
        policyVersion,
      },
    },
    create: {
      userId,
      policyType,
      policyVersion,
      consentCategory,
      granted,
      acceptedAt: now,
      revokedAt: granted ? null : now,
      userAgent: userAgent ?? null,
    },
    update: {
      granted,
      revokedAt: granted ? null : now,
      acceptedAt: granted ? now : undefined,
      userAgent: userAgent ?? undefined,
    },
  });

  await prisma.auditLog.create({
    data: {
      actorUserId: userId,
      entityType: "user_consent",
      entityId: row.id,
      action: granted ? "consent_recorded" : "consent_revoked",
      newDataJson: {
        policyType,
        policyVersion,
        consentCategory,
        granted,
      },
    },
  });

  return mapConsentRow(row);
}

export async function buildStudentDataExport(
  userId: string,
  studentId?: string
): Promise<StudentDataExportDTO> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      status: true,
      createdAt: true,
    },
  });

  if (!user) {
    throw new AppError("Authenticated user account not found.", 404, "USER_NOT_FOUND");
  }

  const student = studentId
    ? await prisma.student.findFirst({
        where: { id: studentId, userId },
        include: {
          profiles: { take: 1 },
          projects: { orderBy: { createdAt: "desc" }, take: 200 },
          documents: {
            select: {
              id: true,
              documentType: true,
              title: true,
              originalFilename: true,
              mimeType: true,
              fileSize: true,
              category: true,
              storageProvider: true,
              isRequired: true,
              verificationStatus: true,
              createdAt: true,
              updatedAt: true,
            },
            orderBy: { createdAt: "desc" },
            take: 200,
          },
          applications: {
            where: { deletedAt: null },
            include: {
              drive: {
                select: {
                  id: true,
                  roleTitle: true,
                  driveType: true,
                  company: { select: { name: true } },
                },
              },
            },
            orderBy: { appliedAt: "desc" },
            take: 200,
          },
          offers: {
            include: {
              company: { select: { name: true } },
              drive: { select: { roleTitle: true } },
            },
            orderBy: { createdAt: "desc" },
            take: 200,
          },
        },
      })
    : null;

  const [consents, erasureRequests] = await Promise.all([
    prisma.userConsent.findMany({
      where: { userId },
      orderBy: { acceptedAt: "desc" },
      take: 200,
    }),
    prisma.erasureRequest.findMany({
      where: { userId },
      orderBy: { requestedAt: "desc" },
      take: 200,
    }),
  ]);

  const exportPayload: StudentDataExportDTO = {
    exportedAt: new Date().toISOString(),
    exportFormat: "application/json",
    policyVersions: {
      privacy_notice: PRIVACY_POLICY_VERSION,
      terms_of_service: TERMS_VERSION,
    },
    account: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      status: user.status,
      createdAt: user.createdAt.toISOString(),
    },
    student: student
      ? {
          id: student.id,
          registerNumber: student.registerNumber,
          rollNumber: student.rollNumber,
          name: student.name,
          department: student.department,
          year: student.year,
          section: student.section,
          gender: student.gender,
          dateOfBirth: student.dateOfBirth ? student.dateOfBirth.toISOString().slice(0, 10) : null,
          placementStatus: student.placementStatus,
          collegeEmail: student.collegeEmail,
          personalEmail: student.personalEmail,
          phone: student.phone,
          address: student.address,
          permanentAddress: student.permanentAddress,
          city: student.city,
          state: student.state,
          pincode: student.pincode,
          cgpa: student.cgpa !== null ? Number(student.cgpa) : null,
          tenthScore: student.tenthScore !== null ? Number(student.tenthScore) : null,
          twelfthScore: student.twelfthScore !== null ? Number(student.twelfthScore) : null,
          diplomaScore: student.diplomaScore !== null ? Number(student.diplomaScore) : null,
          activeArrears: student.activeArrears,
          historyOfBacklogs: student.historyOfBacklogs,
          semesterCgpa: student.semesterCgpa,
          createdAt: student.createdAt.toISOString(),
          updatedAt: student.updatedAt.toISOString(),
        }
      : null,
    profile: student?.profiles?.[0]
      ? {
          resumeUrl: student.profiles[0].resumeUrl,
          linkedinUrl: student.profiles[0].linkedinUrl,
          githubUrl: student.profiles[0].githubUrl,
          portfolioUrl: student.profiles[0].portfolioUrl,
          profileCompletion: student.profiles[0].profileCompletion,
          verificationStatus: student.profiles[0].verificationStatus,
          leetcodeCount: student.profiles[0].leetcodeCount,
          specializations: student.profiles[0].specializations,
          preferredRoles: student.profiles[0].preferredRoles,
          preferredLocations: student.profiles[0].preferredLocations,
          shiftPreference: student.profiles[0].shiftPreference,
          travelPreference: student.profiles[0].travelPreference,
          placementInterest: student.profiles[0].placementInterest,
          workModePreference: student.profiles[0].workModePreference,
          updatedAt: student.profiles[0].updatedAt.toISOString(),
        }
      : null,
    projects: (student?.projects ?? []).map((p) => ({
      id: p.id,
      title: p.title,
      description: p.description,
      skills: p.skills,
      liveUrl: p.liveUrl,
      githubUrl: p.githubUrl,
      createdAt: p.createdAt.toISOString(),
    })),
    documents: (student?.documents ?? []).map((d) => ({
      id: d.id,
      documentType: d.documentType,
      title: d.title,
      originalFilename: d.originalFilename,
      mimeType: d.mimeType,
      fileSize: d.fileSize,
      category: d.category,
      storageProvider: d.storageProvider,
      isRequired: d.isRequired,
      verificationStatus: d.verificationStatus,
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
    })),
    applications: (student?.applications ?? []).map((a) => ({
      id: a.id,
      driveId: a.driveId,
      companyName: a.drive?.company?.name ?? null,
      roleTitle: a.drive?.roleTitle ?? null,
      driveType: a.drive?.driveType ?? null,
      currentStage: a.currentStage,
      status: a.status,
      appliedAt: a.appliedAt.toISOString(),
    })),
    offers: (student?.offers ?? []).map((o) => ({
      id: o.id,
      companyName: o.company?.name ?? null,
      roleTitle: o.drive?.roleTitle ?? o.roleTitle,
      packageCtc: Number(o.packageCtc),
      offerStatus: o.offerStatus,
      acceptanceStatus: o.acceptanceStatus,
      joiningStatus: o.joiningStatus,
      joinedAt: o.joinedAt ? o.joinedAt.toISOString() : null,
      createdAt: o.createdAt.toISOString(),
    })),
    consents: consents.map(mapConsentRow),
    erasureRequests: erasureRequests.map((er) => mapErasureRow(er)),
  };

  // Audit the export request without logging exported sensitive content
  await prisma.auditLog.create({
    data: {
      actorUserId: userId,
      entityType: "student_data_export",
      entityId: student?.id ?? userId,
      action: "student_data_exported",
      newDataJson: {
        exportedAt: exportPayload.exportedAt,
        includesStudentProfile: Boolean(student),
        applicationCount: exportPayload.applications.length,
        offerCount: exportPayload.offers.length,
        documentCount: exportPayload.documents.length,
      },
    },
  });

  return exportPayload;
}

export async function createErasureRequestRecord(params: {
  userId: string;
  studentId?: string;
  reason?: string;
  scope?: string;
}): Promise<ErasureRequestDTO> {
  const { userId, studentId, reason, scope } = params;

  try {
    const created = await prisma.$transaction(async (tx) => {
      const existingOpen = await tx.erasureRequest.findFirst({
        where: {
          userId,
          status: { in: ["pending", "under_review", "approved", "completing"] },
        },
      });

      if (existingOpen) {
        throw new AppError(
          "An active data erasure request is already in progress for your account.",
          409,
          "ERASURE_REQUEST_EXISTS"
        );
      }

      const reqRow = await tx.erasureRequest.create({
        data: {
          userId,
          studentId: studentId ?? null,
          status: "pending",
          reason: reason?.trim() ? reason.trim().slice(0, 1000) : null,
          scope: scope?.trim() || "personal_profile_and_documents",
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: userId,
          entityType: "erasure_request",
          entityId: reqRow.id,
          action: "erasure_request_submitted",
          newDataJson: {
            status: "pending",
            scope: reqRow.scope,
          },
        },
      });

      return reqRow;
    });

    return mapErasureRow(created);
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      throw new AppError(
        "An active data erasure request is already in progress for your account.",
        409,
        "ERASURE_REQUEST_EXISTS"
      );
    }
    throw err;
  }
}

export async function listUserErasureRequests(userId: string): Promise<ErasureRequestDTO[]> {
  const rows = await prisma.erasureRequest.findMany({
    where: { userId },
    orderBy: { requestedAt: "desc" },
  });
  return rows.map((row) => mapErasureRow(row));
}

export async function listAdminErasureRequests(
  status?: ErasureStatus
): Promise<ErasureRequestDTO[]> {
  const rows = await prisma.erasureRequest.findMany({
    where: status ? { status } : undefined,
    include: {
      student: {
        select: {
          name: true,
          registerNumber: true,
          department: true,
        },
      },
      externalOps: {
        orderBy: { createdAt: "asc" },
      },
    },
    orderBy: { requestedAt: "desc" },
    take: 100,
  });
  return rows.map((row) => mapErasureRow(row));
}

function isAlreadyDeletedDriveError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  const status = (err as { code?: number; status?: number })?.code ?? (err as { status?: number })?.status;
  return (
    status === 404 ||
    msg.includes("404") ||
    msg.includes("file not found") ||
    msg.includes("not found") ||
    msg.includes("already trashed") ||
    msg.includes("already deleted")
  );
}

function isAlreadyBannedOrMissingAuthError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  const status = (err as { status?: number })?.status;
  return (
    status === 404 ||
    msg.includes("user not found") ||
    msg.includes("already banned") ||
    msg.includes("not found")
  );
}

function sanitizeOpError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.replace(/[\r\n]+/g, " ").trim().slice(0, 500) || "External operation failed";
}

export async function finalizeErasureIfResolved(
  requestId: string,
  actorUserId?: string
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string; status: string; user_id: string }>>`
      SELECT id, status, user_id
      FROM public.erasure_requests
      WHERE id = ${requestId}::uuid
      FOR UPDATE
    `;
    const reqRow = locked[0];
    if (!reqRow || reqRow.status !== "completing") {
      return false;
    }

    const unresolvedCount = await tx.erasureExternalOperation.count({
      where: {
        erasureRequestId: requestId,
        status: { notIn: ["completed", "resolved_manually"] },
      },
    });
    if (unresolvedCount > 0) {
      return false;
    }

    const now = new Date();
    await tx.erasureRequest.update({
      where: { id: requestId },
      data: {
        status: "completed",
        completedAt: now,
      },
    });

    await tx.auditLog.create({
      data: {
        actorUserId: actorUserId ?? reqRow.user_id,
        entityType: "erasure_request",
        entityId: requestId,
        action: "erasure_request_completed",
        oldDataJson: { status: "completing" },
        newDataJson: { status: "completed", completedAt: now.toISOString() },
      },
    });

    return true;
  });
}

export async function processErasureExternalOperations(
  requestId?: string,
  deps?: ErasureExternalDeps,
  actorUserId?: string
): Promise<{ processed: number; succeeded: number; failed: number }> {
  const deleteDriveFile = deps?.deleteDriveFile ?? ((fileId: string) => deleteStudentFile(fileId, "delete"));
  const banAuthUser =
    deps?.banAuthUser ??
    (async (userId: string) => {
      const { error } = await serverDb.auth.admin.updateUserById(userId, {
        ban_duration: "876000h",
      });
      if (error) {
        throw error;
      }
    });

  // Promote any stale/crashed operations that already exhausted max_attempts
  await prisma.$executeRaw`
    UPDATE public.erasure_external_operations
    SET status = 'failed_permanent',
        next_retry_at = NULL,
        last_error = COALESCE(last_error, 'Maximum retry attempts reached before completion.'),
        updated_at = NOW()
    WHERE status IN ('pending', 'failed_retryable')
      AND attempts >= max_attempts
      ${requestId ? Prisma.sql`AND erasure_request_id = ${requestId}::uuid` : Prisma.empty}
  `;

  const now = new Date();
  const candidates = await prisma.erasureExternalOperation.findMany({
    where: {
      ...(requestId ? { erasureRequestId: requestId } : {}),
      status: { in: ["pending", "failed_retryable"] },
      OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
    },
    orderBy: { createdAt: "asc" },
    take: 50,
  });

  let processed = 0;
  let succeeded = 0;
  let failed = 0;
  const touchedRequests = new Set<string>();

  for (const op of candidates) {
    if (op.attempts >= op.maxAttempts) continue;

    // Atomic PostgreSQL claim enforcing attempts < max_attempts
    const claimedCount = await prisma.$executeRaw`
      UPDATE public.erasure_external_operations
      SET attempts = attempts + 1,
          last_attempt_at = NOW(),
          updated_at = NOW()
      WHERE id = ${op.id}::uuid
        AND status = ${op.status}
        AND attempts = ${op.attempts}
        AND attempts < max_attempts
    `;
    if (claimedCount === 0) continue;

    processed++;
    touchedRequests.add(op.erasureRequestId);
    const nextAttempts = op.attempts + 1;

    try {
      if (op.operationType === "delete_drive_file") {
        try {
          await deleteDriveFile(op.targetRef);
        } catch (err) {
          if (!isAlreadyDeletedDriveError(err)) throw err;
        }
      } else if (op.operationType === "ban_auth_user") {
        try {
          await banAuthUser(op.targetRef);
        } catch (err) {
          if (!isAlreadyBannedOrMissingAuthError(err)) throw err;
        }
      }

      await prisma.erasureExternalOperation.update({
        where: { id: op.id },
        data: {
          status: "completed",
          lastError: null,
          nextRetryAt: null,
          completedAt: new Date(),
        },
      });
      succeeded++;
    } catch (err) {
      failed++;
      const isPermanent = nextAttempts >= op.maxAttempts;
      const backoffMs = Math.min(60_000 * 2 ** nextAttempts, 3_600_000);
      await prisma.erasureExternalOperation.update({
        where: { id: op.id },
        data: {
          status: isPermanent ? "failed_permanent" : "failed_retryable",
          lastError: sanitizeOpError(err),
          nextRetryAt: isPermanent ? null : new Date(Date.now() + backoffMs),
        },
      });
    }
  }

  for (const reqId of touchedRequests) {
    await finalizeErasureIfResolved(reqId, actorUserId);
  }

  return { processed, succeeded, failed };
}

export async function reviewErasureRequestRecord(
  params: {
    requestId: string;
    reviewerUserId: string;
    nextStatus: ErasureStatus;
    reviewNotes?: string;
  },
  deps?: ErasureExternalDeps
): Promise<ErasureRequestDTO> {
  const { requestId, reviewerUserId, nextStatus, reviewNotes } = params;

  let shouldProcessExternalOps = false;

  await prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRaw<
      Array<{
        id: string;
        user_id: string;
        student_id: string | null;
        status: string;
        review_notes: string | null;
        completed_at: Date | null;
      }>
    >`
      SELECT id, user_id, student_id, status, review_notes, completed_at
      FROM public.erasure_requests
      WHERE id = ${requestId}::uuid
      FOR UPDATE
    `;

    const existing = lockedRows[0];
    if (!existing) {
      throw new AppError("Erasure request not found.", 404, "ERASURE_REQUEST_NOT_FOUND");
    }

    const currentStatus = existing.status as ErasureStatus;
    const allowedNext = ALLOWED_ERASURE_TRANSITIONS[currentStatus] ?? [];
    if (!allowedNext.includes(nextStatus)) {
      const isConflict =
        currentStatus === nextStatus ||
        currentStatus === "completing" ||
        currentStatus === "completed" ||
        currentStatus === "rejected";
      throw new AppError(
        `Invalid erasure request transition from '${currentStatus}' to '${nextStatus}'.`,
        isConflict ? 409 : 400,
        "INVALID_ERASURE_TRANSITION"
      );
    }

    const now = new Date();
    let retentionSummary: Record<string, unknown> | undefined;
    let persistedNextStatus: ErasureStatus = nextStatus;

    if (nextStatus === "completed") {
      persistedNextStatus = "completing";
      shouldProcessExternalOps = true;

      const student = existing.student_id
        ? await tx.student.findUnique({ where: { id: existing.student_id } })
        : await tx.student.findFirst({ where: { userId: existing.user_id } });

      let deletedDocCount = 0;
      let deletedProjectCount = 0;
      let deletedNotificationCount = 0;
      const driveFileIds = new Set<string>();

      const extractDriveId = (rawUrl: string | null | undefined): string | null => {
        if (!rawUrl) return null;
        const m = rawUrl.match(/[?&](?:fileId|key)=([a-zA-Z0-9_-]{3,128})/);
        return m ? m[1] : null;
      };

      const targetUser = await tx.user.findUnique({
        where: { id: existing.user_id },
        select: { avatarUrl: true },
      });
      const avatarDriveId = extractDriveId(targetUser?.avatarUrl);
      if (avatarDriveId) driveFileIds.add(avatarDriveId);

      if (student) {
        const docs = await tx.studentDocument.findMany({
          where: { studentId: student.id },
          select: { id: true, driveFileId: true },
        });
        for (const d of docs) {
          if (d.driveFileId) driveFileIds.add(d.driveFileId);
        }

        const profiles = await tx.studentProfile.findMany({
          where: { studentId: student.id },
          select: { resumeUrl: true },
        });
        for (const p of profiles) {
          const resumeDriveId = extractDriveId(p.resumeUrl);
          if (resumeDriveId) driveFileIds.add(resumeDriveId);
        }

        const docRes = await tx.studentDocument.deleteMany({
          where: { studentId: student.id },
        });
        deletedDocCount = docRes.count;

        const projRes = await tx.studentProject.deleteMany({
          where: { studentId: student.id },
        });
        deletedProjectCount = projRes.count;

        await tx.studentProfile.updateMany({
          where: { studentId: student.id },
          data: {
            resumeUrl: null,
            linkedinUrl: null,
            githubUrl: null,
            portfolioUrl: null,
            notes: null,
            preferredRoles: [],
            preferredLocations: [],
            specializations: [],
          },
        });

        await tx.student.update({
          where: { id: student.id },
          data: {
            name: "Anonymized Student",
            personalEmail: null,
            phone: null,
            address: null,
            permanentAddress: null,
            city: null,
            state: null,
            pincode: null,
            dateOfBirth: null,
            gender: null,
            deletedAt: now,
          },
        });
      }

      const notifRes = await tx.notification.deleteMany({
        where: { userId: existing.user_id },
      });
      deletedNotificationCount = notifRes.count;

      await tx.user.update({
        where: { id: existing.user_id },
        data: {
          name: "Deactivated User",
          phone: null,
          avatarUrl: null,
          status: "deactivated",
        },
      });

      const opsToCreate = [
        ...Array.from(driveFileIds).map((fileId) => ({
          erasureRequestId: requestId,
          operationType: "delete_drive_file",
          targetRef: fileId,
          status: "pending",
          maxAttempts: 5,
        })),
        {
          erasureRequestId: requestId,
          operationType: "ban_auth_user",
          targetRef: existing.user_id,
          status: "pending",
          maxAttempts: 5,
        },
      ];

      await tx.erasureExternalOperation.createMany({
        data: opsToCreate,
        skipDuplicates: true,
      });

      retentionSummary = {
        anonymizedAt: now.toISOString(),
        anonymizedFields: [
          "user.name",
          "user.phone",
          "user.avatarUrl",
          "student.name",
          "student.personalEmail",
          "student.phone",
          "student.address",
          "student.permanentAddress",
          "student.city",
          "student.state",
          "student.pincode",
          "student.dateOfBirth",
          "student.gender",
          "student_profiles.links_and_preferences",
        ],
        deletedCounts: {
          studentDocuments: deletedDocCount,
          studentProjects: deletedProjectCount,
          notifications: deletedNotificationCount,
        },
        externalOperationsQueued: opsToCreate.length,
        retainedForInstitutionalAudit: [
          "applications",
          "application_timeline",
          "offers",
          "placement_history",
          "audit_logs",
          "user_consents",
          "erasure_requests",
        ],
      };
    }

    await tx.erasureRequest.update({
      where: { id: requestId },
      data: {
        status: persistedNextStatus,
        reviewedByUserId: reviewerUserId,
        reviewedAt: now,
        reviewNotes: reviewNotes?.trim() ? reviewNotes.trim().slice(0, 1000) : existing.review_notes,
        completedAt: existing.completed_at,
        retentionSummary: retentionSummary ? (retentionSummary as object) : undefined,
      },
    });

    await tx.auditLog.create({
      data: {
        actorUserId: reviewerUserId,
        entityType: "erasure_request",
        entityId: requestId,
        action: nextStatus === "completed" ? "erasure_completion_started" : "erasure_request_reviewed",
        oldDataJson: { status: currentStatus },
        newDataJson: { status: persistedNextStatus },
      },
    });
  });

  if (shouldProcessExternalOps) {
    await processErasureExternalOperations(requestId, deps, reviewerUserId);
  }

  const latest = await prisma.erasureRequest.findUnique({
    where: { id: requestId },
    include: {
      student: {
        select: {
          name: true,
          registerNumber: true,
          department: true,
        },
      },
      externalOps: {
        orderBy: { createdAt: "asc" },
      },
    },
  });

  if (!latest) {
    throw new AppError("Erasure request not found.", 404, "ERASURE_REQUEST_NOT_FOUND");
  }

  return mapErasureRow(latest);
}

export async function retryErasureExternalOperationsRecord(
  params: {
    requestId: string;
    reviewerUserId: string;
  },
  deps?: ErasureExternalDeps
): Promise<ErasureRequestDTO> {
  const { requestId, reviewerUserId } = params;

  const existing = await prisma.erasureRequest.findUnique({ where: { id: requestId } });
  if (!existing) {
    throw new AppError("Erasure request not found.", 404, "ERASURE_REQUEST_NOT_FOUND");
  }
  if (existing.status !== "completing") {
    throw new AppError(
      `Cannot retry external operations while request status is '${existing.status}'.`,
      400,
      "INVALID_ERASURE_RETRY_STATE"
    );
  }

  // Promote any exhausted pending/retryable ops to failed_permanent
  await prisma.$executeRaw`
    UPDATE public.erasure_external_operations
    SET status = 'failed_permanent',
        next_retry_at = NULL,
        last_error = COALESCE(last_error, 'Maximum retry attempts reached before completion.'),
        updated_at = NOW()
    WHERE erasure_request_id = ${requestId}::uuid
      AND status IN ('pending', 'failed_retryable')
      AND attempts >= max_attempts
  `;

  // Only reset failed_retryable operations strictly below max_attempts
  const resetCount = await prisma.$executeRaw`
    UPDATE public.erasure_external_operations
    SET status = 'pending',
        next_retry_at = NULL,
        updated_at = NOW()
    WHERE erasure_request_id = ${requestId}::uuid
      AND status = 'failed_retryable'
      AND attempts < max_attempts
  `;

  const remainingPending = await prisma.$queryRaw<Array<{ cnt: bigint }>>`
    SELECT COUNT(*)::bigint AS cnt
    FROM public.erasure_external_operations
    WHERE erasure_request_id = ${requestId}::uuid
      AND status = 'pending'
      AND attempts < max_attempts
  `;

  if (resetCount === 0 && Number(remainingPending[0]?.cnt ?? 0) === 0) {
    throw new AppError(
      "Maximum retry attempts reached for remaining external operations; resolve permanent failures manually.",
      409,
      "ERASURE_RETRY_LIMIT_EXCEEDED"
    );
  }

  await prisma.auditLog.create({
    data: {
      actorUserId: reviewerUserId,
      entityType: "erasure_request",
      entityId: requestId,
      action: "erasure_external_ops_retried",
    },
  });

  await processErasureExternalOperations(requestId, deps, reviewerUserId);

  const latest = await prisma.erasureRequest.findUniqueOrThrow({
    where: { id: requestId },
    include: {
      student: { select: { name: true, registerNumber: true, department: true } },
      externalOps: { orderBy: { createdAt: "asc" } },
    },
  });
  return mapErasureRow(latest);
}

export async function resolveErasureExternalOperationRecord(params: {
  operationId: string;
  reviewerUserId: string;
  resolutionNotes: string;
}): Promise<ErasureRequestDTO> {
  const { operationId, reviewerUserId, resolutionNotes } = params;

  const op = await prisma.erasureExternalOperation.findUnique({ where: { id: operationId } });
  if (!op) {
    throw new AppError("External erasure operation not found.", 404, "ERASURE_OPERATION_NOT_FOUND");
  }
  if (op.status === "completed" || op.status === "resolved_manually") {
    throw new AppError("External operation is already resolved.", 409, "ERASURE_OPERATION_ALREADY_RESOLVED");
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.erasureExternalOperation.update({
      where: { id: operationId },
      data: {
        status: "resolved_manually",
        resolvedByUserId: reviewerUserId,
        resolutionNotes: resolutionNotes.trim().slice(0, 1000),
        completedAt: now,
      },
    });

    await tx.auditLog.create({
      data: {
        actorUserId: reviewerUserId,
        entityType: "erasure_external_operation",
        entityId: operationId,
        action: "erasure_external_op_resolved",
        oldDataJson: { status: op.status },
        newDataJson: { status: "resolved_manually" },
      },
    });
  });

  await finalizeErasureIfResolved(op.erasureRequestId, reviewerUserId);

  const latest = await prisma.erasureRequest.findUniqueOrThrow({
    where: { id: op.erasureRequestId },
    include: {
      student: { select: { name: true, registerNumber: true, department: true } },
      externalOps: { orderBy: { createdAt: "asc" } },
    },
  });
  return mapErasureRow(latest);
}

export async function purgeExpiredTransientRecords(batchSize = 500): Promise<{
  deletedReadNotifications: number;
  deletedFinishedJobs: number;
  hasMoreNotifications: boolean;
  hasMoreJobs: boolean;
}> {
  const safeBatchSize = Math.min(Math.max(Math.trunc(batchSize) || 500, 1), 1000);
  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [expiredNotifs, expiredJobs] = await Promise.all([
    prisma.notification.findMany({
      where: {
        isRead: true,
        createdAt: { lt: ninetyDaysAgo },
      },
      select: { id: true },
      orderBy: { createdAt: "asc" },
      take: safeBatchSize + 1,
    }),
    prisma.backgroundJob.findMany({
      where: {
        status: { in: ["completed", "failed"] },
        updatedAt: { lt: thirtyDaysAgo },
      },
      select: { id: true },
      orderBy: { updatedAt: "asc" },
      take: safeBatchSize + 1,
    }),
  ]);

  const hasMoreNotifications = expiredNotifs.length > safeBatchSize;
  const hasMoreJobs = expiredJobs.length > safeBatchSize;
  const notifIds = expiredNotifs.slice(0, safeBatchSize).map((n) => n.id);
  const jobIds = expiredJobs.slice(0, safeBatchSize).map((j) => j.id);

  const [notifRes, jobRes] = await Promise.all([
    notifIds.length > 0
      ? prisma.notification.deleteMany({ where: { id: { in: notifIds } } })
      : Promise.resolve({ count: 0 }),
    jobIds.length > 0
      ? prisma.backgroundJob.deleteMany({ where: { id: { in: jobIds } } })
      : Promise.resolve({ count: 0 }),
  ]);

  return {
    deletedReadNotifications: notifRes.count,
    deletedFinishedJobs: jobRes.count,
    hasMoreNotifications,
    hasMoreJobs,
  };
}
