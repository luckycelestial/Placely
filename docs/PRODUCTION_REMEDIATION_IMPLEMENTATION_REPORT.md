# Placely — Production Remediation Implementation Report

**Target Production URL:** `https://career-bridge-seven.vercel.app`  
**Implementation Date:** 2026-12-10  
**Base Commit:** `7b655bc28d5ab51fca11ccc0112da6fa17e922d2` (branch `all`)  
**Deployment Status:** Implemented & locally verified only — **NOT deployed to production** (awaiting human deployment authorization).

---

## 1. Status Separation

| Category | Items |
|---|---|
| **Implemented (Local Working Tree)** | `vercel.json` (`bom1`), `wrangler.jsonc` (`PLACELY_APP_URL`), `prisma.ts` unconditional `globalThis` singleton, `.env.example` `connection_limit=1`, `src/server/register-job-handlers.ts`, `src/app/api/cron/process-jobs/route.ts` (`maxDuration = 60`, DB maintenance lease), two-step Direct-to-Drive upload (`/api/upload/init`, `/api/upload/complete`, `upload-ticket.ts`, client `uploadFile()`), `rate-limit.ts` (`x-vercel-forwarded-for`), `src/proxy.ts` (prod CSP without `127.0.0.1` + `https://www.googleapis.com`), `tests/production-remediation.test.ts` |
| **Locally Verified** | `npx tsc --noEmit` (Exit 0), `npm run lint -- --quiet` (Exit 0), `npm test` (**123 / 123 passed**, `fail: 0`, `skipped: 0`), `npm run build` (Exit 0) |
| **Deployed** | None (held per safety rules) |
| **Production Verified** | Previous smoke test only (`https://career-bridge-seven.vercel.app` `/api/health/ready` `200`, unauth `401`/`403` checks) |
| **Blocked / Human Action Required** | Cloudflare Worker deployment (`wrangler secret put QUEUE_SECRET_KEY` + `CLOUDFLARE_WORKER_URL` in Vercel), Vercel `DATABASE_URL` `&connection_limit=1`, Supabase/Google OAuth/Turnstile allowlist confirmation, interactive OAuth & Drive CORS verification |

---

## 2. Files Added & Modified

- **Added:**
  - `vercel.json` — configures `"regions": ["bom1"]` (Mumbai) without adding Vercel Cron.
  - `src/server/register-job-handlers.ts` — decouples `IMPORT_STUDENT_BATCH` registration from `src/server/index.ts`.
  - `src/infrastructure/storage/upload-ticket.ts` — HMAC-SHA256 signed, 15-minute TTL capability tickets for resumable uploads.
  - `src/app/api/upload/_shared.ts` — shared MIME resolution, Drive file ID validation, and ownership/verified-lock checks.
  - `src/app/api/upload/init/route.ts` — authenticates caller, checks consent/ownership/limits (`<= 5 MB`), initiates Google Drive resumable upload session, and returns `{ uploadUrl, ticket }`.
  - `src/app/api/upload/complete/route.ts` — verifies ticket signature/ownership/replay (`ticketJti`), checks Drive metadata (`parents`, `size`), validates magic bytes via `readDriveFileHeaderBytes(fileId, 64)`, cleans up rejected/replaced files, and logs audit entry.
  - `tests/production-remediation.test.ts` — 7 new unit/integration tests covering handler registration, upload tickets, resumable session `Origin` & URL validation, header-byte reads, `/api/upload/{init,complete}` auth/size/MIME/forged/cross-user checks, `x-vercel-forwarded-for`, and production CSP.
