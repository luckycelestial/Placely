# Placely — Complete Production Breakage & Reliability Audit

**Audit Date:** 2026-12-13  
**Repository:** `/home/luckycelestial/Pavithran/Placely`  
**Stack:** Next.js 16.4.6 (App Router + Proxy), React 19.2.4, Prisma 6.19.3, PostgreSQL (Supabase), Google Drive API, Cloudflare Turnstile & Cloudflare Worker (`placely-worker`), Vercel (`bom1`) / OCI VM (`Caddyfile`, `ecosystem.config.cjs`).

---

## A. Executive Summary

Placely has a strong security and reliability foundation in several critical areas (parameterized SQL queries, `FOR UPDATE` row locking on application/erasure transitions, strict RPC allowlist + Zod schemas, HttpOnly cookie session refresh with single-flight deduplication, PostgreSQL RLS hardening, and magic-byte upload validation). However, an independent, end-to-end audit of the entire codebase uncovered **6 P0/P1 production-breaking or security-critical bugs**—all of which have now been **fixed and verified with regression tests**—along with **remaining architectural, scalability, schema, dependency, and operational gaps** that require infrastructure configuration or future schema migrations before unrestricted public production traffic.

### What Was Fixed During This Audit
1. **AUD-001 (CRITICAL — Fixed):** `setOfferJoiningDate` allowed any authenticated student to **forge/mint an arbitrary `Offer` record** (`prisma.offer.upsert`) for any `driveId`, `companyId`, and `packageCtc`, and crashed with HTTP 500 on invalid dates. Fixed to require an existing, non-deleted, non-revoked, non-declined offer and valid date.
2. **AUD-002 (CRITICAL — Fixed):** Disabled/suspended users (`users.status !== 'active'`) were downgraded to `role: 'guest'` instead of being rejected, and `checkPolicyRole('authenticated', 'guest')` returned `true`, allowing disabled accounts to call all `authenticated` RPCs and `/api/leetcode-graphql`. Also `USER_IDENTITY_SELECT` attached soft-deleted `Student` IDs. Fixed to reject non-active users (except `deactivated`/`erased` users strictly scoped to `getMyErasureRequests`) and filter `deletedAt: null` on student lookups.
3. **AUD-003 (HIGH — Fixed):** Soft-deleted (`deletedAt != null`) students, companies, drives, applications, and offers—as well as `revoked` offers—leaked into dashboard stats, report funnels, trend/department/company/year analytics, drive listings, company listings, student directory, offer lists, and form response exports. Fixed across `analytics-repo.ts`, `drive-service.ts`, `application-repo.ts`, `student-repo.ts`, and `form-service.ts`.
4. **AUD-004 (HIGH — Fixed):** `syncStudentRow` and `updateStudentProfile` mutated `users`, `students`, and `student_profiles` without a database transaction, parsed `0` scores as `null` (`parseFloat(...) || null`), passed `NaN` on non-numeric inputs, and `updateProfilePicture` lacked URL protocol validation. Fixed with `prisma.$transaction`, `parseFiniteFloat`, `deletedAt: null` checks, and `sanitizeProfileUrl`.
5. **AUD-005 (HIGH — Fixed):** `turnstile.ts` defaulted `expectedHostnames` exclusively to `localhost,127.0.0.1` when `TURNSTILE_HOSTNAMES` was unset, which would reject all Turnstile verifications in production. Fixed to automatically include `VERCEL_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, and `NEXT_PUBLIC_APP_URL` hostnames when `TURNSTILE_HOSTNAMES` is not explicitly configured.
6. **AUD-006 (HIGH — Fixed):** `settings-service.ts` silently swallowed database errors on `updateSystemSettings` / `updateSettingByKey`, `getTrendData` grouped by local server timezone and returned unsorted months, and `updateDriveStagesById` / `updateAllDriveStagesAtomic` read `eligibilityRules` outside transactions (lost-update race). All three fixed.

---

## B. Detailed Issue Register (Confirmed Bugs & Remaining Risks)

### AUD-001 — Offer Forgery & Invalid Date Crash in `setOfferJoiningDate` [FIXED]
- **Severity:** CRITICAL
- **Category:** Authorization / Business Logic / Data Integrity
- **File & Symbol:** [application-repo.ts](file:///home/luckycelestial/Pavithran/Placely/src/modules/applications/repositories/application-repo.ts) (`upsertOfferJoiningDateRecord`), [rpc-policies.ts](file:///home/luckycelestial/Pavithran/Placely/src/modules/auth/policies/rpc-policies.ts) (`setOfferJoiningDate`)
- **What Was Wrong:** `upsertOfferJoiningDateRecord` used `prisma.offer.upsert(...)` with a `create` branch accepting client-supplied `driveId`, `companyId`, `roleTitle`, and `packageCtc`, and did not validate `joiningDate`.
- **Production Impact:** Any student could call `/api/rpc` with `action: "setOfferJoiningDate"` and mint an `Offer` row for any company/drive/CTC without having been offered one, or update a revoked/declined offer, or trigger a 500 on malformed dates.
- **Fix Applied:** Replaced `upsert` with an existence + state check (`deletedAt === null`, `offerStatus !== 'revoked'`, `acceptanceStatus !== 'declined'`), added `400` validation for invalid dates, and added `sanitizeArgs` in `rpc-policies.ts` to bind `studentId` to `user.studentId` for students.
- **Verification:** Verified via `AUD-001` regression test in [production-audit-regressions.test.ts](file:///home/luckycelestial/Pavithran/Placely/tests/production-audit-regressions.test.ts).

### AUD-002 — Disabled/Banned User Bypass via `guest` Role & Soft-Deleted Student Attachment [FIXED]
- **Severity:** CRITICAL
- **Category:** Authentication & Access Control
- **File & Symbol:** [session-server.ts](file:///home/luckycelestial/Pavithran/Placely/src/modules/auth/services/session-server.ts) (`resolveDbUserIdentity`), [rpc-policies.ts](file:///home/luckycelestial/Pavithran/Placely/src/modules/auth/policies/rpc-policies.ts) (`checkPolicyRole`), [user-repo.ts](file:///home/luckycelestial/Pavithran/Placely/src/modules/auth/repositories/user-repo.ts) (`USER_IDENTITY_SELECT`, `findStudentIdByUserId`, `provisionSeceStudentAccount`)
- **What Was Wrong:** Non-active users (`status !== 'active'`) were returned with `role: 'guest'` instead of `null`, and `checkPolicyRole('authenticated', 'guest')` returned `true`. Additionally, `USER_IDENTITY_SELECT` did not filter `deletedAt: null` on `students`.
- **Production Impact:** Disabled/suspended users with an unexpired JWT could still call all `authenticated` RPCs and `/api/leetcode-graphql`. Soft-deleted student profiles remained linked to active sessions.
- **Fix Applied:** `resolveDbUserIdentity` now returns `null` for non-active users (except `deactivated`/`erased` users who can only invoke `getMyErasureRequests`). `checkPolicyRole('authenticated', 'guest')` now returns `false`. Added `deletedAt: null` to student queries in `user-repo.ts`.
- **Verification:** Verified via `AUD-002` regression test and existing `compliance-hardening.test.ts` + `session-refresh.test.ts`.

### AUD-003 — Soft-Deleted & Revoked Records Leaking Into Analytics, Drives, Offers, Directory, and Forms [FIXED]
- **Severity:** HIGH
- **Category:** Data Integrity / Business Logic
- **Files:** [analytics-repo.ts](file:///home/luckycelestial/Pavithran/Placely/src/modules/analytics/repositories/analytics-repo.ts), [drive-service.ts](file:///home/luckycelestial/Pavithran/Placely/src/modules/placements/services/drive-service.ts), [application-repo.ts](file:///home/luckycelestial/Pavithran/Placely/src/modules/applications/repositories/application-repo.ts), [student-repo.ts](file:///home/luckycelestial/Pavithran/Placely/src/modules/students/repositories/student-repo.ts), [form-service.ts](file:///home/luckycelestial/Pavithran/Placely/src/modules/forms/services/form-service.ts)
- **What Was Wrong:** Queries omitted `deletedAt: null` and `offerStatus: { not: 'revoked' }`.
- **Production Impact:** Deleted students/companies/drives/offers and revoked offers inflated placement rates, average CTCs, dashboard counts, and appeared in student/admin listings and form exports.
- **Fix Applied:** Added `deletedAt: null` and `offerStatus: { not: 'revoked' }` filters across all affected repositories and services.
- **Verification:** Verified via `AUD-003` regression test.

### AUD-004 — Non-Atomic Student Profile Mutations, `0`-Score Coercion, and Unvalidated Avatar URL [FIXED]
- **Severity:** HIGH
- **Category:** Data Integrity / Concurrency / Security
- **File & Symbol:** [mutations-service.ts](file:///home/luckycelestial/Pavithran/Placely/src/modules/students/services/mutations-service.ts) (`syncStudentRow`, `updateStudentProfile`, `upsertStudentProfileFields`, `updateProfilePicture`)
- **What Was Wrong:** `users`, `students`, and `student_profiles` were updated outside a transaction; `parseFloat(...) || null` turned `0` into `null` and leaked `NaN`; `updateProfilePicture` skipped `sanitizeProfileUrl`.
- **Fix Applied:** Wrapped `syncStudentRow` and `updateStudentProfile` in `prisma.$transaction`, passed `tx` to `upsertStudentProfileFields`, added `parseFiniteFloat`, enforced `deletedAt: null`, and validated `avatarUrl` with `sanitizeProfileUrl`.
- **Verification:** Verified via `AUD-004` regression test.

### AUD-005 — Turnstile Hostname Allowlist Defaults to `localhost,127.0.0.1` in Production [FIXED]
- **Severity:** HIGH
- **Category:** Deployment / Authentication
- **File & Symbol:** [turnstile.ts](file:///home/luckycelestial/Pavithran/Placely/src/infrastructure/integrations/turnstile.ts) (`getExpectedTurnstileHostnames`)
- **What Was Wrong:** `expectedHostnames` defaulted to `localhost,127.0.0.1` at module load if `TURNSTILE_HOSTNAMES` was not set.
- **Fix Applied:** Automatically includes `VERCEL_URL`, `VERCEL_PROJECT_PRODUCTION_URL`, and `NEXT_PUBLIC_APP_URL` hostnames when `TURNSTILE_HOSTNAMES` is unset.

### AUD-006 — Silent Error Swallowing in Settings, Unsorted/Local-TZ Trends, and Lost-Update Race in Drive Stages [FIXED]
- **Severity:** HIGH
- **Category:** Reliability / Concurrency
- **Files:** [settings-service.ts](file:///home/luckycelestial/Pavithran/Placely/src/modules/administration/services/settings-service.ts), [analytics-service.ts](file:///home/luckycelestial/Pavithran/Placely/src/modules/analytics/services/analytics-service.ts), [placement-repo.ts](file:///home/luckycelestial/Pavithran/Placely/src/modules/placements/repositories/placement-repo.ts)
- **Fix Applied:** Rethrew DB errors in `settings-service.ts`, updated `getTrendData` to bucket by UTC and sort chronologically, and moved `eligibilityRules` read-modify-write inside `prisma.$transaction`.

---

### Remaining Open Risks (P1 / P2 / P3)

#### AUD-007 — In-Memory Rate Limiter & Auth Refresh Cache on Serverless (Vercel)
- **Severity:** HIGH (P1 for multi-instance production)
- **File:** [rate-limit.ts](file:///home/luckycelestial/Pavithran/Placely/src/shared/security/rate-limit.ts), [session-server.ts](file:///home/luckycelestial/Pavithran/Placely/src/modules/auth/services/session-server.ts)
- **What Is Wrong:** `buckets` (`Map`) in `rate-limit.ts` and `inflightRefreshes`/`recentRefreshes` in `session-server.ts` are per-process in-memory maps. On Vercel Serverless (`vercel.json` targets `bom1`), concurrent requests hit different isolated function instances.
- **Production Impact:** Rate limits can be bypassed across cold/parallel instances, and concurrent token refreshes hitting separate instances cannot deduplicate via `inflightRefreshes`.
- **Recommended Fix:** Back rate limiting with Upstash Redis or Cloudflare WAF Rate Limiting for Vercel deployments, or deploy on the single-VM OCI architecture (`ecosystem.config.cjs` + `Caddyfile`) where in-memory maps are shared.

#### AUD-008 — Uniqueness Constraints Missing on `StudentProfile.studentId`, `Student.userId`, and Soft-Delete Partial Unique Indexes
- **Severity:** MEDIUM (P1/P2)
- **File:** [schema.prisma](file:///home/luckycelestial/Pavithran/Placely/prisma/schema.prisma)
- **What Is Wrong:**
  - `StudentProfile.studentId` has `@@index([studentId])` instead of `@unique`, permitting duplicate profile rows under concurrent first-writes.
  - `Student.userId` has `@@index([userId])` instead of `@unique` (1:1 assumed by `user-repo.ts`).
  - `Application` and `Offer` have `@@unique([studentId, driveId])` across all rows rather than a partial unique index `WHERE deleted_at IS NULL`, preventing re-application if an application is soft-deleted.
  - `NoticeRsvp` lacks foreign keys to `notices` and `students` and has no unique constraint on `(notice_id, roll_number)` or `(notice_id, student_id)`.
- **Recommended Fix:** Create a dedicated Prisma migration after verifying no duplicate `student_id` rows exist in `student_profiles`.

#### AUD-009 — Unbounded Analytics & Export Queries in Memory
- **Severity:** MEDIUM (P1 for >5,000 rows)
- **File:** [analytics-repo.ts](file:///home/luckycelestial/Pavithran/Placely/src/modules/analytics/repositories/analytics-repo.ts), [analytics-service.ts](file:///home/luckycelestial/Pavithran/Placely/src/modules/analytics/services/analytics-service.ts)
- **What Is Wrong:** `findReportFunnelAndOffers`, `findOfferTrendRows`, `findStudentDeptStatusRows`, `findOfferWithCompanyRows`, `findStudentYearStatusRows`, and `findCrossAnalyticsOffers` fetch all rows into Node memory and aggregate in JS. Also `findLeaderboardDataset` paginates `students` alphabetically *before* computing leaderboard scores in JS, which causes cross-page ranking inaccuracies when `totalStudents > limit`.
- **Recommended Fix:** Move aggregations (`COUNT`, `AVG`, `GROUP BY`) to PostgreSQL (`$queryRaw` or `prisma.groupBy`) and compute leaderboard ranking in SQL with `ORDER BY score DESC, id ASC LIMIT/OFFSET`.

#### AUD-010 — Hardcoded Cloudflare Worker Target URL & Timeout Mismatch
- **Severity:** MEDIUM (P1 for production cron)
- **File:** [wrangler.jsonc](file:///home/luckycelestial/Pavithran/Placely/workers/placely-worker/wrangler.jsonc), [index.ts](file:///home/luckycelestial/Pavithran/Placely/workers/placely-worker/src/index.ts)
- **What Is Wrong:** `wrangler.jsonc` hardcodes `"PLACELY_APP_URL": "https://career-bridge-seven.vercel.app"`. Also `/api/cron/process-jobs` sets `maxDuration = 60` while Cloudflare Worker HTTP `waitUntil` on Free Tier is capped at 30s.
- **Recommended Fix:** Set `PLACELY_APP_URL` per environment before `wrangler deploy` and keep cron batch sizes small (`runJobProcessingCycle(25)` + `runTransientRetentionCleanup(500)`).

#### AUD-011 — `deleteStudentDocumentById` Does Not Delete Underlying Google Drive File
- **Severity:** MEDIUM (P2)
- **File:** [document-repo.ts](file:///home/luckycelestial/Pavithran/Placely/src/modules/documents/repositories/document-repo.ts)
- **What Is Wrong:** Deleting a `StudentDocument` via RPC `deleteStudentDocument` removes the DB row without calling `deleteStudentFile(driveFileId)`, leaving orphaned files in Google Drive (unless deleted via `DELETE /api/upload`).
- **Recommended Fix:** Look up `driveFileId` before deletion and trash/delete in Google Drive, or unify deletion through a single service.

#### AUD-012 — Production Dependency Vulnerabilities (`npm audit --omit=dev`)
- **Severity:** MEDIUM (P2)
- **File:** [package.json](file:///home/luckycelestial/Pavithran/Placely/package.json), [package-lock.json](file:///home/luckycelestial/Pavithran/Placely/package-lock.json)
- **What Is Wrong:** `npm audit --omit=dev` reports 11 vulnerabilities (0 critical, 6 high, 5 moderate) in `exceljs` (and transitive `archiver`, `unzipper`, `glob`, `uuid`) and `@prisma/config` / `prisma` / `effect` / `deepmerge-ts`.
- **Recommended Fix:** Evaluate upgrading `prisma` / `@prisma/client` in a planned maintenance window and replacing or sandboxing `exceljs` (which is unmaintained upstream) if untrusted `.xlsx` files are parsed. (Note: Placely's `spreadsheet-import.ts` already enforces magic-byte checks, size caps, and rejects legacy `.xls`.)

#### AUD-013 — Backup Cron Not Installed on Live Host / Remote Restore Drill Pending
- **Severity:** HIGH (P1 Operational)
- **File:** [disaster-recovery-runbook.md](file:///home/luckycelestial/Pavithran/Placely/docs/disaster-recovery-runbook.md), [backup-db.sh](file:///home/luckycelestial/Pavithran/Placely/scripts/backup-db.sh)
- **What Is Wrong:** Encrypted off-VM backup scripts exist and are tested locally, but as documented in the runbook, the daily cron and live S3/R2 bucket restore drill are not automatically provisioned by code.

---

## C. Database & SQL Findings

- **Migrations:** `npx prisma migrate status` confirmed all **13 migrations** are applied and in sync with `prisma/schema.prisma` on the local PostgreSQL instance.
- **SQL Injection Audit:** All raw SQL queries (`$queryRaw`, `$executeRaw`, `$queryRawUnsafe` with `$1::uuid` bindings) in `transition-engine.ts`, `application-repo.ts`, `compliance-repo.ts`, `queue-service.ts`, `process-jobs/route.ts`, and `health/ready/route.ts` use proper parameterization. Zero string-interpolated SQL injection vectors were found.
- **RLS & Least Privilege:** Verified by `tests/security-adversarial.test.ts` and `tests/smoke.test.ts` — `anon` role is denied access to PII tables and `student_projects` RLS enforces isolation.
- **JSONB Usage:** `eligibilityRules`, `questions`, `publishedQuestions`, `answers`, `specializations`, and `settingValueJson` are validated via Zod schemas (`rpc-schemas.ts`, `form-schema.ts`).

---

## D. Security Findings

- **Auth & Session:** HttpOnly cookies (`placely-access-token`, `placely-refresh-token`) with `SameSite=Lax`, `Secure` in production, JWKS ES256 fast verification, and single-flight refresh deduplication. Spoofed `x-placely-*` headers are rejected.
- **RPC Gate:** Every action in `ACTION_POLICIES` has a matching Zod schema (`rpc-schemas.ts`), role check, ownership check, and consent check for student mutations.
- **Uploads:** Two-step resumable Google Drive upload (`/api/upload/init` -> Drive PUT -> `/api/upload/complete`) with HMAC-signed one-time tickets (`jti` replay protection via `audit_logs`), magic-byte signature validation, and verified-document lock.
- **Security Headers:** `src/proxy.ts` sets `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`, and `Content-Security-Policy` (`object-src 'none'`, `frame-ancestors 'self'`). Note: `script-src` includes `'unsafe-inline' 'unsafe-eval'` for Next.js compatibility.

---

## E. Deployment Findings

- **Vercel Compatibility:** `vercel.json` pins `regions: ["bom1"]`. `DATABASE_URL` must use Supabase Transaction Pooler (`?pgbouncer=true&connection_limit=1`) while `DIRECT_URL` uses port `5432` for migrations.
- **Cron & Background Jobs:** `background_jobs` table + `/api/cron/process-jobs` (protected by `QUEUE_SECRET_KEY` with `timingSafeEqual` and PostgreSQL maintenance lease) works cleanly on Vercel Serverless + Cloudflare Worker cron.

---

## F. Performance Findings

- **Capacity Evidence:** No load test (k6 / Artillery) was executed against a staging cluster, so exact concurrent user capacity (100 / 500 / 1,000 concurrent users) is **not established**.
- **Estimated Bottlenecks:**
  1. `analytics-repo.ts` in-memory aggregations (`findReportFunnelAndOffers`, `findCrossAnalyticsOffers`, `findLeaderboardDataset`) will degrade linearly as `students`/`offers`/`applications` grow past ~5,000–10,000 rows.
  2. `upsertSheetStudents` (`student-repo.ts`) runs sequential `tx.student.upsert` inside a 30s transaction (up to 500 rows), which may hit transaction timeouts under high remote DB latency.
  3. `rate-limit.ts` in-memory buckets do not coordinate across Vercel serverless instances.
- **Required Testing:** Run k6 load tests against staging with 100/500/1,000 VUs targeting `/api/rpc` (`getDrives`, `applyToDrive`, `getDashboardStats`) and `/api/forms/[id]/responses` while monitoring Supabase pooler connections and p95 latency.

---

## G. Test Results (Post-Fix Verification)

All checks below were executed **after the final code edit**:

| Check | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| TypeScript Check | `npx tsc --noEmit` | **PASS** | 0 errors |
| ESLint | `npm run lint` | **PASS** | 0 errors, 167 warnings (`no-explicit-any`, `no-img-element`, `set-state-in-effect`) |
| Unit & Integration Suite | `npm test` | **PASS** | **136 / 136 passed**, 0 failed, 0 skipped (21.35s) |
| Production Build | `npm run build` | **PASS** | `prisma generate && next build` succeeded (41 static/dynamic routes) |
| End-to-End Suite | `npm run test:e2e` | **PASS** | **9 / 9 Playwright E2E tests passed** against production `next start` (12.4s) |
| Migration Status | `npx prisma migrate status` | **PASS** | 13 migrations found; database schema up to date |
| Prod Dependency Audit | `npm audit --omit=dev` | **WARN** | 11 vulnerabilities (0 critical, 6 high, 5 moderate) |

---

## H. Prioritized Remediation Roadmap

- **P0 (Must Fix Before Production — Completed):**
  - `AUD-001` Offer forgery & invalid date crash in `setOfferJoiningDate` (**Fixed & Verified**)
  - `AUD-002` Disabled user `guest` bypass & soft-deleted student attachment (**Fixed & Verified**)
- **P1 (Fix Before Public Launch):**
  - `AUD-003` Soft-deleted & revoked records in analytics/drives/offers/forms (**Fixed & Verified**)
  - `AUD-004` Non-atomic student profile mutations & avatar URL validation (**Fixed & Verified**)
  - `AUD-005` Turnstile hostname allowlist in production (**Fixed & Verified**)
  - `AUD-006` Silent settings errors, UTC trend sorting, drive stage transaction (**Fixed & Verified**)
  - `AUD-007` Distributed rate limiting (Upstash/Cloudflare WAF) if deploying multi-instance Vercel (**Open — Infra**)
  - `AUD-010` Verify `PLACELY_APP_URL` and secrets in Cloudflare Worker & Vercel env (**Open — Infra**)
  - `AUD-013` Install daily encrypted backup cron & execute remote restore drill (**Open — Infra**)
- **P2 (Fix Soon After Launch):**
  - `AUD-008` Add `@unique` on `StudentProfile.studentId` / `Student.userId`, partial unique indexes for soft-deleted `Application`/`Offer`, and FKs on `NoticeRsvp`.
  - `AUD-009` Move analytics aggregations and leaderboard ranking into PostgreSQL.
  - `AUD-011` Clean up Google Drive file on `deleteStudentDocumentById`.
  - `AUD-012` Address `exceljs` / `prisma` audit advisories during scheduled dependency maintenance.
- **P3 (Improvements):**
  - Resolve 167 ESLint warnings (`@typescript-eslint/no-explicit-any`, `@next/next/no-img-element`, `react-hooks/set-state-in-effect`).
  - Run k6 capacity/load tests at 100/500/1,000 concurrent users against staging.

---

## J. Background Queue, `after()` Wakeup & Concurrency Verification

Inspection of [queue-service.ts](file:///home/luckycelestial/Pavithran/Placely/src/infrastructure/queue/queue-service.ts) and [process-jobs/route.ts](file:///home/luckycelestial/Pavithran/Placely/src/app/api/cron/process-jobs/route.ts), combined with regression tests in [queue.test.ts](file:///home/luckycelestial/Pavithran/Placely/tests/queue.test.ts):

| Scenario | Verification Status | Findings & Behavior |
| :--- | :--- | :--- |
| **1. Production Vercel `after()` post-response execution** | **NOT VERIFIED ON LIVE VERCEL** (Verified locally in Next.js 16.4.6 docs + `next build`) | `after()` is stably supported by Next.js 16.4.6 (`next/server`) and Vercel Fluid Compute. Live Vercel production execution and runtime logs have **not** been tested from this local session and must be confirmed after deployment. |
| **2. 4-second timeout (`AbortSignal.timeout(4000)`)** | **Verified Locally** | `fetch()` passes `AbortSignal.timeout(4000)`. Timeout / `TimeoutError` aborts are caught by `.catch(...)` without throwing or failing `enqueueJob()`. |
| **3. Network failures & Worker HTTP errors** | **Verified Locally** | Network errors (`ECONNREFUSED`) are caught by `.catch(...)` and logged safely. Worker HTTP 500 responses resolve without throwing; the job remains `pending` in PostgreSQL for the 15-minute cron. |
| **4. CLI / test execution outside Next.js request scope** | **Verified Locally** | `after()` throws synchronously outside a Next.js request scope; `try { after(dispatchWakeup); } catch { void dispatchWakeup(); }` safely falls back to direct `fetch` without crashing `enqueueJob()`. |
| **5. 15-minute Cloudflare cron job recovery** | **Verified Locally (DB Lease Recovery)** | `claimPendingJobs()` atomically recovers `status = 'running'` jobs whose `started_at < now - 10 minutes` back to `pending` (or `failed` if `attempts >= max_attempts`). Live Cloudflare Worker cron (`*/15 * * * *`) delivery depends on `PLACELY_APP_URL` and `QUEUE_SECRET_KEY` matching the target Vercel deployment (`AUD-010`). |
| **6. Duplicate processing between wakeup & scheduled cron** | **Verified Locally (At-Least-Once)** | `claimPendingJobs()` uses an atomic `WITH next_jobs AS (SELECT id ... FOR UPDATE SKIP LOCKED LIMIT $limit) UPDATE ... SET status = 'running' RETURNING b.*`. Concurrent wakeup + cron invocations cannot claim the same `pending` row. Note: semantics are **at-least-once** if a worker crashes *after* executing an external side effect but *before* marking `status = 'completed'`. |
| **7. Concurrent workers claiming the same job** | **Verified Locally (PostgreSQL)** | Verified with 3 concurrent `claimPendingJobs(10)` calls against 6 pending jobs in PostgreSQL: all 6 jobs were claimed exactly once with disjoint IDs (`attempts = 1`). |

---

## I. Final Production Verdict

**CONDITIONALLY PRODUCTION READY**

**Evidence:**
- All confirmed P0 and code-level P1 bugs (`AUD-001` through `AUD-006`) have been fixed, regression-tested, and verified with **0 TypeScript errors**, **0 ESLint errors**, **136/136 unit/integration tests passing**, **9/9 Playwright E2E tests passing**, and a clean **production `next build`**.
- Remaining blockers to an unconditional verdict are **infrastructure and operational** (`AUD-007` distributed rate limiting for serverless, `AUD-010` production env/Worker URL alignment, `AUD-013` live backup cron + remote restore drill, and load testing to establish concurrency capacity).
