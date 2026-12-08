import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { NextRequest } from 'next/server';
import { prisma } from '../src/infrastructure/database/prisma';
import {
  getGoogleDriveConfig,
  StorageConfigError,
  GoogleDriveQuotaError,
  withDriveRetry,
  validateFileSignature,
  resolveStudentCategoryFolder,
  moveStudentFolder,
  uploadStudentFile,
  downloadStudentFile,
  replaceStudentFile,
  deleteStudentFile,
  type DriveClientLike,
  type GoogleDriveConfig,
} from '../src/infrastructure/storage';
import { POST as uploadPostHandler } from '../src/app/api/upload/route';

interface MockNode {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  content?: Buffer;
  trashed?: boolean;
}

function createMockDriveClient() {
  const nodes = new Map<string, MockNode>();
  let seq = 1;
  let createFolderCalls = 0;

  const client: DriveClientLike = {
    files: {
      async list(params: Record<string, unknown>) {
        const q = String(params.q || '');
        const nameMatch = q.match(/name = '([^']+)'/);
        const parentMatch = q.match(/'([^']+)' in parents/);
        const targetName = nameMatch?.[1];
        const targetParent = parentMatch?.[1];

        const matches = Array.from(nodes.values()).filter(
          (n) =>
            !n.trashed &&
            (!targetName || n.name === targetName) &&
            (!targetParent || n.parents.includes(targetParent))
        );
        return { data: { files: matches.map((m) => ({ ...m })) } };
      },

      async create(params: Record<string, unknown>) {
        const body = (params.requestBody || {}) as {
          name?: string;
          mimeType?: string;
          parents?: string[];
        };
        const media = params.media as { mimeType?: string; body?: Readable } | undefined;
        let content: Buffer | undefined;

        if (media?.body) {
          const chunks: Buffer[] = [];
          for await (const chunk of media.body) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          content = Buffer.concat(chunks);
        }

        const mimeType = body.mimeType || media?.mimeType || 'application/octet-stream';
        if (mimeType === 'application/vnd.google-apps.folder') {
          createFolderCalls += 1;
        }

        const id = `mock-drive-${seq++}`;
        const node: MockNode = {
          id,
          name: body.name || 'untitled',
          mimeType,
          parents: body.parents || [],
          content,
          trashed: false,
        };
        nodes.set(id, node);

        return {
          data: {
            id,
            name: node.name,
            mimeType: node.mimeType,
            size: content ? content.length : 0,
            parents: node.parents,
            md5Checksum: 'mock-md5',
          },
        };
      },

      async get(params: Record<string, unknown>) {
        const fileId = String(params.fileId || '');
        const node = nodes.get(fileId);
        if (!node) {
          const err = new Error(`File not found: ${fileId}`) as Error & { status?: number };
          err.status = 404;
          throw err;
        }
        if (params.alt === 'media') {
          return { data: Readable.from(node.content || Buffer.alloc(0)) };
        }
        return {
          data: {
            id: node.id,
            name: node.name,
            mimeType: node.mimeType,
            size: node.content ? node.content.length : 0,
            parents: node.parents,
            trashed: Boolean(node.trashed),
          },
        };
      },

      async update(params: Record<string, unknown>) {
        const fileId = String(params.fileId || '');
        const node = nodes.get(fileId);
        if (!node) throw new Error(`File not found: ${fileId}`);
        const body = (params.requestBody || {}) as { name?: string; trashed?: boolean };
        if (body.name !== undefined) node.name = body.name;
        if (body.trashed !== undefined) node.trashed = body.trashed;
        if (typeof params.addParents === 'string' && params.addParents) {
          const removeSet = new Set(
            typeof params.removeParents === 'string' ? params.removeParents.split(',') : []
          );
          node.parents = [
            ...node.parents.filter((p) => !removeSet.has(p)),
            ...params.addParents.split(','),
          ];
        }
        return { data: { id: node.id, name: node.name, parents: node.parents } };
      },

      async delete(params: Record<string, unknown>) {
        const fileId = String(params.fileId || '');
        nodes.delete(fileId);
        return { data: {} };
      },
    },
  };

  return {
    client,
    nodes,
    getCreateFolderCalls: () => createFolderCalls,
  };
}

