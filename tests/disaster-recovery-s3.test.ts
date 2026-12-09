import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local", quiet: true });
dotenv.config({ path: ".env", quiet: true });

import {
  S3BackupClient,
  decryptArchiveFile,
  encryptArchiveFile,
  pruneRemoteBackups,
} from "../scripts/backup-lib";

function runAsync(
  cmd: string,
  args: string[],
  env: NodeJS.ProcessEnv
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      stdout += String(d);
    });
    child.stderr.on("data", (d) => {
      stderr += String(d);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

function startLocalS3Server() {
  const store = new Map<string, Buffer>();
  let failNextPut = false;
  let headSizeMismatch = false;
  let listPageSize = 1000;
  let listMode: "normal" | "missing_token" | "repeated_token" = "normal";

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const pathname = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    const parts = pathname.split("/");
    const bucket = parts[0] || "";
    const key = parts.slice(1).join("/");

    if (req.method === "GET" && !key && url.searchParams.get("list-type") === "2") {
      const prefix = url.searchParams.get("prefix") || "";
      const tokenStr = url.searchParams.get("continuation-token") || "0";
      const startIdx = Number(tokenStr) || 0;

      const allMatching = Array.from(store.entries())
        .filter(([k]) => k.startsWith(`${bucket}/${prefix}`))
        .sort(([a], [b]) => a.localeCompare(b));

      const page = allMatching.slice(startIdx, startIdx + listPageSize);
      const nextIdx = startIdx + listPageSize;
      const isTruncated = nextIdx < allMatching.length || listMode !== "normal";

      const items = page
        .map(([k, buf]) => {
          const objKey = k.slice(bucket.length + 1);
          return `<Contents><Key>${objKey}</Key><Size>${buf.length}</Size><LastModified>${new Date().toISOString()}</LastModified></Contents>`;
        })
        .join("");

      let tokenXml = "";
      if (listMode === "missing_token") {
        tokenXml = "";
      } else if (listMode === "repeated_token") {
        tokenXml = `<NextContinuationToken>stuck-token</NextContinuationToken>`;
      } else if (nextIdx < allMatching.length) {
        tokenXml = `<NextContinuationToken>${nextIdx}</NextContinuationToken>`;
      }

      res.writeHead(200, { "Content-Type": "application/xml" });
      res.end(
        `<ListBucketResult><IsTruncated>${isTruncated ? "true" : "false"}</IsTruncated>${tokenXml}${items}</ListBucketResult>`
      );
      return;
    }

    const fullKey = `${bucket}/${key}`;
    if (req.method === "PUT") {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      if (failNextPut) {
        failNextPut = false;
        res.writeHead(500);
        res.end("Simulated S3 outage");
        return;
      }
      store.set(fullKey, Buffer.concat(chunks));
      res.writeHead(200);
      res.end();
      return;
    }

    if (req.method === "HEAD") {
      const buf = store.get(fullKey);
      if (!buf) {
        res.writeHead(404);
        res.end();
        return;
      }
      const reportedLen = headSizeMismatch ? buf.length + 123 : buf.length;
      headSizeMismatch = false;
      res.writeHead(200, { "Content-Length": String(reportedLen) });
      res.end();
      return;
    }

    if (req.method === "GET") {
      const buf = store.get(fullKey);
      if (!buf) {
        res.writeHead(404);
        res.end("Not Found");
        return;
      }
      res.writeHead(200, { "Content-Length": String(buf.length) });
      res.end(buf);
      return;
    }

    if (req.method === "DELETE") {
      store.delete(fullKey);
      res.writeHead(204);
      res.end();
      return;
    }

    res.writeHead(405);
    res.end();
  });

  return {
    server,
    store,
    setFailNextPut: (v: boolean) => {
      failNextPut = v;
    },
    setHeadSizeMismatch: (v: boolean) => {
      headSizeMismatch = v;
    },
    setListPageSize: (n: number) => {
      listPageSize = n;
    },
    setListMode: (m: "normal" | "missing_token" | "repeated_token") => {
      listMode = m;
    },
    start: () =>
      new Promise<string>((resolve) => {
        server.listen(0, "127.0.0.1", () => {
          const addr = server.address() as { port: number };
          resolve(`http://127.0.0.1:${addr.port}`);
        });
      }),
    stop: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test("P2-D1 Encryption: AES-256-GCM round-trip, wrong key rejection, and checksum mismatch rejection", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "p2d1-enc-"));
  try {
    const plain = path.join(tmpDir, "sample.dump");
    const enc = path.join(tmpDir, "sample.dump.enc");
    const dec = path.join(tmpDir, "sample.dec.dump");
    const payload = Buffer.from("PLACELY_TEST_PG_DUMP_PAYLOAD_1234567890");
    fs.writeFileSync(plain, payload);

    const key = "correct-backup-encryption-key-32chars!";
    const { sha256 } = encryptArchiveFile(plain, enc, key);

    assert.throws(
      () => decryptArchiveFile(enc, dec, "wrong-encryption-key-32-characters!!", sha256),
      /incorrect encryption key|corrupted/i
    );

    assert.throws(
      () => decryptArchiveFile(enc, dec, key, "0".repeat(64)),
      /checksum mismatch/i
    );

    const res = decryptArchiveFile(enc, dec, key, sha256);
    assert.equal(res.decryptedBytes, payload.length);
    assert.deepEqual(fs.readFileSync(dec), payload);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("P2-D1 Off-VM Backup, Retention Safety, Failure Cleanup, Flock, and Disposable Restore Drill", async () => {
  const s3 = startLocalS3Server();
  const endpoint = await s3.start();
  const bucket = "placely-backups";
  const prefix = "placely-db-backups/";
  const encKey = "test-offvm-encryption-key-32-chars!!";
  const s3Secret = "test-s3-secret-key-never-logged";
  const lockFile = path.join(os.tmpdir(), `placely-test-${Date.now()}.lock`);

  const client = new S3BackupClient({
    endpoint,
    region: "auto",
    bucket,
    accessKeyId: "test-ak",
    secretAccessKey: s3Secret,
    prefix,
  });

  try {
    await client.putObject(`${prefix}unrelated-notes.txt`, Buffer.from("do-not-delete"));
    await client.putObject(`${prefix}placely_20250101_000001.dump.enc`, Buffer.from("old-1"));
    await client.putObject(`${prefix}placely_20250101_000001.dump.enc.sha256`, Buffer.from("old-1-sha"));
    await client.putObject(`${prefix}placely_20250102_000001.dump.enc`, Buffer.from("old-2"));
    await client.putObject(`${prefix}placely_20250102_000001.dump.enc.sha256`, Buffer.from("old-2-sha"));

    const backupEnv = {
      ...process.env,
      BACKUP_ENCRYPTION_KEY: encKey,
      BACKUP_S3_ENDPOINT: endpoint,
      BACKUP_S3_REGION: "auto",
      BACKUP_S3_BUCKET: bucket,
      BACKUP_S3_ACCESS_KEY_ID: "test-ak",
      BACKUP_S3_SECRET_ACCESS_KEY: s3Secret,
      BACKUP_S3_PREFIX: prefix,
      BACKUP_RETENTION_COUNT: "2",
      BACKUP_LOCK_FILE: lockFile,
    };

    // 1. Failed upload must fail clearly, NOT prune older backups
    s3.setFailNextPut(true);
    const failedRun = await runAsync("./scripts/backup-db.sh", [], backupEnv);
    assert.notEqual(failedRun.code, 0);
    assert.ok(s3.store.has(`${bucket}/${prefix}placely_20250101_000001.dump.enc`));

    // 2. HEAD size mismatch must fail clearly and NOT prune older backups
    s3.setHeadSizeMismatch(true);
    const headMismatchRun = await runAsync("./scripts/backup-db.sh", [], backupEnv);
    assert.notEqual(headMismatchRun.code, 0);
    assert.match(headMismatchRun.stderr, /size mismatch/i);
    assert.ok(s3.store.has(`${bucket}/${prefix}placely_20250101_000001.dump.enc`));

    // 3. pg_dump failure prevents encryption/upload
    const storeBeforeBadDump = s3.store.size;
    const badDumpRun = await runAsync("./scripts/backup-db.sh", [], {
      ...backupEnv,
      DIRECT_URL: "postgresql://bad:bad@127.0.0.1:59999/nonexistent",
    });
    assert.notEqual(badDumpRun.code, 0);
    assert.equal(s3.store.size, storeBeforeBadDump);

    // 4. Successful dump -> encrypt -> upload -> verify -> prune
    const okRun = await runAsync("./scripts/backup-db.sh", [], backupEnv);
    assert.equal(okRun.code, 0, `backup-db.sh failed: ${okRun.stderr}`);
    assert.equal(okRun.stdout.includes(encKey), false);
    assert.equal(okRun.stdout.includes(s3Secret), false);

    const parsed = JSON.parse(okRun.stdout.trim().split("\n").pop()!);
    assert.equal(parsed.status, "SUCCESS");
    assert.ok(s3.store.has(`${bucket}/${parsed.objectKey}`));
    assert.ok(s3.store.has(`${bucket}/${parsed.objectKey}.sha256`));
    assert.ok(s3.store.has(`${bucket}/${prefix}unrelated-notes.txt`));
    assert.equal(s3.store.has(`${bucket}/${prefix}placely_20250101_000001.dump.enc`), false);

    const uploadedBytes = s3.store.get(`${bucket}/${parsed.objectKey}`)!;
    assert.equal(uploadedBytes.subarray(0, 8).toString("ascii"), "PLCENC01");

    // 5. Overlapping backup prevention via flock
    const blocker = spawn("flock", ["-x", lockFile, "-c", "sleep 2"]);
    await new Promise((r) => setTimeout(r, 200));
    const overlapRun = await runAsync("./scripts/backup-db.sh", [], backupEnv);
    assert.notEqual(overlapRun.code, 0);
    assert.match(overlapRun.stderr, /already in progress/i);
    blocker.kill("SIGKILL");
    await new Promise((r) => setTimeout(r, 100));

    // 6. SIGTERM cleanup removes staging directory
    const beforeTmpCount = fs.readdirSync("/tmp").filter((n) => n.startsWith("placely-backup-")).length;
    const termChild = spawn("./scripts/backup-db.sh", [], { env: backupEnv, stdio: "ignore" });
    const termClosed = new Promise<void>((resolve) => {
      if (termChild.exitCode !== null) return resolve();
      termChild.once("close", () => resolve());
    });
    await new Promise((r) => setTimeout(r, 80));
    if (termChild.exitCode === null) {
      termChild.kill("SIGTERM");
    }
    await Promise.race([termClosed, new Promise((r) => setTimeout(r, 5000))]);
    const afterTmpCount = fs.readdirSync("/tmp").filter((n) => n.startsWith("placely-backup-")).length;
    assert.equal(afterTmpCount, beforeTmpCount);

    // 7. Restore drill succeeds cleanly from encrypted off-VM S3 backup
    const drillRun = await runAsync(
      "npx",
      ["tsx", "scripts/restore-drill.ts", "--key", parsed.objectKey],
      backupEnv
    );
    assert.equal(drillRun.code, 0, `restore-drill failed: ${drillRun.stderr}`);
    const jsonStart = drillRun.stdout.lastIndexOf('{\n  "status":');
    assert.notEqual(jsonStart, -1);
    const drillJson = JSON.parse(drillRun.stdout.slice(jsonStart));
    assert.equal(drillJson.status, "SUCCESS");
    assert.equal(drillJson.mode, "off-vm-s3");
    assert.equal(drillJson.countsMatch, null);
    assert.equal(drillJson.isAdminFunctionRestored, true);
    assert.equal(drillJson.anonRlsBlocked, true);
    assert.ok(drillJson.foreignKeysRestored > 0);
    assert.ok(drillJson.migrationsRestored > 0);

    // 8. Negative restore checks:
    // 8a. pg_restore fails when public schema already exists (no error masking)
    const publicExistsRun = await runAsync(
      "npx",
      ["tsx", "scripts/restore-drill.ts", "--key", parsed.objectKey],
      { ...backupEnv, DRILL_KEEP_PUBLIC_SCHEMA: "1" }
    );
    assert.notEqual(publicExistsRun.code, 0);

    // 8b. Mismatched row counts fails verification
    const mismatchCountRun = await runAsync(
      "npx",
      ["tsx", "scripts/restore-drill.ts", "--key", parsed.objectKey],
      { ...backupEnv, EXPECTED_COUNTS_JSON: JSON.stringify({ students: 999999 }) }
    );
    assert.notEqual(mismatchCountRun.code, 0);
    assert.match(mismatchCountRun.stderr, /row counts mismatch/i);

    // 8c. Non-local restore rejected without override
    const nonLocalRun = await runAsync(
      "npx",
      ["tsx", "scripts/restore-drill.ts", "--key", parsed.objectKey],
      { ...backupEnv, RESTORE_TARGET_URL: "postgresql://postgres:x@prod.example.com:5432/postgres" }
    );
    assert.notEqual(nonLocalRun.code, 0);
    assert.match(nonLocalRun.stderr, /DR Safety Guard/i);
  } finally {
    if (fs.existsSync(lockFile)) fs.unlinkSync(lockFile);
    await s3.stop();
  }
});

test("P2-D1-H1 S3 Pagination: multi-page ListObjectsV2, retention across pages, and malformed/repeated token rejection", async () => {
  const s3 = startLocalS3Server();
  const endpoint = await s3.start();
  const bucket = "placely-paginated";
  const prefix = "placely-db-backups/";

  const client = new S3BackupClient({
    endpoint,
    region: "auto",
    bucket,
    accessKeyId: "test-ak",
    secretAccessKey: "test-sk",
    prefix,
  });

  try {
    // Seed 4 managed backups + unrelated object (total 5 objects) and force 2 objects/page
    for (const stamp of ["20250101_000001", "20250102_000001", "20250103_000001", "20250104_000001"]) {
      await client.putObject(`${prefix}placely_${stamp}.dump.enc`, Buffer.from(stamp));
    }
    await client.putObject("other-prefix/keep-me.txt", Buffer.from("keep"));
    await client.putObject(`${prefix}keep-manual.txt`, Buffer.from("keep"));

    s3.setListPageSize(2);
    const listed = await client.listObjects(prefix);
    assert.equal(listed.length, 5);

    const pruned = await pruneRemoteBackups(client, prefix, 2);
    assert.equal(pruned.length, 2);
    assert.ok(s3.store.has(`${bucket}/other-prefix/keep-me.txt`));
    assert.ok(s3.store.has(`${bucket}/${prefix}keep-manual.txt`));
    assert.ok(s3.store.has(`${bucket}/${prefix}placely_20250104_000001.dump.enc`));
    assert.ok(s3.store.has(`${bucket}/${prefix}placely_20250103_000001.dump.enc`));

    // Malformed: IsTruncated=true without NextContinuationToken
    s3.setListMode("missing_token");
    await assert.rejects(() => client.listObjects(prefix), /without NextContinuationToken/i);

    // Loop protection: repeated NextContinuationToken
    s3.setListMode("repeated_token");
    await assert.rejects(() => client.listObjects(prefix), /repeated NextContinuationToken/i);
  } finally {
    await s3.stop();
  }
});
