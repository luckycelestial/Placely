# Placely — Production Findings Review & Remediation Plan

**Target Production Deployment:** `https://career-bridge-seven.vercel.app` (and future custom domain `placely.sece.ac.in`)  
**Current Status:** `NOT READY` (Planning Phase — No code or infrastructure changes made)  
**Verified Commit:** `7b655bc28d5ab51fca11ccc0112da6fa17e922d2` (+ local uncommitted `src/app/api/cron/process-jobs/route.ts` line 5 fix)

---

## 1. Cloudflare Worker & Authoritative Scheduler

- **Evidence:**
  - `workers/placely-worker/wrangler.jsonc:8-15`: defines `triggers.crons: ["*/15 * * * *"]` and `"PLACELY_APP_URL": "http://127.0.0.1:3000"`.
  - `workers/placely-worker/src/index.ts:81-94`: invokes `POST ${env.PLACELY_APP_URL}/api/cron/process-jobs` with `Authorization: Bearer ${env.QUEUE_SECRET_KEY}` (`AbortSignal.timeout(60_000)`).
  - `src/app/api/cron/process-jobs/route.ts:20-31`: authenticates `Authorization: Bearer` using SHA-256 `timingSafeEqual` against `process.env.QUEUE_SECRET_KEY` (matches the Worker 1:1).
  - `src/infrastructure/queue/queue-service.ts:130-151`: `triggerAsyncWorkerWakeup()` reads `process.env.CLOUDFLARE_WORKER_URL` (falls back to `http://127.0.0.1:3000/api/cron/process-jobs` only when `NODE_ENV !== "production"`).
  - Other `127.0.0.1:3000` / `localhost:3000` occurrences in repo: `Caddyfile:4,7`, `scripts/deploy-oci.sh:9-10`, `scripts/rollback-oci.sh:13-14`, `.env.example:30,37`, `playwright.config.ts:20,30`, `scripts/load-test.ts:8,14`, `e2e/helpers/e2e-harness.ts:17` (none used at Vercel runtime).
- **Root Cause:** The Worker was left pointing to `127.0.0.1:3000` and `CLOUDFLARE_WORKER_URL` is unset on Vercel. Adding Vercel Cron alongside the Cloudflare Worker (or OCI crontab) would cause overlapping calls to `runTransientRetentionCleanup(500)` and `processDueErasureOperations()` (`process-jobs/route.ts:34-35`), which lack cross-lambda locks (unlike `claimPendingJobs()` which uses `FOR UPDATE SKIP LOCKED`).
- **Recommended Solution:** Designate **Cloudflare Worker (`workers/placely-worker`) as the single authoritative scheduler** (supports `*/15 * * * *` on Free Tier, matches `QUEUE_SECRET_KEY`, and supports instant `POST /wake` via `CLOUDFLARE_WORKER_URL`). Do **not** add Vercel Cron. Add a PostgreSQL advisory lock (`pg_try_advisory_lock`) around `runTransientRetentionCleanup` and `processDueErasureOperations` for defense-in-depth.
- **Files Likely to Change:** `workers/placely-worker/wrangler.jsonc`, `src/app/api/cron/process-jobs/route.ts` (advisory lock + `export const maxDuration = 60;`).
- **Risk Level:** High (P1) — without it, background jobs, retention cleanup, and erasure outbox do not run on Vercel.
- **Regression Tests Required:** Cron auth test + concurrent `process-jobs` advisory-lock test + `wrangler deploy --dry-run`.
- **Human Configuration / Approval Needed:** **Yes** — deploy Worker via `wrangler secret put QUEUE_SECRET_KEY`, set `PLACELY_APP_URL` to `https://career-bridge-seven.vercel.app`, and set `CLOUDFLARE_WORKER_URL` in Vercel env (disable OCI VM crontab if Vercel becomes primary).

---

## 2. File Uploads (4.5 MB Vercel Serverless Limit)

- **Evidence:**
  - Browser (`src/app/(student)/documents/page.tsx:316,385,768,928,963`) -> `uploadFile()` (`src/shared/api-client/index.ts:88-116`) sends `FormData` to `POST /api/upload`.
  - `src/app/api/upload/route.ts:138-197` reads `req.formData()`, buffers `Buffer.from(await file.arrayBuffer())`, validates magic bytes (`validateFileSignature`, L200), and calls `uploadStudentFile()` (`src/infrastructure/storage/google-drive.storage.ts:18-71`).
  - `src/infrastructure/storage/storage.types.ts:3-25` enforces `2 MB` for avatars, **`5 MB` for resumes (L10)**, and **`5 MB` for documents (L15)**.
