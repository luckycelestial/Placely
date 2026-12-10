import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { google, type drive_v3 } from "googleapis";

const MAGIC_HEADER = Buffer.from("PLCENC01", "ascii"); // 8 bytes
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;

export interface S3Config {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  prefix: string;
}

export interface RemoteBackupObject {
  key: string;
  size: number;
  lastModified: string;
}

export function getS3ConfigFromEnv(env: NodeJS.ProcessEnv = process.env): S3Config {
  const endpoint = (env.BACKUP_S3_ENDPOINT || "").trim().replace(/\/+$/, "");
  const region = (env.BACKUP_S3_REGION || "auto").trim();
  const bucket = (env.BACKUP_S3_BUCKET || "").trim();
  const accessKeyId = (env.BACKUP_S3_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = (env.BACKUP_S3_SECRET_ACCESS_KEY || "").trim();
  const rawPrefix = (env.BACKUP_S3_PREFIX || "placely-db-backups/").trim().replace(/^\/+/, "");
  const prefix = rawPrefix && !rawPrefix.endsWith("/") ? `${rawPrefix}/` : rawPrefix;

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "Missing required off-VM S3 backup configuration (BACKUP_S3_ENDPOINT, BACKUP_S3_BUCKET, BACKUP_S3_ACCESS_KEY_ID, BACKUP_S3_SECRET_ACCESS_KEY)."
    );
  }

  return { endpoint, region, bucket, accessKeyId, secretAccessKey, prefix };
}

export function encryptBuffer(plaintext: Buffer, passphrase: string): Buffer {
  if (!passphrase || passphrase.length < 16) {
    throw new Error("BACKUP_ENCRYPTION_KEY must be at least 16 characters.");
  }
  const salt = crypto.randomBytes(SALT_BYTES);
  const iv = crypto.randomBytes(IV_BYTES);
  const key = crypto.scryptSync(passphrase, salt, 32);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([MAGIC_HEADER, salt, iv, authTag, ciphertext]);
}

export function decryptBuffer(encrypted: Buffer, passphrase: string): Buffer {
  const minLength = MAGIC_HEADER.length + SALT_BYTES + IV_BYTES + TAG_BYTES;
  if (encrypted.length < minLength) {
    throw new Error("Encrypted backup archive is truncated or malformed.");
  }
  const header = encrypted.subarray(0, MAGIC_HEADER.length);
  if (!header.equals(MAGIC_HEADER)) {
    throw new Error("Invalid encrypted backup header.");
  }
  let offset = MAGIC_HEADER.length;
  const salt = encrypted.subarray(offset, offset + SALT_BYTES);
  offset += SALT_BYTES;
  const iv = encrypted.subarray(offset, offset + IV_BYTES);
  offset += IV_BYTES;
  const authTag = encrypted.subarray(offset, offset + TAG_BYTES);
  offset += TAG_BYTES;
  const ciphertext = encrypted.subarray(offset);

  const key = crypto.scryptSync(passphrase, salt, 32);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  try {
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new Error("Backup decryption failed: incorrect encryption key or corrupted archive.");
  }
}

export function encryptArchiveFile(inputPath: string, outputPath: string, passphrase: string): {
  encryptedBytes: number;
  sha256: string;
} {
  const plaintext = fs.readFileSync(inputPath);
  const encrypted = encryptBuffer(plaintext, passphrase);
  fs.writeFileSync(outputPath, encrypted, { mode: 0o600 });
  const sha256 = crypto.createHash("sha256").update(encrypted).digest("hex");
  return { encryptedBytes: encrypted.length, sha256 };
}

