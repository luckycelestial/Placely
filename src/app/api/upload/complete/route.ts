import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/infrastructure/database/prisma";
import {
  deleteStudentFile,
  getFileMetadata,
  readDriveFileHeaderBytes,
  validateFileSignature,
  verifyUploadTicket,
} from "@/infrastructure/storage";
import {
  applyAuthCookiesToResponse,
  isPrivilegedStaffRole,
  resolveRequestAuth,
  type ResolvedRequestAuth,
} from "@/modules/auth/server";
import { assertRequiredStudentConsent } from "@/modules/compliance/server";
import { handleApiError } from "@/shared/errors/api-error";
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from "@/shared/security/rate-limit";
import { isValidDriveFileIdFormat, verifyFileAccessAndOwnership } from "../_shared";

export const runtime = "nodejs";

const completeUploadSchema = z.object({
  fileId: z.string().trim().min(3).max(128),
  ticket: z.string().trim().min(10).max(4096),
});

export async function POST(req: NextRequest) {
  let authResult: ResolvedRequestAuth | null = null;
  const withAuthCookies = (res: NextResponse): NextResponse =>
    authResult ? applyAuthCookiesToResponse(res, authResult) : res;

  try {
    const rl = checkRateLimit({ key: `upload-complete:${getClientIp(req)}`, limit: 30, windowMs: 60_000 });
    if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds);

    authResult = await resolveRequestAuth(req);
    const { authUser } = authResult;
    if (!authUser) {
      return withAuthCookies(
        NextResponse.json({ error: "Unauthorized: Authentication required to finalize upload." }, { status: 401 })
      );
    }

    if (authUser.role === "student") {
      try {
        await assertRequiredStudentConsent(authUser.id);
      } catch {
        return withAuthCookies(
          NextResponse.json(
            { error: "Active Privacy Policy and Terms of Service consent is required before uploading files." },
            { status: 403 }
          )
        );
      }
    }

    const rawBody = await req.json().catch(() => null);
    const parsed = completeUploadSchema.safeParse(rawBody);
    if (!parsed.success || !isValidDriveFileIdFormat(parsed.data.fileId)) {
      return withAuthCookies(
        NextResponse.json({ error: "Invalid upload completion payload." }, { status: 400 })
      );
    }

    const ticket = verifyUploadTicket(parsed.data.ticket);
    if (!ticket || ticket.userId !== authUser.id) {
      return withAuthCookies(
        NextResponse.json({ error: "Forbidden: Invalid or expired upload ticket." }, { status: 403 })
      );
    }

    const existingUse = await prisma.auditLog.findFirst({
      where: {
        entityId: ticket.studentId,
        action: { in: ["storage_upload", "storage_replace"] },
        newDataJson: { path: ["ticketJti"], equals: ticket.jti },
      },
      select: { id: true },
    });
    if (existingUse) {
      return withAuthCookies(
        NextResponse.json({ error: "Upload ticket has already been finalized." }, { status: 409 })
      );
    }

    const metadata = await getFileMetadata(parsed.data.fileId);
    if (metadata.trashed) {
      return withAuthCookies(NextResponse.json({ error: "Uploaded file was not found." }, { status: 404 }));
    }

    if (!metadata.parents.includes(ticket.parentFolderId)) {
      return withAuthCookies(
        NextResponse.json({ error: "Forbidden: Uploaded file does not belong to the authorized folder." }, { status: 403 })
      );
    }

    if (metadata.size <= 0 || metadata.size > ticket.maxBytes) {
      await deleteStudentFile(parsed.data.fileId, "delete").catch(() => {});
      return withAuthCookies(
        NextResponse.json(
          {
            error: metadata.size <= 0
              ? "Uploaded file is empty."
              : `File size exceeds the allowed limit (${Math.round(ticket.maxBytes / (1024 * 1024))}MB).`,
          },
          { status: metadata.size <= 0 ? 400 : 413 }
        )
      );
    }

    const headerBytes = await readDriveFileHeaderBytes(parsed.data.fileId, 64);
    if (!validateFileSignature(headerBytes, ticket.mimeType)) {
      await deleteStudentFile(parsed.data.fileId, "delete").catch(() => {});
      return withAuthCookies(
        NextResponse.json({ error: "File content does not match its declared file type." }, { status: 415 })
      );
    }

    if (ticket.replaceFileId && ticket.replaceFileId !== parsed.data.fileId) {
      const ownership = await verifyFileAccessAndOwnership({
        fileId: ticket.replaceFileId,
        userId: authUser.id,
        role: authUser.role,
        studentId: authUser.studentId,
      });
      if (!ownership.allowed || (ownership.isVerified && !isPrivilegedStaffRole(authUser.role))) {
        await deleteStudentFile(parsed.data.fileId, "delete").catch(() => {});
        return withAuthCookies(
          NextResponse.json({ error: "Forbidden: Cannot replace the target file." }, { status: 403 })
        );
      }
      await deleteStudentFile(ticket.replaceFileId).catch(() => {});
    }

    await prisma.auditLog.create({
      data: {
        actorUserId: authUser.id,
        entityType: "student_document",
        entityId: ticket.studentId,
        action: ticket.replaceFileId ? "storage_replace" : "storage_upload",
        newDataJson: {
          ticketJti: ticket.jti,
          driveFileId: metadata.id,
          parentFolderId: ticket.parentFolderId,
          category: ticket.category,
          folderCategory: ticket.folderCategory,
          fileSize: metadata.size,
          mimeType: ticket.mimeType,
        },
      },
    });

    const downloadUrl = `/api/upload?fileId=${encodeURIComponent(metadata.id)}`;

    return withAuthCookies(
      NextResponse.json({
        success: true,
        url: downloadUrl,
        key: metadata.id,
        driveFileId: metadata.id,
        parentFolderId: ticket.parentFolderId,
        studentFolderId: ticket.studentFolderId,
        filename: metadata.name || ticket.fileName,
        mimeType: ticket.mimeType,
        size: metadata.size,
        category: ticket.category,
        storageProvider: "google_drive",
      })
    );
  } catch (error: unknown) {
    return withAuthCookies(handleApiError(error, "Google Drive Resumable Complete Error"));
  }
}
