import 'server-only';
import { prisma } from '@/infrastructure/database/prisma';

function mapDocumentRow(doc: {
  id: string;
  studentId: string;
  documentType: string;
  title: string;
  url: string;
  storagePath: string | null;
  driveFileId: string | null;
  parentFolderId: string | null;
  originalFilename: string | null;
  mimeType: string | null;
  fileSize: number | null;
  category: string | null;
  uploadedByUserId: string | null;
  storageProvider: string;
  migrationStatus: string;
  isRequired: boolean;
  verificationStatus: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: doc.id,
    student_id: doc.studentId,
    document_type: doc.documentType,
    title: doc.title,
    url: doc.url,
    storage_path: doc.storagePath,
    drive_file_id: doc.driveFileId,
    parent_folder_id: doc.parentFolderId,
    original_filename: doc.originalFilename,
    mime_type: doc.mimeType,
    file_size: doc.fileSize,
    category: doc.category,
    uploaded_by_user_id: doc.uploadedByUserId,
    storage_provider: doc.storageProvider,
    migration_status: doc.migrationStatus,
    is_required: doc.isRequired,
    verification_status: doc.verificationStatus,
    created_at: doc.createdAt.toISOString(),
    updated_at: doc.updatedAt.toISOString(),
  };
}

function mapNoticeRow(n: {
  id: string;
  title: string;
  content: string;
  targetDepartment: string | null;
  targetYear: number | null;
  isPinned: boolean | null;
  authorAdminId: string | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: n.id,
    title: n.title,
    content: n.content,
    target_department: n.targetDepartment,
    target_year: n.targetYear,
    is_pinned: Boolean(n.isPinned),
    author_admin_id: n.authorAdminId,
    created_at: n.createdAt.toISOString(),
    updated_at: n.updatedAt.toISOString(),
  };
}

export async function findStudentDocumentsByStudentId(studentId: string) {
  const rows = await prisma.studentDocument.findMany({
    where: { studentId },
  });
  return rows.map(mapDocumentRow);
}

export async function upsertStudentDocumentRecord(
  payload: Record<string, unknown>,
  options?: { allowVerificationStatus?: boolean }
) {
  const id = payload.id as string | undefined;
  const studentId = String(payload.student_id || '');
  const documentType = String(payload.document_type || 'Document');
  const title = String(payload.title || 'Untitled');
  const url = String(payload.url || '');
  const storagePath = (payload.storage_path as string | null | undefined) ?? null;
  const isRequired = Boolean(payload.is_required);
  const allowVerificationStatus = options?.allowVerificationStatus === true;
  const verificationStatus = allowVerificationStatus
    ? String(payload.verification_status || 'pending')
    : 'pending';

  if (id) {
    const existing = await prisma.studentDocument.findUnique({
      where: { id },
      select: { id: true, studentId: true, verificationStatus: true },
    });
    if (existing) {
      if (existing.studentId !== studentId) {
        throw new Error('Forbidden: Document does not belong to student.');
      }
      if (
        !allowVerificationStatus &&
        ['verified', 'completed'].includes(existing.verificationStatus.toLowerCase())
      ) {
        throw new Error('Forbidden: Verified documents cannot be modified or downgraded by students.');
      }
    }
  }

  const row = id
    ? await prisma.studentDocument.upsert({
        where: { id },
        update: {
          documentType,
          title,
          url,
          storagePath,
          isRequired,
          verificationStatus,
          updatedAt: new Date(),
        },
        create: {
          id,
          studentId,
          documentType,
          title,
          url,
          storagePath,
          isRequired,
          verificationStatus,
        },
      })
    : await prisma.studentDocument.create({
        data: {
          studentId,
          documentType,
          title,
          url,
          storagePath,
          isRequired,
          verificationStatus,
        },
      });

  return mapDocumentRow(row);
}

export async function deleteStudentDocumentById(id: string) {
  await prisma.studentDocument.delete({ where: { id } });
  return { success: true };
}

export async function findAllStudentDocuments() {
  const rows = await prisma.studentDocument.findMany({
    select: {
      id: true,
      studentId: true,
      title: true,
      documentType: true,
      url: true,
      storagePath: true,
      verificationStatus: true,
      updatedAt: true,
    },
    orderBy: { updatedAt: 'desc' },
  });

  return rows.map((d) => ({
    id: d.id,
    student_id: d.studentId,
    title: d.title,
    document_type: d.documentType,
    url: d.url,
    storage_path: d.storagePath,
    verification_status: d.verificationStatus,
    updated_at: d.updatedAt.toISOString(),
  }));
}

