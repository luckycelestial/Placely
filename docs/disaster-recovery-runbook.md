# Placely — Disaster Recovery & Business Continuity Runbook

## 1. Backup Infrastructure Inventory

| Component | Backup Mechanism | Frequency | Retention | Restore Tested |
| :--- | :--- | :--- | :--- | :--- |
| **PostgreSQL (Supabase Free Tier)** | Managed backups/PITR **not** included on Free Tier; encrypted `pg_dump` (`auth` + `public` schemas, AES-256-GCM + SHA-256) uploaded off-VM via `scripts/backup-db.sh` -> S3-compatible bucket (Cloudflare R2 / OCI Object Storage) | Daily cron (documented; **not yet installed on OCI**) | 14 remote dumps (`BACKUP_RETENTION_COUNT`) | **Local drill tested** (remote prod restore drill pending live bucket) |
| **Google Drive Documents** | Google Drive Trash (`GOOGLE_DRIVE_DELETE_MODE="trash"` default) + Drive revision history | Continuous (on upload/delete) | 30 days in Drive Trash | Code/metadata tested; live Drive restore requires Workspace console |
| **OCI VM Configuration** | Versioned in Git (`ecosystem.config.cjs`, `Caddyfile`, `scripts/*.sh`) | On commit | Git history | Syntax & PM2/Caddy config verified |
| **Application Code** | Git repository (`luckycelestial/Placely`) + GitHub remote | On commit/push | Unlimited | Verified via clean checkout & `npm run build` |
| **Environment Configuration** | `.env.example` template in Git; secrets stored out-of-band (VM `.env` / password manager) | On change | Out-of-band | Validated by `src/config/env.ts` |
| **Queue / Background Jobs** | Persisted in PostgreSQL `background_jobs` table + 10-minute stale lease recovery (`claimPendingJobs`) | Continuous | 7–30 days (completed/failed) | **Yes** (`tests/queue.test.ts` + DR test) |

---

## 2. Proposed Recovery Objectives (RPO / RTO)
> **Note:** These are *proposed* operational targets. They are **not achieved** until the daily backup cron is installed on the OCI VM and a remote off-VM restore drill succeeds against the configured bucket.

- **Institutional Placement Data** (`students`, `applications`, `offers`, `placement_history`, `audit_logs`, `student_documents`, `user_consents`, `erasure_requests`):
  - **Proposed RPO**: **24 hours** on Supabase Free Tier with daily encrypted `pg_dump` (upgrade to Supabase Pro PITR if campus requires <15 min RPO).
  - **Proposed RTO**: **1–2 hours** (download, verify SHA-256, decrypt, restore into clean PostgreSQL, redeploy/reload app).
- **Transient Operational Data** (`notifications`, `background_jobs`, `drive_folder_cache`):
  - **Proposed RPO**: **24 hours** (folder cache rebuilds automatically on next upload; pending jobs re-run).
  - **Proposed RTO**: **< 30 minutes**.

## 2A. Off-VM Storage Strategy, Encryption & Scheduling
- **Primary Recommended Storage**: **Cloudflare R2** (S3-compatible API, zero egress fees; published free tier offers 10 GB/month storage, 1M Class A ops, 10M Class B ops — subject to Cloudflare account setup and billing-method verification).
- **Alternative Storage**: **OCI Object Storage (S3 Compatibility API)** (published Always Free allocation includes 20 GB Object Storage, subject to OCI tenancy/region eligibility).
- **Scope of `pg_dump`**: Captures `--schema=auth --schema=public --format=custom --no-owner --no-acl`. Supabase-internal schemas (`storage`, `realtime`, `supabase_functions`, `extensions`) are **not** dumped; if migrating to a fresh Supabase project, re-create Auth OAuth providers and Edge/Storage settings separately.
- **Encryption**: Client-side **AES-256-GCM** (`PLCENC01` header + random 16-byte salt + `scryptSync` key derivation + 12-byte IV + 16-byte auth tag) via `scripts/backup-lib.ts`. Keep `BACKUP_ENCRYPTION_KEY` in an out-of-band secrets manager — **never** in the backup bucket or Git.
- **OCI Cron Schedule (Manual Installation Required — Not Pre-Installed)**:
  ```cron
  15 2 * * * cd /home/ubuntu/Placely && set -a && . ./.env && set +a && ./scripts/backup-db.sh >> /var/log/placely-backup.log 2>&1
  ```
