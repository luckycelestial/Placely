# Placely — Vercel Production Issues Tracker

**Target Deployment:** `https://career-bridge-seven.vercel.app`  
**Audit Date:** 2026-12-10

---

## PROD-001 (P1 — High): No `vercel.json` Cron Schedule & Worker URL Points to `127.0.0.1`
- **Description:** `vercel.json` does not exist, so `/api/cron/process-jobs` is never triggered automatically by Vercel. Meanwhile `workers/placely-worker/wrangler.jsonc:14` still sets `PLACELY_APP_URL: "http://127.0.0.1:3000"`.
- **Root Cause:** Deployment was originally configured for OCI VM crontab (`127.0.0.1:3000`).
- **Affected Component:** `vercel.json` (missing), `workers/placely-worker/wrangler.jsonc:14`, `src/app/api/cron/process-jobs/route.ts`.
- **Recommended Fix:** Either configure `workers/placely-worker/wrangler.jsonc` with `PLACELY_APP_URL = "https://career-bridge-seven.vercel.app"` and deploy the Worker, or add `vercel.json` `crons` (supporting `CRON_SECRET` alongside `QUEUE_SECRET_KEY`).
- **Status:** **IMPLEMENTED LOCALLY** (`workers/placely-worker/wrangler.jsonc:14` updated to `https://career-bridge-seven.vercel.app`; Worker deployment & `CLOUDFLARE_WORKER_URL` require human action).

## PROD-002 (P1 — High): `IMPORT_STUDENT_BATCH` Handler Missing in Isolated `/api/cron/process-jobs` Lambda
- **Description:** `src/app/api/cron/process-jobs/route.ts` imported `@/infrastructure/queue` without importing `@/server`, whereas `registerJobHandler("IMPORT_STUDENT_BATCH", ...)` only executes in `src/server/index.ts:23` (imported only by `/api/rpc/route.ts`).
- **Root Cause:** Serverless route-level bundling isolates `/api/cron/process-jobs` from `/api/rpc`.
- **Affected Component:** `src/app/api/cron/process-jobs/route.ts:5`.
- **Recommended Fix:** Import `@/server` in `src/app/api/cron/process-jobs/route.ts`.
- **Status:** **IMPLEMENTED & LOCALLY VERIFIED** (`src/server/register-job-handlers.ts` decoupled; imported by `src/app/api/cron/process-jobs/route.ts:5` and `src/server/index.ts`; pending deploy).

## PROD-003 (P1 — High): `POST /api/upload` 5 MB Limit Exceeds Vercel's 4.5 MB Serverless Body Limit
- **Description:** `src/infrastructure/storage/storage.types.ts:10,15` sets `maxBytes = 5 * 1024 * 1024` (5 MB) for resumes and documents, buffered through `POST /api/upload/route.ts:138,197`. Vercel Serverless Functions reject request bodies > `4.5 MB` with `413 FUNCTION_PAYLOAD_TOO_LARGE`.
- **Root Cause:** Proxy upload through Next.js API route instead of direct-to-Drive resumable upload or `<= 4 MB` cap.
- **Affected Component:** `src/infrastructure/storage/storage.types.ts:10,15`, `src/app/api/upload/route.ts`.
- **Recommended Fix:** Lower `resume`/`document` `maxBytes` to `4 * 1024 * 1024` (4 MB) for serverless compatibility, or implement direct-to-Drive signed/resumable upload.
- **Status:** **IMPLEMENTED & LOCALLY VERIFIED** (two-step resumable upload `/api/upload/init` + `/api/upload/complete` + `upload-ticket.ts` implemented and tested; pending deploy & live Drive CORS verification).

## PROD-004 (P2 — Medium): Vercel Functions Deployed in `iad1` (US East) vs Supabase in `ap-south-1` (Mumbai)
- **Description:** `vercel inspect` shows lambdas deployed in `iad1` while Supabase PostgreSQL is in `ap-south-1`, resulting in `1.71s–2.40s` `/api/health/ready` latency.
- **Root Cause:** Default Vercel project function region (`iad1`).
- **Affected Component:** Vercel project settings / `vercel.json` (`regions: ["bom1"]`).
- **Recommended Fix:** Configure function region to `bom1` (Mumbai) in Vercel Project Settings or `vercel.json`.
- **Status:** **IMPLEMENTED LOCALLY** (`vercel.json` added with `"regions": ["bom1"]`; pending deploy & before/after benchmark).