export function decryptArchiveFile(
  inputPath: string,
  outputPath: string,
  passphrase: string,
  expectedSha256?: string
): { decryptedBytes: number; actualSha256: string } {
  const encrypted = fs.readFileSync(inputPath);
  const actualSha256 = crypto.createHash("sha256").update(encrypted).digest("hex");
  if (expectedSha256 && actualSha256 !== expectedSha256.trim().toLowerCase()) {
    throw new Error(
      `Backup checksum mismatch: expected ${expectedSha256.trim().slice(0, 12)}..., got ${actualSha256.slice(0, 12)}...`
    );
  }
  const plaintext = decryptBuffer(encrypted, passphrase);
  fs.writeFileSync(outputPath, plaintext, { mode: 0o600 });
  return { decryptedBytes: plaintext.length, actualSha256 };
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data).digest();
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function encodeS3Path(key: string): string {
  return key
    .split("/")
    .map((seg) => encodeRfc3986(seg))
    .join("/");
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

export class S3BackupClient {
  private readonly cfg: S3Config;

  constructor(cfg: S3Config) {
    this.cfg = cfg;
  }

  private signAndBuildRequest(params: {
    method: "GET" | "PUT" | "HEAD" | "DELETE";
    objectKey?: string;
    query?: Record<string, string>;
    body?: Buffer;
    contentType?: string;
  }): { url: string; headers: Record<string, string> } {
    const base = new URL(this.cfg.endpoint);
    const cleanPrefix = base.pathname.replace(/\/+$/, "");
    const objectPart = params.objectKey ? `/${encodeS3Path(params.objectKey.replace(/^\/+/, ""))}` : "";
    const pathname = `${cleanPrefix}/${encodeURIComponent(this.cfg.bucket)}${objectPart}`;

    const queryEntries = Object.entries(params.query || {}).sort(([a], [b]) => a.localeCompare(b));
    const canonicalQuery = queryEntries
      .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
      .join("&");

    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = sha256Hex(params.body ?? Buffer.alloc(0));

    const headers: Record<string, string> = {
      host: base.host,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
    };
    if (params.contentType) {
      headers["content-type"] = params.contentType;
    }

    const sortedHeaderKeys = Object.keys(headers).sort();
    const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${headers[k]}\n`).join("");
    const signedHeaders = sortedHeaderKeys.join(";");

    const canonicalRequest = [
      params.method,
      pathname,
      canonicalQuery,
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join("\n");

    const credentialScope = `${dateStamp}/${this.cfg.region}/s3/aws4_request`;
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join("\n");

    const kDate = hmacSha256(`AWS4${this.cfg.secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, this.cfg.region);
    const kService = hmacSha256(kRegion, "s3");
    const kSigning = hmacSha256(kService, "aws4_request");
    const signature = crypto.createHmac("sha256", kSigning).update(stringToSign).digest("hex");

    headers.Authorization = `AWS4-HMAC-SHA256 Credential=${this.cfg.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const fullUrl = `${base.origin}${pathname}${canonicalQuery ? `?${canonicalQuery}` : ""}`;
    return { url: fullUrl, headers };
  }

  async putObject(key: string, body: Buffer, contentType = "application/octet-stream"): Promise<void> {
    const { url, headers } = this.signAndBuildRequest({
      method: "PUT",
      objectKey: key,
      body,
      contentType,
    });
    const res = await fetch(url, {
      method: "PUT",
      headers,
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) {
      throw new Error(`Off-VM backup upload failed with HTTP ${res.status}.`);
    }
  }

  async headObject(key: string): Promise<{ contentLength: number }> {
    const { url, headers } = this.signAndBuildRequest({
      method: "HEAD",
      objectKey: key,
    });
    const res = await fetch(url, {
      method: "HEAD",
      headers,
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      throw new Error(`Off-VM backup verification (HEAD) failed with HTTP ${res.status}.`);
    }
    const contentLength = Number(res.headers.get("content-length") || "0");
    return { contentLength };
  }

  async getObject(key: string): Promise<Buffer> {
    const { url, headers } = this.signAndBuildRequest({
      method: "GET",
      objectKey: key,
    });
    const res = await fetch(url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) {
      throw new Error(`Off-VM backup download failed with HTTP ${res.status}.`);
    }
    const arr = await res.arrayBuffer();
    return Buffer.from(arr);
  }

  async listObjects(prefix: string): Promise<RemoteBackupObject[]> {
    const results: RemoteBackupObject[] = [];
    const seenTokens = new Set<string>();
    let continuationToken: string | undefined;
    const MAX_PAGES = 1000;

    for (let page = 0; page < MAX_PAGES; page++) {
      const query: Record<string, string> = { "list-type": "2", prefix };
      if (continuationToken) {
        query["continuation-token"] = continuationToken;
      }

      const { url, headers } = this.signAndBuildRequest({
        method: "GET",
        query,
      });
      const res = await fetch(url, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) {
        throw new Error(`Off-VM backup listing failed with HTTP ${res.status}.`);
      }
      const xml = await res.text();
      const contentBlocks = xml.match(/<Contents>[\s\S]*?<\/Contents>/g) || [];
      for (const block of contentBlocks) {
        const keyMatch = block.match(/<Key>([\s\S]*?)<\/Key>/);
        const sizeMatch = block.match(/<Size>(\d+)<\/Size>/);
        const modMatch = block.match(/<LastModified>([\s\S]*?)<\/LastModified>/);
        if (keyMatch) {
          results.push({
            key: decodeXmlEntities(keyMatch[1]),
            size: Number(sizeMatch?.[1] || 0),
            lastModified: modMatch?.[1] || "",
          });
        }
      }

      const truncatedMatch = xml.match(/<IsTruncated>\s*(true|false)\s*<\/IsTruncated>/i);
      const isTruncated = truncatedMatch?.[1]?.toLowerCase() === "true";
      if (!isTruncated) {
        return results;
      }

      const tokenMatch = xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/);
      const nextToken = tokenMatch ? decodeXmlEntities(tokenMatch[1]).trim() : "";
      if (!nextToken) {
        throw new Error("S3 ListObjectsV2 returned IsTruncated=true without NextContinuationToken.");
      }
      if (seenTokens.has(nextToken)) {
        throw new Error("S3 ListObjectsV2 returned a repeated NextContinuationToken; aborting pagination.");
      }
      seenTokens.add(nextToken);
      continuationToken = nextToken;
    }

    throw new Error(`S3 ListObjectsV2 exceeded maximum pagination limit (${MAX_PAGES} pages).`);
  }

  async deleteObject(key: string): Promise<void> {
    const { url, headers } = this.signAndBuildRequest({
      method: "DELETE",
      objectKey: key,
    });
    const res = await fetch(url, {
      method: "DELETE",
      headers,
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok && res.status !== 404) {
      throw new Error(`Off-VM backup delete failed with HTTP ${res.status}.`);
    }
  }
}

export interface BackupStorageClient {
  putObject(key: string, body: Buffer, contentType?: string): Promise<void>;
  headObject(key: string): Promise<{ contentLength: number }>;
  getObject(key: string): Promise<Buffer>;
  listObjects(prefix: string): Promise<RemoteBackupObject[]>;
  deleteObject(key: string): Promise<void>;
}

export class GoogleDriveBackupClient implements BackupStorageClient {
  private readonly drive: drive_v3.Drive;
  private readonly rootFolderId: string;
  private readonly folderName: string;
  private cachedFolderId: string | null = null;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    const mode = (env.GOOGLE_DRIVE_AUTH_MODE || "service_account").trim().toLowerCase();
    const rootFolderId = (env.BACKUP_DRIVE_FOLDER_ID || env.GOOGLE_DRIVE_ROOT_FOLDER_ID || "").trim();
    if (!rootFolderId) {
      throw new Error("GOOGLE_DRIVE_ROOT_FOLDER_ID or BACKUP_DRIVE_FOLDER_ID must be set for Google Drive backups.");
    }
    this.rootFolderId = rootFolderId;
    this.folderName = (env.BACKUP_DRIVE_FOLDER_NAME || "Placely_DB_Backups").trim();

    if (mode === "oauth") {
      const clientId = (env.GOOGLE_CLIENT_ID || "").trim();
      const clientSecret = (env.GOOGLE_CLIENT_SECRET || "").trim();
      const refreshToken = (env.GOOGLE_REFRESH_TOKEN || "").trim();
      if (!clientId || !clientSecret || !refreshToken) {
        throw new Error("GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REFRESH_TOKEN are required for OAuth Drive backups.");
      }
      const oauth2 = new google.auth.OAuth2(clientId, clientSecret);
      oauth2.setCredentials({ refresh_token: refreshToken });
      this.drive = google.drive({ version: "v3", auth: oauth2 });
    } else {
      const email = (env.GOOGLE_SERVICE_ACCOUNT_EMAIL || "").trim();
      const privateKey = (env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || "").replace(/\\n/g, "\n").trim();
      if (!email || !privateKey) {
        throw new Error("GOOGLE_SERVICE_ACCOUNT_EMAIL and GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY are required for service_account Drive backups.");
      }
      const auth = new google.auth.JWT({
        email,
        key: privateKey,
        scopes: ["https://www.googleapis.com/auth/drive"],
      });
      this.drive = google.drive({ version: "v3", auth });
    }
  }

  private async ensureBackupFolderId(): Promise<string> {
    if (this.cachedFolderId) return this.cachedFolderId;
    if (process.env.BACKUP_DRIVE_FOLDER_ID?.trim()) {
      this.cachedFolderId = process.env.BACKUP_DRIVE_FOLDER_ID.trim();
      return this.cachedFolderId;
    }

    const escaped = this.folderName.replace(/'/g, "\\'");
    const listRes = await this.drive.files.list({
      q: `'${this.rootFolderId}' in parents and name = '${escaped}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
      fields: "files(id, name)",
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
      pageSize: 5,
    });
    const existing = listRes.data.files?.[0]?.id;
    if (existing) {
      this.cachedFolderId = existing;
      return existing;
    }

    const created = await this.drive.files.create({
      requestBody: {
        name: this.folderName,
        mimeType: "application/vnd.google-apps.folder",
        parents: [this.rootFolderId],
      },
      fields: "id",
      supportsAllDrives: true,
    });
    if (!created.data.id) {
      throw new Error("Failed to create Google Drive backup folder.");
    }
    this.cachedFolderId = created.data.id;
    return created.data.id;
  }

  private async findFileByName(name: string): Promise<drive_v3.Schema$File | null> {
    const folderId = await this.ensureBackupFolderId();
    const escaped = name.replace(/'/g, "\\'");
    const res = await this.drive.files.list({
      q: `'${folderId}' in parents and name = '${escaped}' and trashed = false`,
      fields: "files(id, name, size, modifiedTime)",
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
      pageSize: 5,
    });
    return res.data.files?.[0] || null;
  }

  async putObject(key: string, body: Buffer, contentType = "application/octet-stream"): Promise<void> {
    const folderId = await this.ensureBackupFolderId();
    const fileName = path.basename(key);
    const existing = await this.findFileByName(fileName);
    if (existing?.id) {
      await this.drive.files.update({
        fileId: existing.id,
        media: { mimeType: contentType, body: Readable.from(body) },
        supportsAllDrives: true,
      });
      return;
    }
    await this.drive.files.create({
      requestBody: { name: fileName, parents: [folderId] },
      media: { mimeType: contentType, body: Readable.from(body) },
      fields: "id",
      supportsAllDrives: true,
    });
  }

  async headObject(key: string): Promise<{ contentLength: number }> {
    const file = await this.findFileByName(path.basename(key));
    if (!file) {
      throw new Error(`Google Drive backup object not found for key '${key}'.`);
    }
    return { contentLength: Number(file.size || 0) };
  }

  async getObject(key: string): Promise<Buffer> {
    const file = await this.findFileByName(path.basename(key));
    if (!file?.id) {
      throw new Error(`Google Drive backup object not found for key '${key}'.`);
    }
    const res = await this.drive.files.get(
      { fileId: file.id, alt: "media", supportsAllDrives: true },
      { responseType: "arraybuffer" }
    );
    return Buffer.from(res.data as ArrayBuffer);
  }

  async listObjects(prefix: string): Promise<RemoteBackupObject[]> {
    const folderId = await this.ensureBackupFolderId();
    const results: RemoteBackupObject[] = [];
    let pageToken: string | undefined;

    for (let page = 0; page < 50; page++) {
      const res = await this.drive.files.list({
        q: `'${folderId}' in parents and trashed = false`,
        fields: "nextPageToken, files(id, name, size, modifiedTime)",
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
        pageSize: 200,
        pageToken,
      });
      for (const f of res.data.files || []) {
        if (f.name) {
          results.push({
            key: `${prefix}${f.name}`,
            size: Number(f.size || 0),
            lastModified: f.modifiedTime || "",
          });
        }
      }
      if (!res.data.nextPageToken) break;
      pageToken = res.data.nextPageToken;
    }

    return results;
  }

  async deleteObject(key: string): Promise<void> {
    const file = await this.findFileByName(path.basename(key));
    if (!file?.id) return;
    await this.drive.files.delete({ fileId: file.id, supportsAllDrives: true });
  }
}