- **Off-VM Restore Drill Command**:
  ```bash
  npx tsx scripts/restore-drill.ts --key placely-db-backups/placely_YYYYMMDD_HHMMSS.dump.enc
  ```

---

## 3. Google Drive Document Recovery
- **Deletion Protection**: `GOOGLE_DRIVE_DELETE_MODE` defaults to `"trash"` (`src/infrastructure/storage/storage.config.ts`), moving deleted files to Google Drive Trash (recoverable for 30 days) rather than permanently purging them.
- **Recovery Procedures**:
  1. *Accidentally deleted file*: Restore from Google Drive Trash via Google Workspace / Drive UI; `driveFileId` remains unchanged.
  2. *Missing file reference*: If a file is permanently purged in Drive, `GET /api/upload?fileId=...` fails safely (`404`/`500`) without leaking credentials; admin can mark the `StudentDocument` for re-upload.
  3. *Revoked service-account permissions*: Re-share the root Drive folder (`GOOGLE_DRIVE_ROOT_FOLDER_ID`) with `GOOGLE_SERVICE_ACCOUNT_EMAIL` (Editor) or rotate the service-account key in Google Cloud Console and update `.env` + `pm2 reload placely --update-env`.

---

## 4. Recovery Runbooks

### Scenario A: Application Deployment Failure
- **Prerequisites**: Previous known-good Git commit hash or tag.
- **Actions**: Run `./scripts/rollback-oci.sh <previous-commit>`.
- **Validation**: `GET /api/health/live` (`200`) and `GET /api/health/ready` (`200`).
- **Rollback**: Re-deploy fixed commit via `./scripts/deploy-oci.sh`.

### Scenario B: Database Corruption
- **Prerequisites**: Latest verified `placely_*.dump` from `scripts/backup-db.sh`.
- **Actions**:
  1. Restore the dump into a **new** staging/recovery PostgreSQL database (never overwrite blindly in place).
  2. Verify row counts, `_prisma_migrations`, and RLS (`scripts/restore-drill.ts` pattern).
  3. Switch `DATABASE_URL` / `DIRECT_URL` to the validated database and `pm2 reload placely --update-env`.
- **Validation**: `/api/health/ready` returns `200`, smoke read queries succeed.

### Scenario C: Accidental Student-Data Modification
- **Prerequisites**: Latest `pg_dump` + `audit_logs` entries.
- **Actions**: Restore the dump into a temporary database, export only the affected rows (`students`, `applications`, or `offers`), and apply a targeted `UPDATE` inside a transaction after reviewing `audit_logs` `old_data_json`.
- **Validation**: Verify affected student records match expected state and `recalculateStudentPlacementStatus` if offers/applications changed.

### Scenario D: Complete OCI VM Loss
- **Actions**:
  1. Provision replacement Ubuntu/Oracle Linux ARM/x86 VM (Node.js 20+, PM2, Caddy).
  2. Clone repository (`git clone`), `npm ci --legacy-peer-deps`.
  3. Recreate `.env` securely from out-of-band secrets manager (verify against `.env.example`).
  4. Copy `Caddyfile` -> `/etc/caddy/Caddyfile`, validate (`sudo caddy validate`), and start Caddy.
  5. Run `npx prisma migrate deploy` (if new DB) and `./scripts/deploy-oci.sh`.
  6. Update DNS A/AAAA record or Cloudflare Tunnel origin IP, and verify Cloudflare Worker `PLACELY_APP_URL` points to the new domain.
- **Validation**: `https://<domain>/api/health/ready` returns `200`.

### Scenario E: Google Drive Outage
- **Impact**: Existing applications, offers, drives, and profile edits continue normally; only `/api/upload` (new document uploads/downloads) is unavailable.
- **Actions**: Inform students via admin notice (`Notices`), inspect Drive API quota/status in Google Cloud Console, and retry failed uploads once Drive recovers.

### Scenario F: Credential Compromise
- **Actions**:
  1. Rotate compromised key immediately (`SUPABASE_SERVICE_ROLE_KEY`, `QUEUE_SECRET_KEY`, `SHEET_SYNC_API_KEY`, `TURNSTILE_SECRET`, or Google Service Account private key).
  2. Update `.env` on VM and run `pm2 reload placely --update-env` (and `wrangler secret put QUEUE_SECRET_KEY` for Cloudflare Worker).
  3. Inspect `audit_logs` for unauthorized actions during the exposure window.
