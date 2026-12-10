import { prisma } from "@/infrastructure/database/prisma";
import { STORAGE_LIMITS, type StorageCategory } from "@/infrastructure/storage";
import { isPrivilegedStaffRole } from "@/modules/auth/server";

const SAFE_EXT_MAP: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export function isValidDriveFileIdFormat(fileId: string): boolean {
  if (!fileId) return false;
  if (fileId.includes("..") || fileId.includes("\\") || fileId.includes("/") || fileId.includes("\0")) {
    return false;
  }
  return /^[a-zA-Z0-9_-]{3,128}$/.test(fileId);
}

export function resolveAllowedMime(params: {
  category: StorageCategory;
  rawMime?: string;
  fileName: string;
}): string {
  const limits = STORAGE_LIMITS[params.category];
  const rawMime = params.rawMime || "application/octet-stream";
  const ext = params.fileName.split(".").pop()?.toLowerCase() || "";
  if ((limits.allowedMimeTypes as readonly string[]).includes(rawMime)) {
    return rawMime;
  }
  if (ext && SAFE_EXT_MAP[ext] && (limits.allowedMimeTypes as readonly string[]).includes(SAFE_EXT_MAP[ext])) {
    return SAFE_EXT_MAP[ext];
  }
  return "";
}

export async function verifyFileAccessAndOwnership(params: {
  fileId: string;
  userId: string;
  role: string;
  studentId?: string;
}): Promise<{ allowed: boolean; studentId: string | null; isVerified?: boolean }> {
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
      return { allowed: true, studentId: null };
    }
    return { allowed: userAvatar.id === userId, studentId: null };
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

  return { allowed: false, studentId: null };
}
