import { config } from "dotenv";
config({ path: ".env.local" });
config();

import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { NextRequest } from "next/server";
import { ensureJobHandlersRegistered } from "../src/server/register-job-handlers";
import { createResumableUploadSession, readDriveFileHeaderBytes } from "../src/infrastructure/storage/google-drive.storage";
import { signUploadTicket, verifyUploadTicket } from "../src/infrastructure/storage/upload-ticket";
import { getClientIp } from "../src/shared/security/rate-limit";
import { POST as initUploadPost } from "../src/app/api/upload/init/route";
import { POST as completeUploadPost } from "../src/app/api/upload/complete/route";
import { proxy } from "../src/proxy";
import { prisma } from "../src/infrastructure/database/prisma";
import { serverDb } from "../src/infrastructure/database/server-db";

test("Stage 2: register-handlers registers IMPORT_STUDENT_BATCH cleanly", () => {
  assert.doesNotThrow(() => ensureJobHandlersRegistered());
});

test("Stage 3: signUploadTicket / verifyUploadTicket rejects tampered, malformed, and expired tickets", () => {
  const token = signUploadTicket({
    userId: "00000000-0000-4000-8000-000000000001",
    studentId: "00000000-0000-4000-8000-000000000002",
    category: "resume",
    folderCategory: "Resume",
    studentFolderId: "student-folder-1",
    parentFolderId: "parent-folder-1",
    fileName: "resume.pdf",
    mimeType: "application/pdf",
    maxBytes: 5 * 1024 * 1024,
    expectedSize: 1024,
  });

  const verified = verifyUploadTicket(token);
  assert.ok(verified);
  assert.equal(verified.fileName, "resume.pdf");
  assert.equal(verified.parentFolderId, "parent-folder-1");

  // Tamper signature
  const [payloadPart, sigPart] = token.split(".");
  const tampered = `${payloadPart}.${sigPart.slice(0, -1)}${sigPart.endsWith("A") ? "B" : "A"}`;
  assert.equal(verifyUploadTicket(tampered), null);

  // Malformed token
  assert.equal(verifyUploadTicket("not-a-valid-ticket"), null);

  // Expired ticket
  const expired = signUploadTicket(
    {
      userId: "00000000-0000-4000-8000-000000000001",
      studentId: "00000000-0000-4000-8000-000000000002",
      category: "resume",
      folderCategory: "Resume",
      studentFolderId: "student-folder-1",
      parentFolderId: "parent-folder-1",
      fileName: "resume.pdf",
      mimeType: "application/pdf",
      maxBytes: 5 * 1024 * 1024,
      expectedSize: 1024,
    },
    -1000
  );
  assert.equal(verifyUploadTicket(expired), null);
});

