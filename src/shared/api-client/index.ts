/**
 * Client-Side API Bridge
 * All frontend requests go through the Next.js backend API (/api/rpc, /api/upload).
 * Browser requests rely on the HttpOnly session cookie (credentials: "same-origin").
 */

export async function getClientAuthHeaders(): Promise<Record<string, string>> {
  return {};
}

export async function authenticatedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, {
    ...init,
    credentials: init?.credentials ?? "same-origin",
  });
  if (res.status === 401) {
    handleExpiredSessionRedirect();
  }
  return res;
}

function handleExpiredSessionRedirect() {
  if (typeof window === "undefined") return;
  localStorage.removeItem("active_student_id");
  localStorage.removeItem("placely-auth-token");
  const path = window.location.pathname;
  if (path !== "/" && !path.startsWith("/auth")) {
    window.location.href = "/?expired=1";
  }
}

export async function apiCall<T = any>(action: string, ...args: unknown[]): Promise<T> {
  return invokeRpc<T>(action, args);
}

export async function apiCallProtected<T = any>(
  action: string,
  turnstileToken: string,
  ...args: unknown[]
): Promise<T> {
  return invokeRpc<T>(action, args, turnstileToken);
}

const DEDUPED_READ_ACTIONS = new Set([
  "getStudentProfile",
  "getNotices",
  "getMyConsentStatus",
  "getSystemSettings",
  "getDrives",
  "getCompanies",
  "getDistinctBatches",
  "getDistinctDepartments",
]);
const READ_CACHE_TTL_MS = 30_000;
const inflightReads = new Map<string, Promise<unknown>>();
const recentReadCache = new Map<string, { data: unknown; expiresAt: number }>();

async function invokeRpc<T = any>(action: string, args: unknown[], turnstileToken?: string): Promise<T> {
  const isCacheableRead = !turnstileToken && DEDUPED_READ_ACTIONS.has(action);
  const cacheKey = isCacheableRead ? `${action}:${JSON.stringify(args)}` : "";

  if (isCacheableRead) {
    const cached = recentReadCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data as T;
    }
    const inflight = inflightReads.get(cacheKey);
    if (inflight) {
      return inflight as Promise<T>;
    }
  } else {
    recentReadCache.clear();
  }

  const run = (async () => {
    const res = await fetch("/api/rpc", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(turnstileToken ? { action, args, turnstileToken } : { action, args }),
    });

    if (!res.ok) {
      if (res.status === 401) {
        handleExpiredSessionRedirect();
      }
      const errorJson = await res.json().catch(() => ({}));
      throw new Error(errorJson.error || `Server returned error HTTP ${res.status}`);
    }

    const json = await res.json();
    if (!json.success) {
      throw new Error(json.error || "Operation failed on backend");
    }

    if (isCacheableRead) {
      recentReadCache.set(cacheKey, { data: json.data, expiresAt: Date.now() + READ_CACHE_TTL_MS });
    }

    return json.data as T;
  })();

  if (isCacheableRead) {
    inflightReads.set(cacheKey, run);
    try {
      return await run;
    } finally {
      inflightReads.delete(cacheKey);
    }
  }

  return run;
}

export interface UploadedFileResponse {
  success: boolean;
  url: string;
  key: string;
  driveFileId: string;
  parentFolderId: string;
  studentFolderId: string;
  filename: string;
  mimeType: string;
  size: number;
  category: string;
  storageProvider: string;
}

const SERVERLESS_PROXY_SAFE_MAX_BYTES = 4 * 1024 * 1024;

/**
 * Uploads a file securely to Google Drive.
 * Prefers two-step direct-to-Drive resumable upload (/api/upload/init -> Drive PUT -> /api/upload/complete)
 * to avoid Vercel's 4.5 MB serverless body limit while preserving auth, ownership, and magic-byte validation.
 * Falls back to /api/upload for files <= 4 MB if direct PUT fails.
 */
export async function uploadFile(
  file: File,
  category: "avatar" | "resume" | "document" = "document",
  documentType?: string,
  replaceFileId?: string
): Promise<UploadedFileResponse> {
  try {
    const initRes = await authenticatedFetch("/api/upload/init", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileName: file.name,
        mimeType: file.type || "application/octet-stream",
        fileSize: file.size,
        category,
        documentType: documentType?.trim() || "",
        replaceFileId: replaceFileId?.trim() || "",
      }),
    });

    if (initRes.ok) {
      const { uploadUrl, ticket } = (await initRes.json()) as { uploadUrl: string; ticket: string };
      const putRes = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type || "application/octet-stream" },
        body: file,
      });

      if (putRes.ok) {
        const driveData = (await putRes.json().catch(() => ({}))) as { id?: string };
        if (driveData?.id) {
          const completeRes = await authenticatedFetch("/api/upload/complete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ fileId: driveData.id, ticket }),
          });
          if (!completeRes.ok) {
            const errJson = await completeRes.json().catch(() => ({}));
            throw new Error(errJson.error || `Upload finalization failed with HTTP ${completeRes.status}`);
          }
          return completeRes.json();
        }
      }
    } else if (initRes.status === 401 || initRes.status === 403 || initRes.status === 413 || initRes.status === 415) {
      const errJson = await initRes.json().catch(() => ({}));
      throw new Error(errJson.error || `Upload failed with HTTP ${initRes.status}`);
    }
  } catch (err) {
    if (file.size > SERVERLESS_PROXY_SAFE_MAX_BYTES) {
      throw err instanceof Error ? err : new Error("Direct upload failed for file exceeding 4MB.");
    }
  }

  const formData = new FormData();
  formData.append("file", file);
  formData.append("category", category);
  if (documentType) {
    formData.append("documentType", documentType.trim());
    formData.append("docTitle", documentType.trim());
  }
  if (replaceFileId) {
    formData.append("replaceFileId", replaceFileId.trim());
  }

  const res = await authenticatedFetch("/api/upload", {
    method: "POST",
    body: formData,
  });

  if (!res.ok) {
    const errorJson = await res.json().catch(() => ({}));
    throw new Error(errorJson.error || `Upload failed with HTTP ${res.status}`);
  }

  return res.json();
}

/**
 * Returns the authenticated backend streaming URL for a stored file ID.
 */
export async function downloadFile(fileId: string, asAttachment = false): Promise<string> {
  const query = new URLSearchParams({ fileId });
  if (asAttachment) query.set("download", "1");
  return `/api/upload?${query.toString()}`;
}

/**
 * Deletes a file from storage via the authenticated backend endpoint.
 */
export async function deleteFile(fileId: string): Promise<boolean> {
  const res = await authenticatedFetch(`/api/upload?fileId=${encodeURIComponent(fileId)}`, {
    method: "DELETE",
  });

  if (!res.ok) {
    const errorJson = await res.json().catch(() => ({}));
    throw new Error(errorJson.error || `Failed to delete file from storage (HTTP ${res.status})`);
  }

  const data = await res.json();
  return Boolean(data.success);
}

export * from "./rpc-client";