const TEST_CONFIG: GoogleDriveConfig = {
  authMode: 'service_account',
  rootFolderId: `test-root-${Date.now()}`,
  sharedDriveId: 'test-shared-drive',
  serviceAccountEmail: 'placely-test@example.iam.gserviceaccount.com',
  serviceAccountPrivateKey: 'mock-key',
  deleteMode: 'trash',
  defaultInstitutionName: 'SECE',
};

test('Google Drive Config: Fails securely when required credentials are missing', () => {
  const prevMode = process.env.GOOGLE_DRIVE_AUTH_MODE;
  const prevRoot = process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID;
  const prevShared = process.env.GOOGLE_DRIVE_SHARED_DRIVE_ID;
  const prevEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  try {
    process.env.GOOGLE_DRIVE_AUTH_MODE = 'service_account';
    process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID = '';
    process.env.GOOGLE_DRIVE_SHARED_DRIVE_ID = '';
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL = '';

    assert.throws(() => getGoogleDriveConfig(), StorageConfigError);
  } finally {
    process.env.GOOGLE_DRIVE_AUTH_MODE = prevMode;
    process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID = prevRoot;
    process.env.GOOGLE_DRIVE_SHARED_DRIVE_ID = prevShared;
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL = prevEmail;
  }
});

test('Google Drive Retry: Fails fast on storageQuotaExceeded and retries transient errors', async () => {
  await assert.rejects(
    () =>
      withDriveRetry(async () => {
        const err = new Error('Quota exceeded') as Error & { errors?: Array<{ reason: string }> };
        err.errors = [{ reason: 'storageQuotaExceeded' }];
        throw err;
      }, 3, 10),
    GoogleDriveQuotaError
  );

  let attempts = 0;
  const result = await withDriveRetry(async () => {
    attempts += 1;
    if (attempts < 3) {
      const err = new Error('Temporary 503') as Error & { status?: number };
      err.status = 503;
      throw err;
    }
    return 'ok';
  }, 4, 10);
  assert.equal(result, 'ok');
  assert.equal(attempts, 3);
});

test('File Signatures: Validates magic bytes against MIME type', () => {
  const pdfBuf = Buffer.from('%PDF-1.7 sample');
  const fakePdf = Buffer.from('NOT_A_PDF_SCRIPT');
  const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);

  assert.equal(validateFileSignature(pdfBuf, 'application/pdf'), true);
  assert.equal(validateFileSignature(fakePdf, 'application/pdf'), false);
  assert.equal(validateFileSignature(pngBuf, 'image/png'), true);
  assert.equal(validateFileSignature(pngBuf, 'application/pdf'), false);
});

