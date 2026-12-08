# Cloudflare R2 to Google Drive Migration Record

## Phase 0 Audit Finding

Before removing Cloudflare R2 from the application, the repository and live infrastructure were audited:

1. **Cloudflare R2 Bucket (`placely`)**: `ListObjectsV2` returned **`0` objects** (`R2_OBJECT_COUNT: 0`).
2. **PostgreSQL `student_documents`**: `0` active rows referencing R2 objects.
3. **PostgreSQL `users.avatar_url`**: `0` rows referencing R2 objects.
4. **PostgreSQL `student_profiles.resume_url`**: `120` seeded placeholder URLs (`https://storage.institution.edu/resumes/...`), no real R2 files.

Because **no real student files existed in Cloudflare R2**, no binary data migration was required before switching `/api/upload` and `src/infrastructure/storage/` to Google Drive.

---

## Application Code Removed

- Deleted `src/infrastructure/storage/r2.ts` and `src/infrastructure/storage/types.ts`.
- Uninstalled `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` from `package.json`.
- Replaced `uploadFileToR2`, `getSignedDownloadUrl`, and `deleteFileFromR2` in `src/shared/api-client/index.ts` with provider-independent `uploadFile`, `downloadFile`, and `deleteFile`.
- Removed `CLOUDFLARE_R2_*` and `NEXT_PUBLIC_R2_PUBLIC_URL` from `.env` and `.env.local`.
- Retained `workers/placely-worker/` (background cron relay) and Cloudflare Turnstile as they are unrelated to R2 object storage.

---

## Ongoing Reconciliation

To verify consistency between PostgreSQL `student_documents` and Google Drive at any time, run:

```bash
npx tsx --conditions=react-server scripts/reconcile-drive-storage.ts
```

This checks every `storageProvider = 'google_drive'` record for missing, trashed, or size-mismatched files without modifying data.
