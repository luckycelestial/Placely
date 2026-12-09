import fs from "node:fs";
import path from "node:path";
import {
  S3BackupClient,
  decryptArchiveFile,
  encryptArchiveFile,
  getS3ConfigFromEnv,
  pruneRemoteBackups,
} from "./backup-lib";

function parseArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return undefined;
}

async function runUpload() {
  const startedAt = performance.now();
  const inputPath = parseArg("--input");
  const stamp = parseArg("--stamp");
  if (!inputPath || !stamp) {
    throw new Error("Usage: backup-cli.ts upload --input <dump-path> --stamp <YYYYMMDD_HHMMSS>");
  }

  const encryptionKey = process.env.BACKUP_ENCRYPTION_KEY || "";
  if (!encryptionKey) {
    throw new Error("BACKUP_ENCRYPTION_KEY must be set.");
  }

  const s3Cfg = getS3ConfigFromEnv(process.env);
  const client = new S3BackupClient(s3Cfg);
  const retentionCount = Number(process.env.BACKUP_RETENTION_COUNT || "14");

  const encPath = `${inputPath}.enc`;
  const shaPath = `${encPath}.sha256`;
  const objectKey = `${s3Cfg.prefix}placely_${stamp}.dump.enc`;
  const shaKey = `${objectKey}.sha256`;

  try {
    const { encryptedBytes, sha256 } = encryptArchiveFile(inputPath, encPath, encryptionKey);

    // Delete plaintext dump immediately after successful encryption
    if (fs.existsSync(inputPath)) {
      fs.unlinkSync(inputPath);
    }

    fs.writeFileSync(shaPath, `${sha256}  ${path.basename(objectKey)}\n`, { mode: 0o600 });

    const encryptedBuf = fs.readFileSync(encPath);
    const shaBuf = fs.readFileSync(shaPath);

    await client.putObject(objectKey, encryptedBuf, "application/octet-stream");
    await client.putObject(shaKey, shaBuf, "text/plain");

    // Verify uploaded object size matches encrypted archive
    const head = await client.headObject(objectKey);
    if (head.contentLength !== encryptedBytes) {
      throw new Error(
        `Uploaded object size mismatch for ${objectKey}: expected ${encryptedBytes}, got ${head.contentLength}`
      );
    }

    // Prune older managed backups ONLY after upload + HEAD verification succeed
    const pruned = await pruneRemoteBackups(client, s3Cfg.prefix, retentionCount);

    console.log(
      JSON.stringify({
        status: "SUCCESS",
        objectKey,
        encryptedBytes,
        sha256Prefix: sha256.slice(0, 12),
        prunedCount: pruned.length,
        durationMs: Number((performance.now() - startedAt).toFixed(2)),
      })
    );
  } finally {
    for (const tempFile of [inputPath, encPath, shaPath]) {
      if (fs.existsSync(tempFile)) {
        fs.unlinkSync(tempFile);
      }
    }
  }
}

async function runDownload() {
  const objectKey = parseArg("--key");
  const outputPath = parseArg("--output");
  if (!objectKey || !outputPath) {
    throw new Error("Usage: backup-cli.ts download --key <object-key> --output <plaintext-dump-path>");
  }

  const encryptionKey = process.env.BACKUP_ENCRYPTION_KEY || "";
  if (!encryptionKey) {
    throw new Error("BACKUP_ENCRYPTION_KEY must be set.");
  }

  const s3Cfg = getS3ConfigFromEnv(process.env);
  const client = new S3BackupClient(s3Cfg);

  const encTmp = `${outputPath}.enc`;
  try {
    const [encryptedBuf, shaBuf] = await Promise.all([
      client.getObject(objectKey),
      client.getObject(`${objectKey}.sha256`),
    ]);

    const expectedSha = shaBuf.toString("utf8").trim().split(/\s+/)[0] || "";
    if (!expectedSha || expectedSha.length !== 64) {
      throw new Error(`Invalid or missing SHA-256 sidecar for ${objectKey}.`);
    }

    fs.writeFileSync(encTmp, encryptedBuf, { mode: 0o600 });
    const { decryptedBytes, actualSha256 } = decryptArchiveFile(
      encTmp,
      outputPath,
      encryptionKey,
      expectedSha
    );

    console.log(
      JSON.stringify({
        status: "DECRYPTED",
        objectKey,
        decryptedBytes,
        sha256Prefix: actualSha256.slice(0, 12),
      })
    );
  } finally {
    if (fs.existsSync(encTmp)) {
      fs.unlinkSync(encTmp);
    }
  }
}

async function main() {
  const cmd = process.argv[2];
  if (cmd === "upload") {
    await runUpload();
  } else if (cmd === "download") {
    await runDownload();
  } else {
    throw new Error(`Unknown backup-cli command '${cmd || ""}'. Expected 'upload' or 'download'.`);
  }
}

main().catch((err) => {
  console.error(JSON.stringify({ status: "FAILED", error: err instanceof Error ? err.message : String(err) }));
  process.exit(1);
});
