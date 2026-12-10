import "server-only";
import crypto from "node:crypto";
import type { DriveFolderCategoryName, StorageCategory } from "./storage.types";

export interface UploadTicketPayload {
  jti: string;
  userId: string;
  studentId: string;
  category: StorageCategory;
  folderCategory: DriveFolderCategoryName;
  studentFolderId: string;
  parentFolderId: string;
  fileName: string;
  mimeType: string;
  maxBytes: number;
  expectedSize: number;
  replaceFileId?: string;
  exp: number;
}

function getTicketSecret(): string {
  const secret = process.env.AUTH_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("[Security Alert] AUTH_SECRET is required to sign upload tickets.");
    }
    return "dev-upload-ticket-secret";
  }
  return secret;
}

export function signUploadTicket(payload: Omit<UploadTicketPayload, "jti" | "exp">, ttlMs = 15 * 60_000): string {
  const fullPayload: UploadTicketPayload = {
    ...payload,
    jti: crypto.randomUUID(),
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getTicketSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyUploadTicket(token: string): UploadTicketPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac("sha256", getTicketSecret()).update(encoded).digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as UploadTicketPayload;
    if (!parsed || typeof parsed.userId !== "string" || typeof parsed.studentId !== "string" || typeof parsed.parentFolderId !== "string") {
      return null;
    }
    if (typeof parsed.exp !== "number" || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
