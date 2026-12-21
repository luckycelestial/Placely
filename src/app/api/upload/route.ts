import { Readable } from "node:stream";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/infrastructure/database/prisma";
import {
  STORAGE_LIMITS,
  validateFileSignature,
  uploadStudentFile,
  replaceStudentFile,
  downloadStudentFile,
  deleteStudentFile,
  type StorageCategory,
} from "@/infrastructure/storage";
import {
  applyAuthCookiesToResponse,
  isPrivilegedStaffRole,
  resolveRequestAuth,
  type ResolvedRequestAuth,
} from "@/modules/auth/server";
import { handleApiError } from "@/shared/errors/api-error";
import { assertRequiredStudentConsent } from "@/modules/compliance/server";
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from "@/shared/security/rate-limit";

export const runtime = "nodejs";

const SAFE_EXT_MAP: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

function isValidDriveFileIdFormat(fileId: string): boolean {
  if (!fileId) return false;
  if (fileId.includes("..") || fileId.includes("\\") || fileId.includes("/") || fileId.includes("\0")) {
    return false;
  }
  return /^[a-zA-Z0-9_-]{3,128}$/.test(fileId);
}

function sanitizeHeaderFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_");
}

async function verifyFileAccessAndOwnership(params: {
  fileId: string;
  userId: string;
  role: string;
  studentId?: string;
}): Promise<{ allowed: boolean; studentId: string | null; isVerified?: boolean; isAvatar?: boolean }> {
  const { fileId, userId, role, studentId } = params;

  const doc = await prisma.studentDocument.findFirst({
    where: {
      OR: [{ driveFileId: fileId }, { storagePath: fileId }],
    },
    select: { id: true, studentId: true, verificationStatus: true },
  });

  if (doc) {
    const isVerified = doc.verificationStatus === "verified";
    if (isPrivilegedStaffRole(role as "admin" | "staff" | "student" | "guest")) {
      return { allowed: true, studentId: doc.studentId, isVerified };
    }
    return {
      allowed: Boolean(studentId && doc.studentId === studentId),
      studentId: doc.studentId,
      isVerified,
    };
  }

  // Check avatar or profile resume references stored in DB
  const urlMatch = `/api/upload?fileId=${fileId}`;
  const [userAvatar, profileResume] = await Promise.all([
    prisma.user.findFirst({
      where: { avatarUrl: { contains: fileId } },
      select: { id: true },
    }),
    prisma.studentProfile.findFirst({
      where: {
        OR: [{ resumeUrl: urlMatch }, { resumeUrl: { contains: fileId } }],
      },
      select: { studentId: true },
    }),
  ]);

  if (userAvatar) {
    if (isPrivilegedStaffRole(role as "admin" | "staff" | "student" | "guest")) {
      return { allowed: true, studentId: null, isAvatar: true };
    }
    return { allowed: userAvatar.id === userId, studentId: null, isAvatar: true };
  }

  if (profileResume) {
    if (isPrivilegedStaffRole(role as "admin" | "staff" | "student" | "guest")) {
      return { allowed: true, studentId: profileResume.studentId };
    }
    return {
      allowed: Boolean(studentId && profileResume.studentId === studentId),
      studentId: profileResume.studentId,
    };
  }

  // Never allow probing arbitrary unreferenced Drive file IDs
  return { allowed: false, studentId: null };
}

