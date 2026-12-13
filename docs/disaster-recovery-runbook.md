# Placely — Disaster Recovery & Business Continuity Runbook

## 1. Backup Infrastructure Inventory

| Component | Backup Mechanism | Frequency | Retention | Restore Tested |
| :--- | :--- | :--- | :--- | :--- |
| **PostgreSQL (Supabase Free Tier)** | Managed backups/PITR **not** included on Free Tier; encrypted `pg_dump` (`auth` + `public` schemas, AES-256-GCM + SHA-256) via `scripts/backup-db.sh` (or local replica via `npm run db:pull-prod`) | Manual / scheduled external runner | 14 remote dumps (`BACKUP_RETENTION_COUNT`) | **Local drill tested** |
| **Google Drive Documents** | Google Drive Trash (`GOOGLE_DRIVE_DELETE_MODE="trash"` default) + Drive revision history | Continuous (on upload/delete) | 30 days in Drive Trash | Code/metadata tested; live Drive restore requires Google Drive UI |
| **Vercel Hosting & Config** | Deployed on Vercel from Git (`main`); `vercel.json` / `next.config.*` versioned in Git | On commit/push | Unlimited | Verified via Vercel production builds |
| **Application Code** | Git repository (`luckycelestial/Placely`) + GitHub remote | On commit/push | Unlimited | Verified via clean checkout & `npm run build` |
| **Environment Configuration** | `.env.example` template in Git; production secrets stored in Vercel Dashboard | On change | Vercel Dashboard / out-of-band | Validated by `src/config/env.ts` |
| **Queue / Background Jobs** | Persisted in PostgreSQL `background_jobs` table + 10-minute stale lease recovery (`claimPendingJobs`) | Continuous | 7–30 days (completed/failed) | **Yes** (`tests/queue.test.ts` + DR test) |

---

## 2. Proposed Recovery Objectives (RPO / RTO)
> **Note:** These are *proposed* operational targets. On Supabase Free Tier, automated PITR is unavailable; backups rely on running `scripts/backup-db.sh` (or `npm run db:pull-prod` for local snapshots).

- **Institutional Placement Data** (`students`, `applications`, `offers`, `placement_history`, `audit_logs`, `student_documents`, `user_consents`, `erasure_requests`):
  - **Proposed RPO**: **24 hours** on Supabase Free Tier with daily encrypted `pg_dump` (upgrade to Supabase Pro PITR if campus requires <15 min RPO).
  - **Proposed RTO**: **1–2 hours** (download, verify SHA-256, decrypt, restore into clean PostgreSQL, redeploy/reload app).
- **Transient Operational Data** (`notifications`, `background_jobs`, `drive_folder_cache`):
  - **Proposed RPO**: **24 hours** (folder cache rebuilds automatically on next upload; pending jobs re-run).
  - **Proposed RTO**: **< 30 minutes**.

## 2A. Backup Storage, Encryption & Scheduling
- **Production Stack**: Deployed on **Vercel**, using **Supabase** for PostgreSQL/Auth, **Google Drive** for file storage, and **Cloudflare Turnstile** only for bot protection (no OCI VM, no Cloudflare R2).
- **Scope of `pg_dump`**: Captures `--schema=auth --schema=public --format=custom --no-owner --no-acl`. Supabase-internal schemas (`storage`, `realtime`, `supabase_functions`, `extensions`) are **not** dumped; if migrating to a fresh Supabase project, re-create Auth OAuth providers and Edge/Storage settings separately.
- **Encryption**: Client-side **AES-256-GCM** (`PLCENC01` header + random 16-byte salt + `scryptSync` key derivation + 12-byte IV + 16-byte auth tag) via `scripts/backup-lib.ts`. Keep `BACKUP_ENCRYPTION_KEY` in an out-of-band secrets manager — **never** in the backup bucket or Git.
- **Local Production Snapshot**:
  ```bash
  PROD_DIRECT_URL="postgresql://postgres:<password>@db.<ref>.supabase.co:5432/postgres" npm run db:pull-prod
  ```
