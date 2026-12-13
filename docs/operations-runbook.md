# Placely — Operations, Monitoring & Recovery Runbook

## 1. Architecture Overview
- **Application Hosting**: **Vercel** (Next.js 16 App Router serverless functions & edge network).
- **Database & Auth**: **Supabase PostgreSQL** + **Supabase Auth** (GoTrue).
  - Application runtime (`DATABASE_URL`): Supabase Transaction Pooler (port `6543`, `?pgbouncer=true`).
  - Prisma migrations (`DIRECT_URL`): Direct PostgreSQL connection (port `5432`).
- **File Storage**: **Google Drive API v3** via service account (no Cloudflare R2).
- **Bot Protection**: **Cloudflare Turnstile** (Cloudflare is used only for Turnstile).
- **Background Jobs**: PostgreSQL `background_jobs` table (`FOR UPDATE SKIP LOCKED`) processed via `POST /api/cron/process-jobs`.

---

## 2. Deployment & Updates
- Production deploys automatically from `main` via **Vercel Git Integration** (running `npm run build`: `prisma generate && next build`).
- Apply database migrations against production using `DIRECT_URL`:
  ```bash
  npx prisma migrate deploy
  ```
- Environment variables are managed in the **Vercel Dashboard** (Project Settings -> Environment Variables).

---

## 3. Health Endpoints
| Endpoint | Purpose | DB Check | Expected Status |
| :--- | :--- | :--- | :--- |
| `GET /api/health/live` | Process liveness | None | `200 OK` (`{"status":"alive"}`) |
| `GET /api/health/ready` | Service readiness | `SELECT 1` (2.5s timeout) | `200 OK` when ready, `503` if DB unreachable |
| `GET /api/health` | Alias for readiness | `SELECT 1` (2.5s timeout) | `200 OK` / `503` |

---

## 4. Log Inspection
- **Application Logs**: Inspect runtime logs in the **Vercel Dashboard** (Deployments -> Logs) or via `vercel logs <deployment-url>`.
- **Database & Auth Logs**: Inspect PostgreSQL and GoTrue logs in the **Supabase Dashboard**.

All server logs emitted by `logStructured` are JSON-formatted with `timestamp`, `severity`, `correlationId`, `operation`, `durationMs`, and redacted error context (tokens, cookies, passwords, emails, and JWTs are masked).

---

## 5. Free-Tier Uptime Monitoring & Alerting Plan
*(Status: Recommended setup — configure externally in UptimeRobot / Better Stack Free Tier and verify alert delivery before declaring active.)*

| Target | Frequency | Threshold | Destination |
| :--- | :--- | :--- | :--- |
| `https://<domain>/api/health/ready` | Every 5 min | 2 consecutive non-200 responses | Admin email / Slack webhook |
| `https://<domain>/api/health/live` | Every 5 min | Connection timeout (>10s) | Admin email |
| Background Job Failures | Admin dashboard / `getInfrastructureMetrics` | `queue.failed > 0` | Admin console |

---

## 6. Database Migration Procedure
1. Back up the database before running migrations (see Section 7).
2. Ensure `DIRECT_URL` points to port `5432`.
3. Run:
   ```bash
   npx prisma migrate status
   npx prisma migrate deploy
   ```
4. Never run `prisma db push` or `prisma migrate reset` against production.

---

## 7. Backup & Restore Verification Procedure
- **Supabase Managed Backups**: On Supabase Free Tier, automated daily backups / PITR are NOT included unless upgraded to Pro. **Manual/scheduled `pg_dump` backups are mandatory on Free Tier.**
- **Google Drive Files**: Stored outside PostgreSQL; retain folder/file backups in Google Workspace/Drive trash & version history.
- **Disposable Restore Test Procedure** (run before relying on any backup):
  ```bash
  # 1. Create logical backup using DIRECT_URL (include both auth and public schemas for RLS policies)
  pg_dump "$DIRECT_URL" --schema=auth --schema=public --format=custom --no-owner --no-acl -f placely_backup.dump

  # 2. Restore into a disposable local/staging PostgreSQL database
  createdb -h 127.0.0.1 -p 54322 -U postgres placely_restore_test
  pg_restore -h 127.0.0.1 -p 54322 -U postgres -d placely_restore_test --no-owner --no-acl placely_backup.dump

  # 3. Verify row counts & drop disposable DB
  psql -h 127.0.0.1 -p 54322 -U postgres -d placely_restore_test -c "SELECT count(*) FROM students; SELECT count(*) FROM applications;"
  dropdb -h 127.0.0.1 -p 54322 -U postgres placely_restore_test
  ```

---

## 8. Rollback, Release Safety & Emergency Recovery
- **Vercel Instant Rollback**:
  - In the **Vercel Dashboard**, select the previous known-good deployment and click **Promote to Production** (or revert the commit on `main` and push).
  - Never drop database columns or delete data during an app rollback; prefer backward-compatible expand-and-contract migrations.
- **Manual GitHub Branch Protection & Supply-Chain Settings**:
  - Enable branch protection on `main`: require pull request before merging, require status check `Type Check, Lint, Migrations, Tests & Build` (`.github/workflows/ci.yml`), and block force pushes.
  - Enable GitHub Dependabot alerts (`.github/dependabot.yml` is configured) and GitHub Secret Scanning / Push Protection.
- **Database Unreachable**: Check Supabase project status, verify `DATABASE_URL` pooler limits in Vercel environment variables, and inspect `/api/health/ready` (`503` vs `200`).