export async function POST(req: NextRequest) {
  let authResult: ResolvedRequestAuth | null = null;
  const withAuthCookies = (res: NextResponse): NextResponse =>
    authResult ? applyAuthCookiesToResponse(res, authResult) : res;
  try {
    const rl = checkRateLimit({ key: `upload-post:${getClientIp(req)}`, limit: 30, windowMs: 60_000 });
    if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds);

    authResult = await resolveRequestAuth(req);
    const { authUser } = authResult;
    if (!authUser) {
      return withAuthCookies(NextResponse.json(
        { error: "Unauthorized: Authentication required to upload files." },
        { status: 401 }
      ));
    }

    if (authUser.role === "student") {
      try {
        await assertRequiredStudentConsent(authUser.id);
      } catch {
        return withAuthCookies(NextResponse.json(
          { error: "Active Privacy Policy and Terms of Service consent is required before uploading files." },
          { status: 403 }
        ));
      }
    }

    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const categoryRaw = (formData.get("category") as string) || "document";
    const documentType = (formData.get("documentType") as string) || (formData.get("docTitle") as string) || "";
    const requestedStudentId = (formData.get("studentId") as string) || "";
    const replaceFileId = (formData.get("replaceFileId") as string) || "";

    if (!file) {
      return withAuthCookies(NextResponse.json({ error: "No file provided" }, { status: 400 }));
    }

    // Never trust frontend studentId for non-staff callers
    let targetStudentId = authUser.studentId || "";
    if (isPrivilegedStaffRole(authUser.role) && requestedStudentId) {
      targetStudentId = requestedStudentId;
    }

    if (!targetStudentId) {
      return withAuthCookies(NextResponse.json(
        { error: "Forbidden: Student profile is required for document uploads." },
        { status: 403 }
      ));
    }

    const category = (categoryRaw in STORAGE_LIMITS ? categoryRaw : "document") as StorageCategory;
    const limits = STORAGE_LIMITS[category];

    if (file.size > limits.maxBytes) {
      const maxMb = Math.round(limits.maxBytes / (1024 * 1024));
      return withAuthCookies(NextResponse.json(
        {
          error: `File size exceeds the allowed limit for ${category}. Maximum allowed is ${maxMb}MB.`,
          maxBytes: limits.maxBytes,
          fileSize: file.size,
        },
        { status: 413 }
      ));
    }

    const rawMime = file.type || "application/octet-stream";
    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    const resolvedMime =
      (limits.allowedMimeTypes as readonly string[]).includes(rawMime)
        ? rawMime
        : ext && SAFE_EXT_MAP[ext] && (limits.allowedMimeTypes as readonly string[]).includes(SAFE_EXT_MAP[ext])
          ? SAFE_EXT_MAP[ext]
          : "";

    if (!resolvedMime) {
      return withAuthCookies(NextResponse.json(
        {
          error: `Invalid file type. Allowed formats for ${category}: ${limits.label}`,
          allowedTypes: limits.allowedMimeTypes,
          receivedType: rawMime,
        },
        { status: 415 }
      ));
    }

    const buffer = Buffer.from(await file.arrayBuffer());

    // Validate actual file signature (magic bytes) to block spoofed extensions
    if (!validateFileSignature(buffer, resolvedMime)) {
      return withAuthCookies(NextResponse.json(
        { error: "File content does not match its declared file type." },
        { status: 415 }
      ));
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
        return withAuthCookies(NextResponse.json(
          { error: "Forbidden: You do not have permission to replace this file." },
          { status: 403 }
        ));
      }
      if (ownership.isVerified && !isPrivilegedStaffRole(authUser.role)) {
        return withAuthCookies(NextResponse.json(
          { error: "Forbidden: Verified documents cannot be replaced by students." },
          { status: 403 }
        ));
      }
    }

    const uploaded = replaceFileId
      ? await replaceStudentFile({
          oldDriveFileId: replaceFileId,
          studentId: targetStudentId,
          category,
          documentType,
          originalFilename: file.name,
          mimeType: resolvedMime,
          buffer,
        })
      : await uploadStudentFile({
          studentId: targetStudentId,
          category,
          documentType,
          originalFilename: file.name,
          mimeType: resolvedMime,
          buffer,
        });

    await prisma.auditLog.create({
      data: {
        actorUserId: authUser.id,
        entityType: "student_document",
        entityId: targetStudentId,
        action: replaceFileId ? "storage_replace" : "storage_upload",
        newDataJson: {
          driveFileId: uploaded.driveFileId,
          parentFolderId: uploaded.parentFolderId,
          category: uploaded.category,
          folderCategory: uploaded.folderCategory,
          fileSize: uploaded.fileSize,
          mimeType: uploaded.mimeType,
        },
      },
    });

    const downloadUrl = `/api/upload?fileId=${encodeURIComponent(uploaded.driveFileId)}`;

    return withAuthCookies(NextResponse.json({
      success: true,
      url: downloadUrl,
      key: uploaded.driveFileId,
      driveFileId: uploaded.driveFileId,
      parentFolderId: uploaded.parentFolderId,
      studentFolderId: uploaded.studentFolderId,
      filename: uploaded.originalFilename,
      mimeType: uploaded.mimeType,
      size: uploaded.fileSize,
      category: uploaded.category,
      storageProvider: "google_drive",
    }));
  } catch (error: unknown) {
    return withAuthCookies(handleApiError(error, "Google Drive Upload Error"));
  }
}