- **Encrypted Off-Site Restore Drill Command**:
  ```bash
  npx tsx scripts/restore-drill.ts --key placely-db-backups/placely_YYYYMMDD_HHMMSS.dump.enc
  ```

---

## 3. Google Drive Document Recovery
- **Deletion Protection**: `GOOGLE_DRIVE_DELETE_MODE` defaults to `"trash"` (`src/infrastructure/storage/storage.config.ts`), moving deleted files to Google Drive Trash (recoverable for 30 days) rather than permanently purging them.
- **Recovery Procedures**:
  1. *Accidentally deleted file*: Restore from Google Drive Trash via Google Workspace / Drive UI; `driveFileId` remains unchanged.
  2. *Missing file reference*: If a file is permanently purged in Drive, `GET /api/upload?fileId=...` fails safely (`404`/`500`) without leaking credentials; admin can mark the `StudentDocument` for re-upload.
  3. *Revoked service-account permissions*: Re-share the root Drive folder (`GOOGLE_DRIVE_ROOT_FOLDER_ID`) with `GOOGLE_SERVICE_ACCOUNT_EMAIL` (Editor) or rotate the service-account key in Google Cloud Console, update the Vercel environment variable, and redeploy.

---

## 4. Recovery Runbooks

### Scenario A: Application Deployment Failure
- **Prerequisites**: Previous known-good Vercel deployment or Git commit hash.
- **Actions**: Promote the previous healthy deployment in the **Vercel Dashboard** (Instant Rollback) or `git revert` on `main` and push.
- **Validation**: `GET /api/health/live` (`200`) and `GET /api/health/ready` (`200`).
- **Rollback**: Redeploy fixed commit to `main`.

### Scenario B: Database Corruption
- **Prerequisites**: Latest verified `placely_*.dump` from `scripts/backup-db.sh`.
- **Actions**:
  1. Restore the dump into a **new** staging/recovery PostgreSQL database (never overwrite blindly in place).
  2. Verify row counts, `_prisma_migrations`, and RLS (`scripts/restore-drill.ts` pattern).
  3. Update `DATABASE_URL` / `DIRECT_URL` in **Vercel Dashboard** Environment Variables and trigger a redeploy.
- **Validation**: `/api/health/ready` returns `200`, smoke read queries succeed.

### Scenario C: Accidental Student-Data Modification
- **Prerequisites**: Latest `pg_dump` + `audit_logs` entries.
- **Actions**: Restore the dump into a temporary database, export only the affected rows (`students`, `applications`, or `offers`), and apply a targeted `UPDATE` inside a transaction after reviewing `audit_logs` `old_data_json`.
- **Validation**: Verify affected student records match expected state and `recalculateStudentPlacementStatus` if offers/applications changed.

### Scenario D: Vercel Project / Hosting Recovery
- **Actions**:
  1. Re-link the GitHub repository (`luckycelestial/Placely`, branch `main`) in Vercel.
  2. Restore all required environment variables from your secrets manager (verified against `.env.example`).
  3. Ensure `npx prisma migrate deploy` has been run against the target Supabase `DIRECT_URL`.
  4. Trigger a production deployment and verify DNS/custom domain settings.
- **Validation**: `https://<domain>/api/health/ready` returns `200`.

### Scenario E: Google Drive Outage
- **Impact**: Existing applications, offers, drives, and profile edits continue normally; only `/api/upload` (new document uploads/downloads) is unavailable.
- **Actions**: Inform students via admin notice (`Notices`), inspect Drive API quota/status in Google Cloud Console, and retry failed uploads once Drive recovers.

### Scenario F: Credential Compromise
- **Actions**:
  1. Rotate compromised key immediately (`SUPABASE_SERVICE_ROLE_KEY`, `QUEUE_SECRET_KEY`, `SHEET_SYNC_API_KEY`, `TURNSTILE_SECRET`, or Google Service Account private key).
  2. Update the rotated secret in **Vercel Dashboard** Environment Variables and redeploy.
  3. Inspect `audit_logs` for unauthorized actions during the exposure window.