test("Stage 3: createResumableUploadSession forwards Origin and validates Drive Location URL", async () => {
  const suffix = Date.now().toString().slice(-6);
  const student = await prisma.student.create({
    data: {
      registerNumber: `RESUM${suffix}`,
      name: "Resumable Test Student",
      department: "CSE",
      year: 2027,
      cgpa: 8.5,
      activeArrears: 0,
      historyOfBacklogs: false,
    },
  });

  let folderSeq = 0;
  const createdFolderIds: string[] = [];
  const fakeDrive = {
    files: {
      list: async () => {
        const id = `test-folder-${suffix}-${++folderSeq}`;
        createdFolderIds.push(id);
        return { data: { files: [{ id, name: "Folder" }] } };
      },
      create: async () => {
        const id = `test-folder-${suffix}-${++folderSeq}`;
        createdFolderIds.push(id);
        return { data: { id } };
      },
      get: async () => ({ data: {} }),
      update: async () => ({ data: {} }),
      delete: async () => ({ data: {} }),
    },
  };

  try {
    let capturedOrigin = "";
    const session = await createResumableUploadSession({
      studentId: student.id,
      category: "resume",
      originalFilename: "my resume.pdf",
      mimeType: "application/pdf",
      fileSize: 4_800_000,
      origin: "https://career-bridge-seven.vercel.app",
      driveOverride: fakeDrive as any,
      configOverride: {
        authMode: "oauth",
        deleteMode: "trash",
        rootFolderId: "root-folder-1",
        defaultInstitutionName: "SECE",
        oauthClientId: "cid",
        oauthClientSecret: "csec",
        oauthRefreshToken: "rtok",
      },
      accessTokenOverride: "fake-access-token",
      fetchImpl: async (_url, init) => {
        const headers = (init?.headers || {}) as Record<string, string>;
        capturedOrigin = headers.Origin || "";
        return new Response(null, {
          status: 200,
          headers: {
            location: "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=abc123",
          },
        });
      },
    });

    assert.equal(capturedOrigin, "https://career-bridge-seven.vercel.app");
    assert.ok(session.uploadUrl.startsWith("https://www.googleapis.com/upload/drive/v3/files"));

    await assert.rejects(() =>
      createResumableUploadSession({
        studentId: student.id,
        category: "resume",
        originalFilename: "my resume.pdf",
        mimeType: "application/pdf",
        fileSize: 4_800_000,
        driveOverride: fakeDrive as any,
        configOverride: {
          authMode: "oauth",
          deleteMode: "trash",
          rootFolderId: "root-folder-1",
          defaultInstitutionName: "SECE",
          oauthClientId: "cid",
          oauthClientSecret: "csec",
          oauthRefreshToken: "rtok",
        },
        accessTokenOverride: "fake-access-token",
        fetchImpl: async () =>
          new Response(null, {
            status: 200,
            headers: { location: "https://evil.example.com/upload" },
          }),
      })
    );
  } finally {
    await prisma.driveFolderCache.deleteMany({ where: { driveFolderId: { in: createdFolderIds } } }).catch(() => {});
    await prisma.student.deleteMany({ where: { id: student.id } }).catch(() => {});
  }
});

test("Stage 3: readDriveFileHeaderBytes reads at most 64 bytes", async () => {
  const payload = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(200, 0x41)]);
  const fakeDrive = {
    files: {
      list: async () => ({ data: {} }),
      create: async () => ({ data: {} }),
      get: async () => ({ data: Readable.from([payload]) }),
      update: async () => ({ data: {} }),
      delete: async () => ({ data: {} }),
    },
  };

  const header = await readDriveFileHeaderBytes("file-123", 64, fakeDrive as any);
  assert.equal(header.length, 64);
  assert.ok(header.subarray(0, 5).toString("utf8") === "%PDF-");
});