- **Modified:**
  - `workers/placely-worker/wrangler.jsonc` — updated `PLACELY_APP_URL` from `http://127.0.0.1:3000` to `https://career-bridge-seven.vercel.app`.
  - `src/infrastructure/database/prisma.ts` — caches `globalForPrisma.prisma = prisma` unconditionally (including `NODE_ENV=production`).
  - `.env.example` — documents `?pgbouncer=true&connection_limit=1` on `DATABASE_URL` for Vercel serverless pooling.
  - `src/server/index.ts` — imports `ensureJobHandlersRegistered` from `@/server/register-job-handlers`.
  - `src/app/api/cron/process-jobs/route.ts` — imports `@/server/register-job-handlers`, exports `runtime = "nodejs"`, `dynamic = "force-dynamic"`, `maxDuration = 60`, and wraps `runTransientRetentionCleanup` + `processDueErasureOperations` in an atomic PostgreSQL lease (`settings.setting_key = 'cron_maintenance_lease'`, 120s TTL).
  - `src/infrastructure/storage/google-drive.client.ts` & `google-drive.storage.ts` & `index.ts` — added `getDriveAccessToken`, `createResumableUploadSession`, and `readDriveFileHeaderBytes`.
  - `src/shared/api-client/index.ts` — updated `uploadFile()` to use `/api/upload/init` -> direct Drive `PUT` -> `/api/upload/complete`, with `<= 4 MB` fallback to `/api/upload`.
  - `src/shared/security/rate-limit.ts` — prioritizes `x-vercel-forwarded-for` and ignores spoofable `cf-connecting-ip` when `VERCEL === "1"`.
  - `src/proxy.ts` — omits `127.0.0.1` from CSP `connect-src` in `NODE_ENV === "production"` and adds `https://www.googleapis.com`.

---

## 3. Architectural Decisions & Singleton Inventory (Stage 4)

- **Authoritative Scheduler:** `workers/placely-worker` (`*/15 * * * *`) with `QUEUE_SECRET_KEY` SHA-256 Bearer auth. No Vercel Cron added.
- **Database Pooling:** Uses Supabase Transaction Pooler (`:6543?pgbouncer=true&connection_limit=1`) at runtime; `:5432` `DIRECT_URL` reserved for migrations/backups. Atomic lease in `public.settings` avoids session-level `pg_try_advisory_lock` pitfalls over PgBouncer.
- **Module-Level Singletons Reviewed:**
  1. `globalForPrisma.prisma` (`prisma.ts`): connection singleton — now cached in production too.
  2. `globalForSupabase.supabaseClient` (`supabase-browser.ts`): browser client singleton — safe.
  3. `cachedDriveClient` (`google-drive.client.ts`): Drive client singleton — safe per-lambda.
  4. `expectedHostnames` (`turnstile.ts`): immutable env config `Set` — safe.
  5. `globalForMetrics.__placelyMetrics` (`metrics.ts`): per-lambda ephemeral metrics — acceptable.
  6. `buckets` Map (`rate-limit.ts`): per-lambda rate-limit state; `getClientIp` hardened with `x-vercel-forwarded-for`. Durable Redis/DB recommended only if horizontal burst abuse occurs.
  7. `inflightRefreshes` / `recentRefreshes` (`session-server.ts`): per-lambda refresh deduplication; durable lock deferred unless multi-lambda token rotation races are observed.
  8. `inFlightFolders` (`folder-manager.ts`): per-lambda promise dedupe backed by `driveFolderCache` unique constraint.
  9. `cycleInProgress` (`queue-service.ts`): per-lambda guard; cross-lambda safety ensured by `FOR UPDATE SKIP LOCKED` + `cron_maintenance_lease`.
- **ExcelJS Security Advisories (Stage 6):** Verified `4.4.0` is the latest stable release (`npm view exceljs dist-tags` -> `latest: 4.4.0`; `npm audit fix --force` would breaking-downgrade to `1.7.0`). Placely uses `exceljs` strictly in-memory (`load(buffer)` / `writeBuffer()`) and never extracts zip paths to disk, mitigating the `unzipper` Zip Slip vector.

---

## 4. Manual Configuration, Deployment & Rollback

### Manual Actions Before/During Deploy
1. In Vercel Project Settings (`Production`), append `&connection_limit=1` to `DATABASE_URL` and add `CLOUDFLARE_WORKER_URL` (after deploying Worker).
2. Confirm Supabase Redirect URL (`https://career-bridge-seven.vercel.app/auth/callback`), Google OAuth origin, and Cloudflare Turnstile hostname (`career-bridge-seven.vercel.app`).
3. Deploy Cloudflare Worker from `workers/placely-worker/`:
   - `npx wrangler secret put QUEUE_SECRET_KEY`
   - `npx wrangler deploy`
4. Deploy Next.js app (only when authorized): `git push origin all` (or `vercel deploy --prod`).
5. Run before/after `/api/health/ready` latency benchmark (`iad1` -> `bom1`).

### Rollback Instructions
- **Vercel:** `vercel rollback` (or `vercel promote <previous-deployment-url>`).
- **Cloudflare Worker:** `npx wrangler rollback` inside `workers/placely-worker/`.
- **Git:** `git revert <commit>` and redeploy.
