# Placely Storage Architecture

Placely uses a **database-first authorization model** backed by **Google Drive API v3** for binary storage.

---

## 1. Hierarchical Folder Structure

Files are organized lazily on first upload using authoritative PostgreSQL student records:

```text
Root (GOOGLE_DRIVE_ROOT_FOLDER_ID)
└── <Institution> (e.g., SECE from settings / PLACELY_INSTITUTION_NAME)
    └── <Department> (e.g., AI&DS, CSE, ECE, IT)
        └── <Batch> (e.g., 2025-2029)
            └── <Student Name - Register Number> (e.g., Arun - 25AI001)
                ├── Resume/
                ├── Academic Records/
                ├── Certificates/
                ├── Placement Documents/
                └── Profile/
```

- **Lazy provisioning**: Folders are created only when needed during upload (`src/infrastructure/storage/folder-manager.ts`).
- **Concurrency deduplication**: An in-memory lock (`inFlightFolders`) + PostgreSQL unique constraint (`drive_folder_cache(parent_folder_id, folder_name)`) prevents duplicate folders under parallel uploads.
- **Immutable identity**: Each student's `students.drive_folder_id` is stored permanently. Name changes rename the folder in-place; department transfers call `moveStudentFolder()` so existing documents and `driveFileId` references remain intact.

---

## 2. Database & API Integration

- **PostgreSQL (`prisma/schema.prisma`)**:
  - `Student.driveFolderId` stores the student's root Drive folder ID.
  - `StudentDocument` stores `driveFileId`, `parentFolderId`, `originalFilename`, `mimeType`, `fileSize`, `category`, `uploadedByUserId`, `storageProvider`, and `migrationStatus`.
  - `DriveFolderCache` caches Drive folder IDs to avoid scanning Drive on normal requests.
- **API Endpoint (`src/app/api/upload/route.ts`)**:
  - `POST /api/upload`: Authenticates JWT/cookie, resolves `studentId` from DB (never trusts client-supplied student IDs for students), validates size + MIME + magic-byte file signature, uploads or safely replaces (`replaceStudentFile` uploads new before deleting old), logs `AuditLog`, and returns `/api/upload?fileId=<driveFileId>`.
  - `GET /api/upload?fileId=...`: Authenticates caller, verifies DB ownership (`student_documents` / `users.avatar_url` / `student_profiles.resume_url`), and streams the file directly from Google Drive with `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`.
  - `DELETE /api/upload?fileId=...`: Verifies ownership, trashes/deletes the Drive file per `GOOGLE_DRIVE_DELETE_MODE`, and records `AuditLog`.

---

## 3. Security Guarantees

- **Zero public sharing links**: No file or folder ever receives `"anyone with the link"` permissions.
- **No arbitrary file ID access**: `GET` and `DELETE` only serve `driveFileId`s referenced in PostgreSQL and owned by the caller (or accessible to `staff`/`admin`).
- **Rate limiting**: Upload (`30/min`), download (`120/min`), and delete (`30/min`) are rate-limited per IP.