export async function updateStudentDocumentVerificationById(id: string, status: string) {
  const row = await prisma.studentDocument.update({
    where: { id },
    data: {
      verificationStatus: status,
      updatedAt: new Date(),
    },
  });
  return mapDocumentRow(row);
}

export async function reviewStudentDocumentAtomic(params: {
  documentId: string;
  status: 'verified' | 'rejected' | 'pending';
  remarks?: string;
  reviewerId?: string;
}) {
  const { documentId, status, remarks, reviewerId } = params;

  return prisma.$transaction(async (tx) => {
    const existing = await tx.studentDocument.findUnique({
      where: { id: documentId },
      include: {
        student: {
          select: { userId: true, name: true },
        },
      },
    });

    if (!existing) {
      throw new Error('Document not found.');
    }

    const updated = await tx.studentDocument.update({
      where: { id: documentId },
      data: {
        verificationStatus: status,
        updatedAt: new Date(),
      },
    });

    if (existing.student?.userId) {
      await tx.notification.create({
        data: {
          userId: existing.student.userId,
          title: `Document ${status === 'verified' ? 'Approved' : status === 'rejected' ? 'Rejected' : 'Under Review'}`,
          message: `Your ${existing.documentType || 'document'} was marked as ${status}.${remarks ? ` Note: ${remarks}` : ''}`,
          type: status === 'rejected' ? 'warning' : 'info',
          isRead: false,
          link: '/profile',
        },
      });
    }

    await tx.auditLog.create({
      data: {
        actorUserId: reviewerId || null,
        entityType: 'student_document',
        entityId: documentId,
        action: `document_verification_${status}`,
        newDataJson: { status, remarks: remarks ?? null },
      },
    });

    return mapDocumentRow(updated);
  });
}

export async function findStudentContextForDocuments(studentId: string) {
  const [studentRow, docRows, noticeRows] = await Promise.all([
    prisma.student.findUnique({
      where: { id: studentId },
      select: {
        id: true,
        year: true,
        department: true,
        profiles: {
          select: {
            specializations: true,
            workModePreference: true,
          },
        },
      },
    }),
    prisma.studentDocument.findMany({
      where: { studentId },
    }),
    prisma.notice.findMany(),
  ]);

  const student = studentRow
    ? {
        id: studentRow.id,
        year: studentRow.year,
        department: studentRow.department,
        student_profiles: studentRow.profiles.map((p) => ({
          specializations: p.specializations,
          work_mode_preference: p.workModePreference,
        })),
      }
    : null;

  return {
    student,
    documents: docRows.map(mapDocumentRow),
    notices: noticeRows.map(mapNoticeRow),
  };
}

export async function insertStudentDocumentsBatch(docs: Record<string, unknown>[]) {
  if (docs.length === 0) return [];
  const created = await prisma.$transaction(
    docs.map((d) =>
      prisma.studentDocument.create({
        data: {
          studentId: String(d.student_id || ''),
          title: String(d.title || 'Untitled'),
          documentType: String(d.document_type || 'Document'),
          url: String(d.url || ''),
          storagePath: (d.storage_path as string | null | undefined) ?? null,
          isRequired: Boolean(d.is_required),
          verificationStatus: String(d.verification_status || 'Not Provided'),
        },
      })
    )
  );
  return created.map(mapDocumentRow);
}

export async function insertSingleStudentDocument(doc: Record<string, unknown>) {
  const driveFileId = (doc.drive_file_id as string | null | undefined) || null;
  const created = await prisma.studentDocument.create({
    data: {
      studentId: String(doc.student_id || ''),
      title: String(doc.title || 'Untitled'),
      documentType: String(doc.document_type || 'Document'),
      url: String(doc.url || ''),
      storagePath: (doc.storage_path as string | null | undefined) ?? driveFileId,
      driveFileId,
      parentFolderId: (doc.parent_folder_id as string | null | undefined) ?? null,
      originalFilename: (doc.original_filename as string | null | undefined) ?? null,
      mimeType: (doc.mime_type as string | null | undefined) ?? null,
      fileSize: typeof doc.file_size === 'number' ? doc.file_size : null,
      category: (doc.category as string | null | undefined) ?? null,
      uploadedByUserId: (doc.uploaded_by_user_id as string | null | undefined) ?? null,
      storageProvider: String(doc.storage_provider || (driveFileId ? 'google_drive' : 'link')),
      isRequired: Boolean(doc.is_required),
      verificationStatus: String(doc.verification_status || 'pending'),
    },
  });
  return mapDocumentRow(created);
}