- **Root Cause:** Because the entire multipart file passes through `POST /api/upload`, Vercel's hard `4.5 MB` serverless request body limit rejects `4.3–5.0 MB` uploads with `413 FUNCTION_PAYLOAD_TOO_LARGE` before the handler executes.
- **Recommended Solution:** Implement a **two-step Direct-to-Drive Resumable Upload** preserving auth, ownership, and validation without exposing Drive credentials:
  1. `POST /api/upload/init` (tiny JSON payload): authenticates user, checks ownership/verified-doc lock, validates filename/MIME/size (`<= 5 MB`), resolves Drive folder via `folder-manager.ts`, and initiates a Google Drive resumable upload session (`uploadType=resumable` with `Origin` header) returning only the single-use Drive session URL.
  2. Browser `PUT`s the file directly to Google Drive's resumable URL (bypassing Vercel's 4.5 MB limit).
  3. `POST /api/upload/complete` (tiny JSON payload): verifies the uploaded Drive object's size/MIME and reads the first 64 bytes (`Range: bytes=0-63`) to run `validateFileSignature()` before persisting DB metadata (deleting the Drive object if validation fails).
  *(Interim fallback if direct resumable CORS is deferred: temporarily cap `resume`/`document` at `4 MB`.)*
- **Files Likely to Change:** `src/app/api/upload/init/route.ts` (new), `src/app/api/upload/complete/route.ts` (new), `src/infrastructure/storage/google-drive.storage.ts`, `src/shared/api-client/index.ts`.
- **Risk Level:** High (P1).
- **Regression Tests Required:** Unit/integration tests for init auth/ownership/verified-lock, complete magic-byte rejection + Drive cleanup, and E2E `< 5 MB` upload/download.
- **Human Configuration / Approval Needed:** **Yes** — verify Google Drive CORS behavior from `https://career-bridge-seven.vercel.app` during resumable `PUT`.

---

## 3. Server Initialization & Isolated Lambdas

- **Evidence:**
  - `src/server/index.ts:23-31` registers `registerJobHandler("IMPORT_STUDENT_BATCH", ...)` on module evaluation.
  - `src/app/api/rpc/route.ts:6` and (locally fixed) `src/app/api/cron/process-jobs/route.ts:5` import `@/server`.
  - No other routes depend on `registerJobHandler` (`src/infrastructure/queue/queue-service.ts:80,86`).
- **Root Cause:** Importing `@/server` pulls all 9 domain modules (`students`, `placements`, `analytics`, etc.) into the `/api/cron/process-jobs` lambda bundle just to register one handler, increasing cold-start memory/latency.
- **Recommended Solution:** Keep `import "@/server"` as the immediate fix, then refactor handler registration into a lightweight `src/infrastructure/queue/register-handlers.ts` (importing only `bulkCreateStudents`) imported by `queue-service.ts` or `process-jobs/route.ts`.
- **Files Likely to Change:** `src/infrastructure/queue/register-handlers.ts` (new), `src/server/index.ts`, `src/app/api/cron/process-jobs/route.ts`.
- **Risk Level:** Medium-High (P1 if unimported; P3 once decoupled).
- **Regression Tests Required:** Test invoking `runJobProcessingCycle` in a fresh process without importing `@/server` or `/api/rpc`.
- **Human Configuration / Approval Needed:** No (code-only PR + deploy).

---

## 4. In-Memory Singletons & Persistent-Process Assumptions

| Symbol & Location | Classification | Serverless Impact | Durable Alternative |
|---|---|---|---|
| `globalForPrisma.prisma` (`src/infrastructure/database/prisma.ts:4-17`) | Connection singleton | Only cached on `globalThis` when `NODE_ENV !== 'production'` | Cache unconditionally on `globalThis` + use `?connection_limit=1` |
| `globalForSupabase.supabaseClient` (`supabase-browser.ts:8-18`) | Browser client singleton | Safe (runs in browser) | None needed |
| `cachedDriveClient` (`google-drive.client.ts:6-7`) | Connection singleton | Safe per-lambda client reuse | None needed |
| `expectedHostnames` (`turnstile.ts:3-8`) | Harmless config cache | Safe (immutable env parse) | None needed |
| `globalForMetrics.__placelyMetrics` (`metrics.ts:23-49`) | Ephemeral metrics | Per-lambda only; not global | Rely on Vercel Logs / external APM if needed |
| `buckets` Map & `getClientIp()` (`rate-limit.ts:8-45`) | **Critical coordination state** | Resets on cold start; isolated per lambda; trusts spoofable `cf-connecting-ip` | Prefer `x-vercel-forwarded-for`; move to Upstash Redis or Postgres rate-limit table if horizontal abuse protection is needed |
| `inflightRefreshes` / `recentRefreshes` (`session-server.ts:38-39`) | **Coordination state** | Concurrent rotated-token refreshes across 2 lambdas cannot deduplicate | Short-TTL Postgres/Redis refresh lock keyed by token SHA-256 |
| `inFlightFolders` (`folder-manager.ts:16`) | **Coordination state** | Concurrent uncached uploads across lambdas can create duplicate Drive folders | Postgres advisory lock (`pg_advisory_xact_lock`) on folder cache key |
| `cycleInProgress` (`queue-service.ts:543`) | **Coordination state** | Per-lambda only; `claimPendingJobs` safe via `SKIP LOCKED`, cleanup/erasure lack lock | Postgres advisory lock in `process-jobs` |