export function createBackupStorageClient(env: NodeJS.ProcessEnv = process.env): {
  client: BackupStorageClient;
  prefix: string;
  provider: "s3" | "google_drive";
} {
  const explicitProvider = (env.BACKUP_STORAGE_PROVIDER || "").trim().toLowerCase();
  const hasS3 = Boolean((env.BACKUP_S3_ENDPOINT || "").trim() && (env.BACKUP_S3_BUCKET || "").trim());
  const hasDrive = Boolean((env.BACKUP_DRIVE_FOLDER_ID || env.GOOGLE_DRIVE_ROOT_FOLDER_ID || "").trim());
  const rawPrefix = (env.BACKUP_S3_PREFIX || "placely-db-backups/").trim().replace(/^\/+/, "");
  const prefix = rawPrefix && !rawPrefix.endsWith("/") ? `${rawPrefix}/` : rawPrefix;

  if (explicitProvider === "google_drive" || (!explicitProvider && !hasS3 && hasDrive)) {
    return { client: new GoogleDriveBackupClient(env), prefix, provider: "google_drive" };
  }

  const s3Cfg = getS3ConfigFromEnv(env);
  return { client: new S3BackupClient(s3Cfg), prefix: s3Cfg.prefix, provider: "s3" };
}

export async function pruneRemoteBackups(
  client: BackupStorageClient,
  prefix: string,
  retentionCount: number
): Promise<string[]> {
  const safeRetention = Math.max(1, Math.trunc(retentionCount));
  const objects = await client.listObjects(prefix);
  const managedRegex = new RegExp(
    `^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}placely_\\d{8}_\\d{6}\\.dump\\.enc$`
  );
  const managed = objects
    .filter((o) => managedRegex.test(o.key))
    .sort((a, b) => path.basename(b.key).localeCompare(path.basename(a.key)));

  const toDelete = managed.slice(safeRetention);
  const deletedKeys: string[] = [];
  for (const obj of toDelete) {
    await client.deleteObject(obj.key);
    await client.deleteObject(`${obj.key}.sha256`).catch(() => {});
    deletedKeys.push(obj.key);
  }
  return deletedKeys;
}
