import "dotenv/config";
import { prisma } from "../src/infrastructure/database/prisma";
import { getFileMetadata } from "../src/infrastructure/storage";

/**
 * Reconciliation script to detect missing Google Drive files and inconsistent
 * metadata between PostgreSQL (`student_documents`) and Google Drive.
 *
 * Run with:
 *   npx tsx --conditions=react-server scripts/reconcile-drive-storage.ts
 */
async function main() {
  const docs = await prisma.studentDocument.findMany({
    where: { storageProvider: "google_drive" },
    select: {
      id: true,
      studentId: true,
      title: true,
      driveFileId: true,
      fileSize: true,
      parentFolderId: true,
    },
  });

  let okCount = 0;
  let missingCount = 0;
  let mismatchCount = 0;

  for (const doc of docs) {
    if (!doc.driveFileId) {
      missingCount += 1;
      console.warn(`[MISSING_ID] Document ${doc.id} (${doc.title}) has storageProvider='google_drive' but no driveFileId.`);
      continue;
    }

    try {
      const meta = await getFileMetadata(doc.driveFileId);
      if (meta.trashed) {
        missingCount += 1;
        console.warn(`[TRASHED] Document ${doc.id} (${doc.driveFileId}) is trashed in Google Drive.`);
      } else if (doc.fileSize && meta.size && doc.fileSize !== meta.size) {
        mismatchCount += 1;
        console.warn(`[SIZE_MISMATCH] Document ${doc.id}: DB=${doc.fileSize} bytes vs Drive=${meta.size} bytes.`);
      } else {
        okCount += 1;
      }
    } catch (err: unknown) {
      missingCount += 1;
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[ERROR] Document ${doc.id} (${doc.driveFileId}): ${msg}`);
    }
  }

  console.log(
    JSON.stringify({
      totalChecked: docs.length,
      ok: okCount,
      missingOrTrashed: missingCount,
      sizeMismatches: mismatchCount,
    })
  );
}

main()
  .catch((err) => {
    console.error("Reconciliation failed:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