- **Files Likely to Change:** `src/infrastructure/database/prisma.ts`, `src/shared/security/rate-limit.ts`, `src/infrastructure/storage/folder-manager.ts`, `src/app/api/cron/process-jobs/route.ts`.
- **Risk Level:** Medium (P2).
- **Regression Tests Required:** Concurrent folder creation & concurrent refresh tests.
- **Human Configuration / Approval Needed:** Only if introducing Upstash Redis (requires env vars).

---

## 5. Database Latency & Vercel Function Region

- **Evidence:**
  - `vercel inspect` shows Vercel functions deployed in **`iad1` (US East)**, while Supabase PostgreSQL is in **`ap-south-1` (Mumbai)**.
  - Live `GET /api/health/ready` measured `1.71s` total (`dbLatencyMs: 2397.02` on cold start).
  - `prisma/schema.prisma:7-8` uses `DATABASE_URL` (`:6543?pgbouncer=true`) without `?connection_limit=1`.
- **Root Cause:** Cross-continent network RTT (`iad1` <-> `ap-south-1`) on every Prisma query.
- **Recommended Solution:**
  1. Do **not** migrate the database.
  2. Configure Vercel Function Region to **`bom1` (Mumbai)** (supported as a single function region on Vercel Hobby via Project Settings → Functions → Function Region, or `vercel.json` `"regions": ["bom1"]`).
  3. Append `&connection_limit=1` to Vercel's `DATABASE_URL` and add `export const maxDuration = 30;` (or plan maximum) on `/api/cron/process-jobs`, `/api/sheet-sync`, and `/api/rpc`.
  4. **Repeatable Latency Measurement Protocol (Before & After):**
     Run 15 requests (discard first 2 cold starts, record median/P95 of remaining 13) to `GET https://career-bridge-seven.vercel.app/api/health/ready` and log `dbLatencyMs` + `curl` `time_total` before and after switching `iad1` -> `bom1`.
- **Files Likely to Change:** `vercel.json` (new, `"regions": ["bom1"]`), `src/app/api/{cron/process-jobs,sheet-sync,rpc}/route.ts`.
- **Risk Level:** Medium (P2).
- **Regression Tests Required:** `curl` latency comparison + `npm run test:smoke`.
- **Human Configuration / Approval Needed:** **Yes** — approve `vercel.json` / Vercel Project Settings region change to `bom1` and `DATABASE_URL` `&connection_limit=1`.

---

## 6. Prioritized Implementation Sequence

1. **Step 1 (Human/Config — Immediate):** Confirm Supabase Auth Redirect URL (`https://career-bridge-seven.vercel.app/auth/callback`), Google OAuth Origins, and Cloudflare Turnstile hostname (`career-bridge-seven.vercel.app`); switch Vercel Function Region to `bom1` and append `&connection_limit=1` to Vercel `DATABASE_URL`; run the before/after `/api/health/ready` latency benchmark.
2. **Step 2 (PR 1 — High P1 Fixes):** Commit `src/app/api/cron/process-jobs/route.ts` (`import "@/server"` -> decoupled `register-handlers.ts` + advisory lock), add `vercel.json` (`regions: ["bom1"]`), configure `workers/placely-worker/wrangler.jsonc` (`PLACELY_APP_URL`), and deploy the Cloudflare Worker as the authoritative scheduler.
3. **Step 3 (PR 2 — Upload Architecture):** Implement two-step direct-to-Drive resumable upload (`/api/upload/init` + `/api/upload/complete`) or interim 4 MB cap, plus `NODE_ENV !== "production"` gating on `127.0.0.1` in `src/proxy.ts` CSP and `x-vercel-forwarded-for` in `rate-limit.ts`.
4. **Step 4 (Verification):** Execute the interactive OAuth + Playwright verification plan in `docs/PRODUCTION_TEST_GAPS.md` against `https://career-bridge-seven.vercel.app` using synthetic test accounts.