test('Folder Hierarchy & Storage: Lazy creation, concurrency dedupe, duplicate names, move, upload/download/replace/delete', async () => {
  const mock = createMockDriveClient();
  const suffix = Date.now().toString().slice(-6);
  const cfg: GoogleDriveConfig = { ...TEST_CONFIG, rootFolderId: `root-${suffix}` };

  const s1 = await prisma.student.create({
    data: {
      name: 'Arun',
      registerNumber: `T${suffix}01`,
      department: 'AI&DS',
      year: 2029,
      placementStatus: 'unplaced',
    },
  });
  const s2 = await prisma.student.create({
    data: {
      name: 'Arun',
      registerNumber: `T${suffix}02`,
      department: 'AI&DS',
      year: 2029,
      placementStatus: 'unplaced',
    },
  });

  const createdFolderIds: string[] = [];

  try {
    // 1. Concurrent folder creation for same student should dedupe
    const [resA, resB] = await Promise.all([
      resolveStudentCategoryFolder({
        studentId: s1.id,
        category: 'resume',
        documentType: 'Resume',
        driveOverride: mock.client,
        configOverride: cfg,
      }),
      resolveStudentCategoryFolder({
        studentId: s1.id,
        category: 'resume',
        documentType: 'Resume',
        driveOverride: mock.client,
        configOverride: cfg,
      }),
    ]);

    assert.equal(resA.studentFolderId, resB.studentFolderId);
    assert.equal(resA.categoryFolderId, resB.categoryFolderId);
    assert.equal(resA.folderCategory, 'Resume');
    // Exactly 5 folders: Institution -> Department -> Batch -> Student -> Category
    assert.equal(mock.getCreateFolderCalls(), 5);

    // 2. Duplicate student name ('Arun') with different registerNumber gets distinct folder
    const resS2 = await resolveStudentCategoryFolder({
      studentId: s2.id,
      category: 'document',
      documentType: '10th Marksheet',
      driveOverride: mock.client,
      configOverride: cfg,
    });
    assert.notEqual(resS2.studentFolderId, resA.studentFolderId);
    assert.equal(resS2.folderCategory, 'Academic Records');

    // 3. Upload, download, replace, and delete file
    const pdfV1 = Buffer.from('%PDF-1.4 resume-v1');
    const uploadedV1 = await uploadStudentFile({
      studentId: s1.id,
      category: 'resume',
      documentType: 'Resume',
      originalFilename: 'resume_v1.pdf',
      mimeType: 'application/pdf',
      buffer: pdfV1,
      driveOverride: mock.client,
      configOverride: cfg,
    });
    assert.ok(uploadedV1.driveFileId);

    const downloaded = await downloadStudentFile(uploadedV1.driveFileId, mock.client);
    const dlChunks: Buffer[] = [];
    for await (const c of downloaded.stream) {
      dlChunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
    }
    assert.equal(Buffer.concat(dlChunks).toString('utf8'), '%PDF-1.4 resume-v1');

    // Replace uploads v2 and trashes v1
    const pdfV2 = Buffer.from('%PDF-1.4 resume-v2');
    const uploadedV2 = await replaceStudentFile({
      oldDriveFileId: uploadedV1.driveFileId,
      studentId: s1.id,
      category: 'resume',
      documentType: 'Resume',
      originalFilename: 'resume_v2.pdf',
      mimeType: 'application/pdf',
      buffer: pdfV2,
      driveOverride: mock.client,
      configOverride: cfg,
    });
    assert.notEqual(uploadedV2.driveFileId, uploadedV1.driveFileId);
    assert.equal(mock.nodes.get(uploadedV1.driveFileId)?.trashed, true);

    // 4. Department transfer moves existing student folder without losing files
    const moved = await moveStudentFolder({
      studentId: s1.id,
      targetDepartment: 'CSE',
      driveOverride: mock.client,
      configOverride: cfg,
    });
    assert.equal(moved.moved, true);
    assert.equal(moved.studentFolderId, resA.studentFolderId);
    assert.ok(mock.nodes.get(resA.studentFolderId)?.parents.includes(moved.targetBatchFolderId));

    // Delete v2 permanently
    await deleteStudentFile(uploadedV2.driveFileId, 'delete', mock.client, cfg);
    assert.equal(mock.nodes.has(uploadedV2.driveFileId), false);

    for (const node of mock.nodes.values()) {
      if (node.mimeType === 'application/vnd.google-apps.folder') {
        createdFolderIds.push(node.id);
      }
    }
  } finally {
    await prisma.driveFolderCache.deleteMany({
      where: { driveFolderId: { in: createdFolderIds } },
    });
    await prisma.student.deleteMany({
      where: { id: { in: [s1.id, s2.id] } },
    });
  }
});

test('Upload Route Security: Rejects unauthenticated POST to /api/upload with 401', async () => {
  const form = new FormData();
  form.append('file', new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), 'test.pdf');
  const req = new NextRequest('http://localhost:3000/api/upload', {
    method: 'POST',
    body: form,
  });
  const res = await uploadPostHandler(req);
  assert.equal(res.status, 401);
});