export async function GET(req: NextRequest) {
  let authResult: ResolvedRequestAuth | null = null;
  const withAuthCookies = (res: NextResponse): NextResponse =>
    authResult ? applyAuthCookiesToResponse(res, authResult) : res;
  try {
    const rl = checkRateLimit({ key: `upload-get:${getClientIp(req)}`, limit: 120, windowMs: 60_000 });
    if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds);

    authResult = await resolveRequestAuth(req);
    const { authUser } = authResult;
    if (!authUser) {
      return withAuthCookies(NextResponse.json(
        { error: "Unauthorized: Authentication required." },
        { status: 401 }
      ));
    }

    const { searchParams } = new URL(req.url);
    const fileId = (searchParams.get("fileId") || searchParams.get("key") || "").trim();
    const asAttachment = searchParams.get("download") === "1";

    if (!fileId) {
      return withAuthCookies(NextResponse.json({ error: "Missing file identifier." }, { status: 400 }));
    }

    if (!isValidDriveFileIdFormat(fileId)) {
      return withAuthCookies(NextResponse.json({ error: "Invalid file identifier format." }, { status: 400 }));
    }

    const access = await verifyFileAccessAndOwnership({
      fileId,
      userId: authUser.id,
      role: authUser.role,
      studentId: authUser.studentId,
    });

    if (!access.allowed) {
      return withAuthCookies(NextResponse.json(
        { error: "Forbidden: You do not have permission to access this document." },
        { status: 403 }
      ));
    }

    const etag = `"${fileId}"`;
    const isCacheableInline = !asAttachment && access.isAvatar;
    if (isCacheableInline && req.headers.get("if-none-match") === etag) {
      return withAuthCookies(
        new NextResponse(null, {
          status: 304,
          headers: {
            "Cache-Control": "private, max-age=31536000, immutable",
            ETag: etag,
            "X-Content-Type-Options": "nosniff",
          },
        })
      );
    }

    const { stream, metadata } = await downloadStudentFile(fileId);
    const webStream = Readable.toWeb(stream) as ReadableStream<Uint8Array>;
    const disposition = asAttachment ? "attachment" : "inline";
    const safeName = sanitizeHeaderFilename(metadata.name || "document");
    const isImageInline = !asAttachment && (access.isAvatar || metadata.mimeType?.startsWith("image/"));

    return withAuthCookies(new NextResponse(webStream, {
      status: 200,
      headers: {
        "Content-Type": metadata.mimeType || "application/octet-stream",
        "Content-Disposition": `${disposition}; filename="${safeName}"`,
        "Cache-Control": isImageInline
          ? "private, max-age=31536000, immutable"
          : "private, no-store, max-age=0",
        ...(isImageInline ? { ETag: etag } : {}),
        "X-Content-Type-Options": "nosniff",
      },
    }));
  } catch (error: unknown) {
    return withAuthCookies(handleApiError(error, "Google Drive Download Error"));
  }
}

export async function DELETE(req: NextRequest) {
  let authResult: ResolvedRequestAuth | null = null;
  const withAuthCookies = (res: NextResponse): NextResponse =>
    authResult ? applyAuthCookiesToResponse(res, authResult) : res;
  try {
    const rl = checkRateLimit({ key: `upload-del:${getClientIp(req)}`, limit: 30, windowMs: 60_000 });
    if (!rl.allowed) return rateLimitExceededResponse(rl.retryAfterSeconds);

    authResult = await resolveRequestAuth(req);
    const { authUser } = authResult;
    if (!authUser) {
      return withAuthCookies(NextResponse.json(
        { error: "Unauthorized: Authentication required." },
        { status: 401 }
      ));
    }

    const { searchParams } = new URL(req.url);
    const fileId = (searchParams.get("fileId") || searchParams.get("key") || "").trim();

    if (!fileId) {
      return withAuthCookies(NextResponse.json({ error: "Missing file identifier." }, { status: 400 }));
    }

    if (!isValidDriveFileIdFormat(fileId)) {
      return withAuthCookies(NextResponse.json({ error: "Invalid file identifier format." }, { status: 400 }));
    }

    const access = await verifyFileAccessAndOwnership({
      fileId,
      userId: authUser.id,
      role: authUser.role,
      studentId: authUser.studentId,
    });

    if (!access.allowed) {
      return withAuthCookies(NextResponse.json(
        { error: "Forbidden: You do not have permission to delete this file." },
        { status: 403 }
      ));
    }
    if (access.isVerified && !isPrivilegedStaffRole(authUser.role)) {
      return withAuthCookies(NextResponse.json(
        { error: "Forbidden: Verified documents cannot be deleted by students." },
        { status: 403 }
      ));
    }

    await deleteStudentFile(fileId);

    await prisma.auditLog.create({
      data: {
        actorUserId: authUser.id,
        entityType: "student_document",
        entityId: access.studentId || authUser.id,
        action: "storage_delete",
        newDataJson: { driveFileId: fileId },
      },
    });

    return withAuthCookies(NextResponse.json({ success: true, key: fileId, driveFileId: fileId }));
  } catch (error: unknown) {
    return withAuthCookies(handleApiError(error, "Google Drive Delete Error"));
  }
}