## PROD-005 (P2 — Medium): Missing `maxDuration` on Long-Running Routes & Missing `connection_limit=1`
- **Description:** `/api/cron/process-jobs`, `/api/sheet-sync`, and `/api/rpc` lack `export const maxDuration`, and `DATABASE_URL` does not document `?connection_limit=1` for serverless pooling.
- **Root Cause:** Designed for persistent single-instance Node server.
- **Affected Component:** `src/app/api/{cron/process-jobs,sheet-sync,rpc}/route.ts`, `DATABASE_URL`.
- **Recommended Fix:** Export explicit `maxDuration` where supported and append `connection_limit=1` to serverless `DATABASE_URL` if lambda concurrency scales.
- **Status:** **IMPLEMENTED LOCALLY** (`maxDuration = 60` + Postgres `cron_maintenance_lease` added in `process-jobs/route.ts`; `&connection_limit=1` documented in `.env.example`, pending Vercel env update).

## PROD-006 (P2 — Medium): Per-Lambda In-Memory Singletons & Spoofable `cf-connecting-ip` Header
- **Description:** `rate-limit.ts:8`, `session-server.ts:38-39`, `folder-manager.ts:16`, and `metrics.ts:23` use module-level Maps/sets that do not share state across Vercel lambdas. Additionally, `rate-limit.ts:33` trusts `cf-connecting-ip` first, which is spoofable when Vercel is accessed directly without Cloudflare in front.
- **Root Cause:** Single-instance PM2 assumptions.
- **Affected Component:** `src/shared/security/rate-limit.ts:8-45`, `src/modules/auth/services/session-server.ts:38-39`, `src/infrastructure/storage/folder-manager.ts:16`.
- **Recommended Fix:** Prefer `x-vercel-forwarded-for` / `x-real-ip` when not behind Cloudflare, and consider Upstash/Supabase-backed rate limiting & refresh locking if scaling horizontally.
- **Status:** **PARTIALLY IMPLEMENTED** (`x-vercel-forwarded-for` prioritization implemented & tested in `rate-limit.ts`; durable Redis rate-limit/refresh lock deferred unless horizontal scaling demands it).

## PROD-007 (P2 — Medium): `npm audit --omit=dev` Fails on `exceljs@4.4.0` Transitive Advisories
- **Description:** `exceljs@4.4.0` pulls `unzipper <=0.12.3` (High, Zip Slip), `glob <=14.0.5`, and `uuid <11.1.1`.
- **Root Cause:** Upstream `exceljs` dependency tree.
- **Affected Component:** `package.json:21`.
- **Recommended Fix:** Keep `exceljs` strictly in-memory (`load(buffer)` / `writeBuffer()`) and track upstream replacement or formal risk acceptance.
- **Status:** **OPEN**.

## PROD-008 (P3 — Low): Production CSP Includes `127.0.0.1` & Institutional Placeholders on `/privacy`, `/terms`
- **Description:** `src/proxy.ts:61` includes `http://127.0.0.1:54321 ws://127.0.0.1:*` in `connect-src`, and `/privacy` & `/terms` retain `[INSTITUTION NAME]` / contact placeholders.
- **Root Cause:** Unconditional CSP string and pending institutional legal copy.
- **Affected Component:** `src/proxy.ts:61`, `src/app/{privacy,terms}/page.tsx`, `src/modules/compliance/constants/policies.ts`.
- **Recommended Fix:** Gate `127.0.0.1` CSP on `NODE_ENV !== "production"` and populate institutional details.
- **Status:** **PARTIALLY IMPLEMENTED** (`src/proxy.ts` CSP updated & verified to omit `127.0.0.1` in production; institutional placeholders on `/privacy`, `/terms` still await human copy).