export async function updateStudentDocumentOwnedByStudent(
  docId: string,
  studentId: string,
  updates: Record<string, unknown>,
  options?: { allowOverwriteVerified?: boolean }
) {
  const existing = await prisma.studentDocument.findFirst({
    where: { id: docId, studentId },
    select: { id: true, verificationStatus: true },
  });
  if (!existing) {
    throw new Error('Document not found or not owned by student.');
  }
  if (
    !options?.allowOverwriteVerified &&
    ['verified', 'completed'].includes(existing.verificationStatus.toLowerCase())
  ) {
    throw new Error('Forbidden: Verified documents cannot be modified or downgraded by students.');
  }

  const driveFileId =
    updates.drive_file_id !== undefined ? ((updates.drive_file_id as string | null) ?? null) : undefined;

  const updated = await prisma.studentDocument.update({
    where: { id: docId },
    data: {
      title: updates.title !== undefined ? String(updates.title) : undefined,
      documentType: updates.document_type !== undefined ? String(updates.document_type) : undefined,
      url: updates.url !== undefined ? String(updates.url) : undefined,
      storagePath:
        updates.storage_path !== undefined ? ((updates.storage_path as string | null) ?? null) : undefined,
      driveFileId,
      parentFolderId:
        updates.parent_folder_id !== undefined ? ((updates.parent_folder_id as string | null) ?? null) : undefined,
      originalFilename:
        updates.original_filename !== undefined ? ((updates.original_filename as string | null) ?? null) : undefined,
      mimeType: updates.mime_type !== undefined ? ((updates.mime_type as string | null) ?? null) : undefined,
      fileSize: typeof updates.file_size === 'number' ? updates.file_size : undefined,
      category: updates.category !== undefined ? ((updates.category as string | null) ?? null) : undefined,
      uploadedByUserId:
        updates.uploaded_by_user_id !== undefined ? ((updates.uploaded_by_user_id as string | null) ?? null) : undefined,
      storageProvider:
        updates.storage_provider !== undefined ? String(updates.storage_provider) : undefined,
      isRequired: updates.is_required !== undefined ? Boolean(updates.is_required) : undefined,
      verificationStatus:
        updates.verification_status !== undefined ? String(updates.verification_status) : undefined,
      updatedAt: new Date(),
    },
  });
  return mapDocumentRow(updated);
}

export async function syncResumeUrlOnProfile(studentId: string, resumeUrl: string) {
  await prisma.studentProfile.updateMany({
    where: { studentId },
    data: { resumeUrl, updatedAt: new Date() },
  });
}

export async function findAdminDocumentsOverviewData() {
  const [studentRows, docRows, noticeRows] = await Promise.all([
    prisma.student.findMany({
      select: {
        id: true,
        name: true,
        registerNumber: true,
        department: true,
        year: true,
        profiles: {
          select: {
            resumeUrl: true,
            specializations: true,
            workModePreference: true,
          },
        },
      },
      orderBy: { name: 'asc' },
    }),
    prisma.studentDocument.findMany({
      select: {
        id: true,
        studentId: true,
        title: true,
        documentType: true,
        url: true,
        storagePath: true,
        verificationStatus: true,
        updatedAt: true,
      },
      orderBy: { updatedAt: 'desc' },
    }),
    prisma.notice.findMany(),
  ]);

  return {
    students: studentRows.map((s) => ({
      id: s.id,
      name: s.name,
      register_number: s.registerNumber,
      department: s.department,
      year: s.year,
      student_profiles: s.profiles.map((p) => ({
        resume_url: p.resumeUrl,
        specializations: p.specializations,
        work_mode_preference: p.workModePreference,
      })),
    })),
    documents: docRows.map((d) => ({
      id: d.id,
      student_id: d.studentId,
      title: d.title,
      document_type: d.documentType,
      url: d.url,
      storage_path: d.storagePath,
      verification_status: d.verificationStatus,
      updated_at: d.updatedAt.toISOString(),
    })),
    notices: noticeRows.map(mapNoticeRow),
  };
}

export async function deleteNoticeById(noticeId: string) {
  await prisma.notice.delete({ where: { id: noticeId } });
}

export async function deleteStudentDocumentsByTitle(title: string) {
  await prisma.studentDocument.deleteMany({ where: { title } });
}

export async function insertDocumentRequestNotice(payload: {
  title: string;
  content: string;
  isPinned?: boolean;
}) {
  const row = await prisma.notice.create({
    data: {
      title: payload.title,
      content: payload.content,
      isPinned: payload.isPinned ?? true,
    },
  });
  return mapNoticeRow(row);
}

export async function updateDocumentRequestNoticeById(
  noticeId: string,
  payload: { title: string; content: string }
) {
  const row = await prisma.notice.update({
    where: { id: noticeId },
    data: {
      title: payload.title,
      content: payload.content,
      updatedAt: new Date(),
    },
  });
  return mapNoticeRow(row);
}
