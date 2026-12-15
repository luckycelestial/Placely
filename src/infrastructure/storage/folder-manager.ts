import "server-only";
import { prisma } from "@/infrastructure/database/prisma";
import { getBatchRangeFromYear } from "@/shared/utils/batch-utils";
import {
  buildDriveListParams,
  getDriveClient,
  withDriveRetry,
} from "./google-drive.client";
import { getGoogleDriveConfig, type GoogleDriveConfig } from "./storage.config";
import type {
  DriveClientLike,
  DriveFolderCategoryName,
  StorageCategory,
} from "./storage.types";

const inFlightFolders = new Map<string, Promise<string>>();

/**
 * Sanitizes a Drive folder name to remove path separators, control characters, and unsafe dots.
 */
export function sanitizeFolderName(rawName: string, fallback = "Untitled"): string {
  const cleaned = (rawName || "")
    .replace(/[/\\:*?"<>|\x00-\x1f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned === "." || cleaned === "..") {
    return fallback;
  }
  return cleaned.slice(0, 120);
}

export function getBatchFolderLabel(graduationYear: number): string {
  const range = getBatchRangeFromYear(graduationYear);
  return `${range.startYear}-${range.endYear}`;
}

export function mapCategoryToFolderName(
  category: StorageCategory,
  documentType?: string
): DriveFolderCategoryName {
  if (category === "avatar") return "Profile";
  if (category === "resume") return "Resume";

  const docLower = (documentType || "").toLowerCase();
  if (docLower.includes("resume") || docLower.includes("cv")) return "Resume";
  if (
    docLower.includes("marksheet") ||
    docLower.includes("academic") ||
    docLower.includes("transcript") ||
    docLower.includes("grade") ||
    docLower.includes("diploma") ||
    docLower.includes("10th") ||
    docLower.includes("12th")
  ) {
    return "Academic Records";
  }
  if (docLower.includes("cert") || docLower.includes("award") || docLower.includes("badge")) {
    return "Certificates";
  }
  return "Placement Documents";
}

function escapeDriveQueryString(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

async function getOrCreateFolderCore(params: {
  parentFolderId: string;
  folderName: string;
  level: "institution" | "department" | "batch" | "student" | "category";
  scopeKey?: string;
  config: Pick<GoogleDriveConfig, "sharedDriveId">;
  drive: DriveClientLike;
}): Promise<string> {
  const safeName = sanitizeFolderName(params.folderName);
  const lockKey = `${params.parentFolderId}::${safeName}`;

  const existingPromise = inFlightFolders.get(lockKey);
  if (existingPromise) {
    return existingPromise;
  }

  const work = (async () => {
    // 1. Check PostgreSQL folder cache first
    const cached = await prisma.driveFolderCache.findUnique({
      where: {
        parentFolderId_folderName: {
          parentFolderId: params.parentFolderId,
          folderName: safeName,
        },
      },
      select: { driveFolderId: true },
    });
    if (cached?.driveFolderId) {
      return cached.driveFolderId;
    }

    // 2. Check Google Drive in case folder already exists outside cache
    const q = [
      `name = '${escapeDriveQueryString(safeName)}'`,
      `'${escapeDriveQueryString(params.parentFolderId)}' in parents`,
      `mimeType = 'application/vnd.google-apps.folder'`,
      `trashed = false`,
    ].join(" and ");

    const listRes = await withDriveRetry(() =>
      params.drive.files.list(
        buildDriveListParams(q, params.config, "files(id, name)")
      )
    );
    const existingDriveFolder = listRes.data.files?.[0];
    let folderId = typeof existingDriveFolder?.id === "string" ? existingDriveFolder.id : "";

    // 3. Create missing folder in Google Drive
    if (!folderId) {
      const created = await withDriveRetry(() =>
        params.drive.files.create({
          requestBody: {
            name: safeName,
            mimeType: "application/vnd.google-apps.folder",
            parents: [params.parentFolderId],
          },
          fields: "id, name",
          supportsAllDrives: true,
        })
      );
      folderId = String(created.data.id || "");
      if (!folderId) {
        throw new Error(`Google Drive did not return a folder ID when creating '${safeName}'.`);
      }
    }

    // 4. Persist folder ID in PostgreSQL cache (ignore duplicate race if another worker finished)
    await prisma.driveFolderCache.upsert({
      where: {
        parentFolderId_folderName: {
          parentFolderId: params.parentFolderId,
          folderName: safeName,
        },
      },
      update: {
        driveFolderId: folderId,
        level: params.level,
        scopeKey: params.scopeKey ?? null,
      },
      create: {
        parentFolderId: params.parentFolderId,
        folderName: safeName,
        driveFolderId: folderId,
        level: params.level,
        scopeKey: params.scopeKey ?? null,
      },
    });

    return folderId;
  })();

  inFlightFolders.set(lockKey, work);
  try {
    return await work;
  } finally {
    inFlightFolders.delete(lockKey);
  }
}

export async function resolveInstitutionName(defaultName: string): Promise<string> {
  try {
    const setting = await prisma.setting.findUnique({
      where: { settingKey: "institution_name" },
      select: { settingValueJson: true },
    });
    if (typeof setting?.settingValueJson === "string" && setting.settingValueJson.trim()) {
      return setting.settingValueJson.trim();
    }
    const branding = await prisma.setting.findUnique({
      where: { settingKey: "branding" },
      select: { settingValueJson: true },
    });
    const brandObj = branding?.settingValueJson as Record<string, unknown> | null;
    if (brandObj && typeof brandObj.institutionName === "string" && brandObj.institutionName.trim()) {
      return brandObj.institutionName.trim();
    }
  } catch {
    // Fallback to configured default institution name
  }
  return defaultName;
}

export async function getOrCreateInstitutionFolder(
  institutionName?: string,
  driveOverride?: DriveClientLike,
  configOverride?: GoogleDriveConfig
): Promise<string> {
  const config = configOverride ?? getGoogleDriveConfig();
  const drive = getDriveClient(driveOverride);
  const name = institutionName || (await resolveInstitutionName(config.defaultInstitutionName));
  return getOrCreateFolderCore({
    parentFolderId: config.rootFolderId,
    folderName: name,
    level: "institution",
    scopeKey: `inst:${sanitizeFolderName(name)}`,
    config,
    drive,
  });
}

export async function getOrCreateBatchFolder(
  institutionFolderId: string,
  graduationYear: number,
  driveOverride?: DriveClientLike,
  configOverride?: GoogleDriveConfig
): Promise<string> {
  const config = configOverride ?? getGoogleDriveConfig();
  const drive = getDriveClient(driveOverride);
  const batchLabel = getBatchFolderLabel(graduationYear);
  return getOrCreateFolderCore({
    parentFolderId: institutionFolderId,
    folderName: batchLabel,
    level: "batch",
    scopeKey: `batch:${institutionFolderId}:${batchLabel}`,
    config,
    drive,
  });
}

export async function getOrCreateDepartmentFolder(
  batchFolderId: string,
  department: string,
  driveOverride?: DriveClientLike,
  configOverride?: GoogleDriveConfig
): Promise<string> {
  const config = configOverride ?? getGoogleDriveConfig();
  const drive = getDriveClient(driveOverride);
  const deptName = sanitizeFolderName(department, "GENERAL");
  return getOrCreateFolderCore({
    parentFolderId: batchFolderId,
    folderName: deptName,
    level: "department",
    scopeKey: `dept:${batchFolderId}:${deptName}`,
    config,
    drive,
  });
}

export async function getOrCreateStudentFolder(
  student: {
    id: string;
    name: string | null;
    registerNumber: string;
    driveFolderId?: string | null;
  },
  batchFolderId: string,
  driveOverride?: DriveClientLike,
  configOverride?: GoogleDriveConfig
): Promise<string> {
  const config = configOverride ?? getGoogleDriveConfig();
  const drive = getDriveClient(driveOverride);
  const expectedFolderName = sanitizeFolderName(
    `${student.name || "Student"} - ${student.registerNumber}`,
    student.registerNumber
  );

  // Reuse existing immutable student folder ID if already provisioned
  if (student.driveFolderId) {
    const cached = await prisma.driveFolderCache.findUnique({
      where: { driveFolderId: student.driveFolderId },
      select: { folderName: true, parentFolderId: true },
    });

    if (cached && cached.folderName !== expectedFolderName) {
      await withDriveRetry(() =>
        drive.files.update({
          fileId: student.driveFolderId!,
          requestBody: { name: expectedFolderName },
          supportsAllDrives: true,
        })
      );
      await prisma.driveFolderCache.update({
        where: { driveFolderId: student.driveFolderId },
        data: { folderName: expectedFolderName },
      });
    }
    return student.driveFolderId;
  }

  const folderId = await getOrCreateFolderCore({
    parentFolderId: batchFolderId,
    folderName: expectedFolderName,
    level: "student",
    scopeKey: `student:${student.id}`,
    config,
    drive,
  });

  await prisma.student.update({
    where: { id: student.id },
    data: { driveFolderId: folderId },
  });

  return folderId;
}

export async function getOrCreateCategoryFolder(
  studentFolderId: string,
  categoryName: DriveFolderCategoryName,
  driveOverride?: DriveClientLike,
  configOverride?: GoogleDriveConfig
): Promise<string> {
  const config = configOverride ?? getGoogleDriveConfig();
  const drive = getDriveClient(driveOverride);
  return getOrCreateFolderCore({
    parentFolderId: studentFolderId,
    folderName: categoryName,
    level: "category",
    scopeKey: `cat:${studentFolderId}:${categoryName}`,
    config,
    drive,
  });
}

/**
 * Resolves the full lazy folder hierarchy for an authoritative DB student record:
 * Root / Institution / Batch (Year) / Department / Student / Category
 */
export async function resolveStudentCategoryFolder(params: {
  studentId: string;
  category: StorageCategory;
  documentType?: string;
  driveOverride?: DriveClientLike;
  configOverride?: GoogleDriveConfig;
}): Promise<{ studentFolderId: string; categoryFolderId: string; folderCategory: DriveFolderCategoryName }> {
  const student = await prisma.student.findUnique({
    where: { id: params.studentId },
    select: {
      id: true,
      name: true,
      registerNumber: true,
      department: true,
      year: true,
      driveFolderId: true,
    },
  });

  if (!student) {
    throw new Error(`Student record '${params.studentId}' not found.`);
  }

  const config = params.configOverride ?? getGoogleDriveConfig();
  const drive = getDriveClient(params.driveOverride);

  const instFolderId = await getOrCreateInstitutionFolder(undefined, drive, config);
  const batchFolderId = await getOrCreateBatchFolder(instFolderId, student.year, drive, config);
  const deptFolderId = await getOrCreateDepartmentFolder(batchFolderId, student.department, drive, config);
  const studentFolderId = await getOrCreateStudentFolder(student, deptFolderId, drive, config);

  const folderCategory = mapCategoryToFolderName(params.category, params.documentType);
  const categoryFolderId = await getOrCreateCategoryFolder(studentFolderId, folderCategory, drive, config);

  return { studentFolderId, categoryFolderId, folderCategory };
}

/**
 * Moves a student's existing Google Drive folder when they transfer department or batch,
 * preserving all uploaded documents and Drive file IDs.
 */
export async function moveStudentFolder(params: {
  studentId: string;
  targetDepartment: string;
  targetGraduationYear?: number;
  driveOverride?: DriveClientLike;
  configOverride?: GoogleDriveConfig;
}): Promise<{ moved: boolean; studentFolderId: string | null; targetBatchFolderId: string }> {
  const student = await prisma.student.findUnique({
    where: { id: params.studentId },
    select: { id: true, year: true, driveFolderId: true },
  });
  if (!student) {
    throw new Error(`Student '${params.studentId}' not found.`);
  }

  const config = params.configOverride ?? getGoogleDriveConfig();
  const drive = getDriveClient(params.driveOverride);
  const gradYear = params.targetGraduationYear ?? student.year;

  const instFolderId = await getOrCreateInstitutionFolder(undefined, drive, config);
  const targetBatchFolderId = await getOrCreateBatchFolder(instFolderId, gradYear, drive, config);
  const targetDeptFolderId = await getOrCreateDepartmentFolder(targetBatchFolderId, params.targetDepartment, drive, config);

  if (!student.driveFolderId) {
    return { moved: false, studentFolderId: null, targetBatchFolderId: targetDeptFolderId };
  }

  const metaRes = await withDriveRetry(() =>
    drive.files.get({
      fileId: student.driveFolderId!,
      fields: "id, parents",
      supportsAllDrives: true,
    })
  );
  const currentParents = ((metaRes.data as { parents?: string[] })?.parents || []).join(",");

  await withDriveRetry(() =>
    drive.files.update({
      fileId: student.driveFolderId!,
      addParents: targetDeptFolderId,
      removeParents: currentParents || undefined,
      fields: "id, parents",
      supportsAllDrives: true,
    })
  );

  await prisma.driveFolderCache.updateMany({
    where: { driveFolderId: student.driveFolderId },
    data: { parentFolderId: targetDeptFolderId },
  });

  return {
    moved: true,
    studentFolderId: student.driveFolderId,
    targetBatchFolderId: targetDeptFolderId,
  };
}
