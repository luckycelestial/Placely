import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  STORAGE_LIMITS,
  createResumableUploadSession,
  signUploadTicket,
  type StorageCategory,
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
import { isValidDriveFileIdFormat, resolveAllowedMime, verifyFileAccessAndOwnership } from "../_shared";

export const runtime = "nodejs";

const initUploadSchema = z.object({
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().max(150).optional().default(""),
  fileSize: z.number().int().positive(),
  category: z.enum(["avatar", "resume", "document"]).optional().default("document"),
  documentType: z.string().trim().max(120).optional().default(""),
  studentId: z.string().uuid().optional(),
  replaceFileId: z.string().trim().max(128).optional().default(""),
});

export async function POST(req: NextRequest) {
  let authResult: ResolvedRequestAuth | null = null;
  const withAuthCookies = (res: NextResponse): NextResponse =>
    authResult ? applyAuthCookiesToResponse(res, authResult) : res;

  try {
    const rl = checkRateLimit({ key: `upload-init:${getClientIp(req)}`, limit: 30, windowMs: 60_000 });
    if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds);

    authResult = await resolveRequestAuth(req);
    const { authUser } = authResult;
    if (!authUser) {
      return withAuthCookies(
        NextResponse.json({ error: "Unauthorized: Authentication required to upload files." }, { status: 401 })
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
    const parsed = initUploadSchema.safeParse(rawBody);
    if (!parsed.success) {
      return withAuthCookies(
        NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Invalid upload initialization payload." },
          { status: 400 }
        )
      );
    }

    const { fileName, mimeType, fileSize, category, documentType, studentId: requestedStudentId, replaceFileId } =
      parsed.data;

    let targetStudentId = authUser.studentId || "";
    if (isPrivilegedStaffRole(authUser.role) && requestedStudentId) {
      targetStudentId = requestedStudentId;
    }

    if (!targetStudentId) {
      return withAuthCookies(
        NextResponse.json(
          { error: "Forbidden: Student profile is required for document uploads." },
          { status: 403 }
        )
      );
    }

    const limits = STORAGE_LIMITS[category as StorageCategory];
    if (fileSize > limits.maxBytes) {
      const maxMb = Math.round(limits.maxBytes / (1024 * 1024));
      return withAuthCookies(
        NextResponse.json(
          {
            error: `File size exceeds the allowed limit for ${category}. Maximum allowed is ${maxMb}MB.`,
            maxBytes: limits.maxBytes,
            fileSize,
          },
          { status: 413 }
        )
      );
    }

    const resolvedMime = resolveAllowedMime({
      category: category as StorageCategory,
      rawMime: mimeType,
      fileName,
    });
    if (!resolvedMime) {
      return withAuthCookies(
        NextResponse.json(
          {
            error: `Invalid file type. Allowed formats for ${category}: ${limits.label}`,
            allowedTypes: limits.allowedMimeTypes,
            receivedType: mimeType || "application/octet-stream",
          },
          { status: 415 }
        )
      );
    }

    if (replaceFileId) {
      if (!isValidDriveFileIdFormat(replaceFileId)) {
        return withAuthCookies(NextResponse.json({ error: "Invalid replacement file ID." }, { status: 400 }));
      }
      const ownership = await verifyFileAccessAndOwnership({
        fileId: replaceFileId,
        userId: authUser.id,
        role: authUser.role,
        studentId: authUser.studentId,
      });
      if (!ownership.allowed) {
        return withAuthCookies(
          NextResponse.json({ error: "Forbidden: You do not have permission to replace this file." }, { status: 403 })
        );
      }
      if (ownership.isVerified && !isPrivilegedStaffRole(authUser.role)) {
        return withAuthCookies(
          NextResponse.json({ error: "Forbidden: Verified documents cannot be replaced by students." }, { status: 403 })
        );
      }
    }

    const session = await createResumableUploadSession({
      studentId: targetStudentId,
      category: category as StorageCategory,
      documentType,
      originalFilename: fileName,
      mimeType: resolvedMime,
      fileSize,
      origin: req.headers.get("origin") || undefined,
    });

    const ticket = signUploadTicket({
      userId: authUser.id,
      studentId: targetStudentId,
      category: category as StorageCategory,
      folderCategory: session.folderCategory,
      studentFolderId: session.studentFolderId,
      parentFolderId: session.parentFolderId,
      fileName: session.safeFilename,
      mimeType: resolvedMime,
      maxBytes: limits.maxBytes,
      expectedSize: fileSize,
      replaceFileId: replaceFileId || undefined,
    });

    return withAuthCookies(
      NextResponse.json({
        success: true,
        uploadUrl: session.uploadUrl,
        ticket,
      })
    );
  } catch (error: unknown) {
    return withAuthCookies(handleApiError(error, "Google Drive Resumable Init Error"));
  }
}