test("Stage 3: /api/upload/init & /api/upload/complete enforce auth, size, MIME, and ticket ownership", async () => {
  // 1. Unauthenticated init -> 401
  const unauthRes = await initUploadPost(
    new NextRequest("http://127.0.0.1:3000/api/upload/init", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileName: "a.pdf", mimeType: "application/pdf", fileSize: 1024, category: "resume" }),
    })
  );
  assert.equal(unauthRes.status, 401);

  // Create disposable test student + auth user
  const suffix = Date.now().toString().slice(-6);
  const email = `smoke.upload.${suffix}@sece.ac.in`;
  const { data: createdAuth, error: authErr } = await serverDb.auth.admin.createUser({
    email,
    password: "TestPassword123!",
    email_confirm: true,
  });
  assert.ifError(authErr);
  const userId = createdAuth.user.id;

  const user = await prisma.user.create({
    data: { id: userId, email, name: "Upload Test Student", role: "student", status: "active" },
  });
  const student = await prisma.student.create({
    data: {
      userId: user.id,
      registerNumber: `UPL${suffix}`,
      department: "CSE",
      year: 2027,
      cgpa: 8.5,
      activeArrears: 0,
      historyOfBacklogs: false,
      collegeEmail: email,
    },
  });
  await prisma.userConsent.createMany({
    data: [
      { userId: user.id, policyType: "privacy_notice", consentCategory: "required", policyVersion: "2026-12-09", granted: true },
      { userId: user.id, policyType: "terms_of_service", consentCategory: "required", policyVersion: "2026-12-09", granted: true },
    ],
  });

  const { data: signInData, error: signInErr } = await serverDb.auth.signInWithPassword({
    email,
    password: "TestPassword123!",
  });
  assert.ifError(signInErr);
  const token = signInData.session!.access_token;

  try {
    // 2. Oversized resume (> 5MB) -> 413
    const oversizedRes = await initUploadPost(
      new NextRequest("http://127.0.0.1:3000/api/upload/init", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fileName: "huge.pdf",
          mimeType: "application/pdf",
          fileSize: 6 * 1024 * 1024,
          category: "resume",
        }),
      })
    );
    assert.equal(oversizedRes.status, 413);

    // 3. Invalid MIME/extension -> 415
    const invalidMimeRes = await initUploadPost(
      new NextRequest("http://127.0.0.1:3000/api/upload/init", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fileName: "malware.exe",
          mimeType: "application/x-msdownload",
          fileSize: 1024,
          category: "document",
        }),
      })
    );
    assert.equal(invalidMimeRes.status, 415);

    // 4. Forged ticket on /api/upload/complete -> 403
    const forgedRes = await completeUploadPost(
      new NextRequest("http://127.0.0.1:3000/api/upload/complete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fileId: "drive_file_12345",
          ticket: "forged.ticketvalue123",
        }),
      })
    );
    assert.equal(forgedRes.status, 403);

    // 5. Cross-user ticket on /api/upload/complete -> 403
    const otherUserTicket = signUploadTicket({
      userId: "00000000-0000-4000-8000-999999999999",
      studentId: student.id,
      category: "resume",
      folderCategory: "Resume",
      studentFolderId: "sf-1",
      parentFolderId: "pf-1",
      fileName: "resume.pdf",
      mimeType: "application/pdf",
      maxBytes: 5 * 1024 * 1024,
      expectedSize: 1024,
    });
    const crossUserRes = await completeUploadPost(
      new NextRequest("http://127.0.0.1:3000/api/upload/complete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fileId: "drive_file_12345",
          ticket: otherUserTicket,
        }),
      })
    );
    assert.equal(crossUserRes.status, 403);
  } finally {
    await prisma.userConsent.deleteMany({ where: { userId } }).catch(() => {});
    await prisma.student.deleteMany({ where: { id: student.id } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: userId } }).catch(() => {});
    await serverDb.auth.admin.deleteUser(userId).catch(() => {});
  }
});

test("Stage 4: getClientIp prefers x-vercel-forwarded-for over spoofable cf-connecting-ip on Vercel", () => {
  const prevVercel = process.env.VERCEL;
  process.env.VERCEL = "1";
  try {
    const req = new Request("https://career-bridge-seven.vercel.app/api/rpc", {
      headers: {
        "cf-connecting-ip": "1.2.3.4",
        "x-vercel-forwarded-for": "203.0.113.42",
      },
    });
    assert.equal(getClientIp(req), "203.0.113.42");
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
  }
});

test("Stage 5: proxy CSP omits 127.0.0.1 in production and allows googleapis", async () => {
  const env = process.env as Record<string, string | undefined>;
  const prevNodeEnv = env.NODE_ENV;
  env.NODE_ENV = "production";
  try {
    const res = await proxy(new NextRequest("https://career-bridge-seven.vercel.app/"));
    const csp = res.headers.get("Content-Security-Policy") || "";
    assert.ok(!csp.includes("127.0.0.1"));
    assert.ok(csp.includes("https://www.googleapis.com"));
  } finally {
    if (prevNodeEnv === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = prevNodeEnv;
  }
});
