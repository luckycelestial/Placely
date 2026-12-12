import fs from "node:fs";
import { execSync } from "node:child_process";
import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";
import {
  createBackupStorageClient,
  decryptArchiveFile,
  encryptArchiveFile,
} from "./backup-lib";

dotenv.config({ path: ".env.local", quiet: true });
dotenv.config({ path: ".env", quiet: true });

function parseArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return undefined;
}

function assertRestoreTargetSafe(urlStr: string) {
  const parsed = new URL(urlStr);
  const isLocal = parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  if (!isLocal && process.env.ALLOW_NON_LOCAL_RESTORE !== "YES_I_CONFIRM_NON_LOCAL_RESTORE") {
    throw new Error(
      `DR Safety Guard: Refusing to restore into non-local host '${parsed.hostname}' without ALLOW_NON_LOCAL_RESTORE=YES_I_CONFIRM_NON_LOCAL_RESTORE.`
    );
  }
}

interface ExpectedCounts {
  students?: number;
  applications?: number;
  offers?: number;
  drives?: number;
  documents?: number;
}

async function main() {
  const remoteKey = parseArg("--key") || process.env.RESTORE_BACKUP_KEY;
  const targetUrlStr = process.env.RESTORE_TARGET_URL || process.env.DIRECT_URL || process.env.DATABASE_URL || "";
  if (!targetUrlStr) throw new Error("DIRECT_URL, DATABASE_URL, or RESTORE_TARGET_URL must be set.");
  assertRestoreTargetSafe(targetUrlStr);

  const expectedCountsRaw = process.env.EXPECTED_COUNTS_JSON;
  const expectedCountsOverride: ExpectedCounts | null = expectedCountsRaw
    ? (JSON.parse(expectedCountsRaw) as ExpectedCounts)
    : null;

  const targetUrl = new URL(targetUrlStr);
  const adminUrl = new URL(targetUrlStr);
  adminUrl.pathname = "/postgres";
  const drillDbName = process.env.DRILL_DB_NAME || "placely_dr_drill";
  if (!/^[a-zA-Z0-9_]+$/.test(drillDbName)) {
    throw new Error(`Invalid DRILL_DB_NAME: '${drillDbName}'`);
  }
  const drillUrl = new URL(targetUrlStr);
  drillUrl.pathname = `/${drillDbName}`;

  const stamp = Date.now();
  const rawDumpFile = `/tmp/placely_dr_raw_${stamp}.dump`;
  const encDumpFile = `/tmp/placely_dr_enc_${stamp}.dump.enc`;
  const restoredPlainFile = `/tmp/placely_dr_dec_${stamp}.dump`;
  const adminPrisma = new PrismaClient({ datasources: { db: { url: adminUrl.toString() } } });
  const sourcePrisma = new PrismaClient({ datasources: { db: { url: targetUrl.toString() } } });

  try {
    let dumpBytes = 0;
    let encryptedBytes = 0;
    let dumpDurationMs = 0;
    let sha256 = "";

    const [srcStudents, srcApps, srcOffers, srcDrives, srcDocs] = await Promise.all([
      sourcePrisma.student.count(),
      sourcePrisma.application.count(),
      sourcePrisma.offer.count(),
      sourcePrisma.jobDrive.count(),
      sourcePrisma.studentDocument.count(),
    ]);

    if (remoteKey) {
      const encryptionKey = process.env.BACKUP_ENCRYPTION_KEY || "";
      if (!encryptionKey) throw new Error("BACKUP_ENCRYPTION_KEY is required to decrypt off-VM backup.");
      const { client } = createBackupStorageClient(process.env);
      const [encBuf, shaBuf] = await Promise.all([
        client.getObject(remoteKey),
        client.getObject(`${remoteKey}.sha256`),
      ]);
      const expectedSha = shaBuf.toString("utf8").trim().split(/\s+/)[0] || "";
      if (!expectedSha || expectedSha.length !== 64) {
        throw new Error(`Invalid or missing SHA-256 sidecar for ${remoteKey}.`);
      }
      fs.writeFileSync(encDumpFile, encBuf, { mode: 0o600 });
      encryptedBytes = encBuf.length;
      const dec = decryptArchiveFile(encDumpFile, restoredPlainFile, encryptionKey, expectedSha);
      dumpBytes = dec.decryptedBytes;
      sha256 = dec.actualSha256;
    } else {
      const tDumpStart = performance.now();
      execSync(
        `pg_dump "${targetUrl.toString()}" --schema=auth --schema=public --format=custom --no-owner --no-acl -f "${rawDumpFile}"`,
        { stdio: "pipe" }
      );
      dumpDurationMs = Number((performance.now() - tDumpStart).toFixed(2));
      dumpBytes = fs.statSync(rawDumpFile).size;

      const testKey = process.env.BACKUP_ENCRYPTION_KEY || "local-drill-ephemeral-key-32bytes!";
      const enc = encryptArchiveFile(rawDumpFile, encDumpFile, testKey);
      encryptedBytes = enc.encryptedBytes;
      sha256 = enc.sha256;
      decryptArchiveFile(encDumpFile, restoredPlainFile, testKey, sha256);
    }

    await adminPrisma.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${drillDbName}"`);
    await adminPrisma.$executeRawUnsafe(`CREATE DATABASE "${drillDbName}"`);

    const drillPrisma = new PrismaClient({ datasources: { db: { url: drillUrl.toString() } } });
    try {
      // Remove the empty default public schema so pg_restore creates public cleanly without errors
      if (process.env.DRILL_KEEP_PUBLIC_SCHEMA !== "1") {
        await drillPrisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS public CASCADE`);
      }

      // Ensure Supabase-standard extensions required by schema-scoped pg_dump restores exist in the disposable DB
      await drillPrisma.$executeRawUnsafe(`CREATE SCHEMA IF NOT EXISTS extensions`);
      await drillPrisma.$executeRawUnsafe(`CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions`);

      const tRestoreStart = performance.now();
      execSync(
        `pg_restore --exit-on-error -d "${drillUrl.toString()}" --no-owner --no-acl "${restoredPlainFile}"`,
        { stdio: "pipe" }
      );
      const restoreDurationMs = Number((performance.now() - tRestoreStart).toFixed(2));

      const [dstStudents, dstApps, dstOffers, dstDrives, dstDocs, fkCount, fnRows, migrationRows] =
        await Promise.all([
          drillPrisma.student.count(),
          drillPrisma.application.count(),
          drillPrisma.offer.count(),
          drillPrisma.jobDrive.count(),
          drillPrisma.studentDocument.count(),
          drillPrisma.$queryRaw<Array<{ cnt: number }>>`
            SELECT count(*)::int AS cnt FROM information_schema.table_constraints
            WHERE constraint_schema = 'public' AND constraint_type = 'FOREIGN KEY'
          `,
          drillPrisma.$queryRaw<Array<{ proname: string }>>`
            SELECT proname FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname = 'is_admin'
          `,
          drillPrisma.$queryRaw<Array<{ cnt: number }>>`
            SELECT count(*)::int AS cnt FROM public._prisma_migrations
          `,
        ]);

      let anonBlocked = false;
      try {
        const rows = await drillPrisma.$transaction(async (tx) => {
          await tx.$executeRawUnsafe("SET LOCAL ROLE anon");
          return tx.$queryRawUnsafe<Array<unknown>>("SELECT * FROM public.students LIMIT 1");
        });
        anonBlocked = rows.length === 0;
      } catch {
        anonBlocked = true;
      }

      const actualCounts = {
        students: dstStudents,
        applications: dstApps,
        offers: dstOffers,
        drives: dstDrives,
        documents: dstDocs,
      };

      let countsMatch: boolean | null = null;
      if (expectedCountsOverride) {
        countsMatch =
          (expectedCountsOverride.students === undefined || expectedCountsOverride.students === dstStudents) &&
          (expectedCountsOverride.applications === undefined ||
            expectedCountsOverride.applications === dstApps) &&
          (expectedCountsOverride.offers === undefined || expectedCountsOverride.offers === dstOffers) &&
          (expectedCountsOverride.drives === undefined || expectedCountsOverride.drives === dstDrives) &&
          (expectedCountsOverride.documents === undefined || expectedCountsOverride.documents === dstDocs);
      } else if (!remoteKey) {
        countsMatch =
          srcStudents === dstStudents &&
          srcApps === dstApps &&
          srcOffers === dstOffers &&
          srcDrives === dstDrives &&
          srcDocs === dstDocs;
      }

      const foreignKeysRestored = fkCount[0]?.cnt ?? 0;
      const isAdminFunctionRestored = fnRows.length > 0;
      const migrationsRestored = migrationRows[0]?.cnt ?? 0;

      if (countsMatch === false) {
        throw new Error(`Restore verification failed: row counts mismatch (${JSON.stringify(actualCounts)}).`);
      }
      if (foreignKeysRestored <= 0 || !isAdminFunctionRestored || !anonBlocked || migrationsRestored <= 0) {
        throw new Error(
          `Restore verification failed: fk=${foreignKeysRestored}, isAdmin=${isAdminFunctionRestored}, anonBlocked=${anonBlocked}, migrations=${migrationsRestored}`
        );
      }

      console.log(
        JSON.stringify(
          {
            status: "SUCCESS",
            mode: remoteKey ? "off-vm-s3" : "local-encrypted-roundtrip",
            dumpBytes,
            encryptedBytes,
            sha256Prefix: sha256.slice(0, 12),
            dumpDurationMs,
            restoreDurationMs,
            countsMatch,
            counts: actualCounts,
            foreignKeysRestored,
            migrationsRestored,
            isAdminFunctionRestored,
            anonRlsBlocked: anonBlocked,
          },
          null,
          2
        )
      );
    } finally {
      await drillPrisma.$disconnect();
    }
  } finally {
    for (const f of [rawDumpFile, encDumpFile, restoredPlainFile]) {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
    await adminPrisma.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${drillDbName}"`);
    await adminPrisma.$disconnect();
    await sourcePrisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
