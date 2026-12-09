# Placely — Operations, Monitoring & Recovery Runbook

## 1. Architecture Overview
- **Application**: Next.js 16 (`next start -p 3000`) managed by PM2 (`ecosystem.config.cjs`).
- **Reverse Proxy & TLS**: Caddy (`Caddyfile`) terminating HTTPS and proxying to `127.0.0.1:3000`.
- **Database & Auth**: Supabase PostgreSQL + Supabase Auth (GoTrue).
  - Application runtime (`DATABASE_URL`): Supabase Transaction Pooler (port `6543`, `?pgbouncer=true`).
  - Prisma migrations (`DIRECT_URL`): Direct PostgreSQL connection (port `5432`).
- **Background Jobs**: PostgreSQL `background_jobs` table (`FOR UPDATE SKIP LOCKED`) triggered every 15 minutes by `workers/placely-worker` (Cloudflare Worker) via `POST /api/cron/process-jobs`.

---

## 2. Initial Deployment & Reload
```bash
# 1. Install & build
npm ci --legacy-peer-deps
npx prisma generate
npx prisma migrate deploy   # Uses DIRECT_URL
npm run build

# 2. Start or gracefully reload via PM2
pm2 start ecosystem.config.cjs --env production
pm2 reload placely --update-env
pm2 save
```

### Graceful Shutdown
- PM2 sends `SIGINT`/`SIGTERM` with `kill_timeout: 10000` (10 seconds).
- `src/infrastructure/database/prisma.ts` registers `SIGTERM`/`SIGINT` handlers to call `prisma.$disconnect()`.
- Single-instance fork mode (`instances: 1`, `max_memory_restart: "750M"`) prevents restart loops and preserves in-memory single-flight refresh deduplication and rate limiting.

---

## 3. Health Endpoints
| Endpoint | Purpose | DB Check | Expected Status |
| :--- | :--- | :--- | :--- |
| `GET /api/health/live` | Process liveness | None | `200 OK` (`{"status":"alive"}`) |
| `GET /api/health/ready` | Service readiness | `SELECT 1` (2.5s timeout) | `200 OK` when ready, `503` if DB unreachable |
| `GET /api/health` | Alias for readiness | `SELECT 1` (2.5s timeout) | `200 OK` / `503` |

---

## 4. Log Inspection
```bash
# Application structured JSON logs (PM2)
pm2 logs placely --lines 200

# Caddy HTTP access logs & TLS status
sudo journalctl -u caddy -n 100 --no-pager
sudo tail -n 100 /var/log/caddy/placely-access.log
```
All server logs emitted by `logStructured` are JSON-formatted with `timestamp`, `severity`, `correlationId`, `operation`, `durationMs`, and redacted error context (tokens, cookies, passwords, emails, and JWTs are masked).

---

## 5. Free-Tier Uptime Monitoring & Alerting Plan
*(Status: Recommended setup — configure externally in UptimeRobot / Better Stack Free Tier and verify alert delivery before declaring active.)*

| Target | Frequency | Threshold | Destination |
| :--- | :--- | :--- | :--- |
| `https://<domain>/api/health/ready` | Every 5 min | 2 consecutive non-200 responses | Admin email / Slack webhook |
| `https://<domain>/api/health/live` | Every 5 min | Connection timeout (>10s) | Admin email |
| SSL Certificate Expiry | Daily | < 14 days remaining | UptimeRobot / Caddy logs |
| VM Disk & Memory (`df -h`, `free -m`) | Every 15 min (host cron) | Disk > 85% or RAM > 90% | Admin alert |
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
- **Automated Deploy & Rollback Scripts**:
  - Deploy: `./scripts/deploy-oci.sh [commit-or-tag]` (set `APPLY_MIGRATIONS=true` only after verifying a backup). Note: single-instance PM2 fork mode (`instances: 1`) has a brief restart window (~1–3s) during reload.
  - Rollback: `./scripts/rollback-oci.sh <previous-commit-or-tag>` (rolls back application code without dropping database columns or deleting data; prefer backward-compatible expand-and-contract migrations).
- **Manual GitHub Branch Protection & Supply-Chain Settings**:
  - Enable branch protection on `main` and `all`: require pull request before merging, require status check `Type Check, Lint, Migrations, Tests & Build` (`.github/workflows/ci.yml`), and block force pushes.
  - Enable GitHub Dependabot alerts (`.github/dependabot.yml` is configured) and GitHub Secret Scanning / Push Protection (free for public repos; GitHub Advanced Security required for private repos).
- **SSL Renewal**: Caddy automatically renews Let's Encrypt / ZeroSSL certificates (`sudo caddy validate --config /etc/caddy/Caddyfile` && `sudo systemctl reload caddy`).
- **Database Unreachable**: Check Supabase project status, verify `DATABASE_URL` pooler limits, and inspect `/api/health/ready` (`503` vs `200`).
