# Placely — Complete Independent Production Readiness Audit

**Audit Date:** 2026-12-09  
**Repository:** `https://github.com/luckycelestial/Placely`  
**Branch:** `all`  
**Verified Commit SHA:** `d255ada882721dc8b1f317d0a025a3abd21b1b58`  
**Audit Mode:** Strictly Read-Only (no code, configuration, database, or infrastructure mutations performed)

---

## 1. Executive Summary

### Executive Verdict: **`NOT READY FOR PRODUCTION`**

Placely has undergone substantial local security, eligibility, compliance, observability, and disaster-recovery hardening on branch `all` (`108/108` local tests, `tsc --noEmit`, `eslint`, `prisma validate`, and `npm run build` all pass, and GitHub Actions CI Run `48273794350` succeeded). **However, Placely is NOT ready for production deployment or real-world college usage** due to severe gaps between the hardened repository and the live production environment, as well as several remaining code-level security, data-integrity, and functional defects:

1. **Production Database Exposure (Critical):** Live Supabase PostgreSQL `17.6` (`skkxftaqryezezfyrakr.supabase.co`) has **no `_prisma_migrations` table**, `student_projects` has **RLS disabled**, `anon` holds **`DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE`** privileges on all `24` tables in `public`, and **`45` permissive `anon`/`public` RLS policies** remain active. Even after applying `20261209140000_p2c_revoke_anon_rls_policies`, **`13` `Allow public ...` (`roles = '{public}'`) policies** survive and allow any authenticated student to read all `students`, `applications`, `offers`, and `users`, or modify `settings`.
2. **Production VM & App Drift (Critical):** `placely-vm` (`140.245.220.193`) runs an older Dec 8 build in a **non-Git** directory `/home/ubuntu/placely` (mismatching `ecosystem.config.cjs`'s `/home/ubuntu/Placely`), returning `HTTP 404` on `/api/health/live` and `/api/health/ready`, and missing `APP_ENV`, `CLOUDFLARE_WORKER_URL`, and `BACKUP_*` env vars.
3. **Zero Verified Off-VM Backups (Critical):** Supabase Free Tier provides no automated backups or PITR. `placely-vm` has **no `pg_dump` 17 client**, **no `BACKUP_*` credentials**, **no backup cron**, and **no remote restore drill** executed against real production backups.
4. **Unverified / Misconfigured Cloudflare Worker (High):** Live Worker state is **NOT VERIFIED / BLOCKED** (no Wrangler auth), while repo `workers/placely-worker/wrangler.jsonc` hardcodes `PLACELY_APP_URL` to `http://127.0.0.1:3000`.
5. **Code-Level Security & Functional Bugs (High/Medium):**
   - `applyToDriveWithForm` drops form answers via RPC (`formResponses` in Zod schema vs `responses` in service).
   - Policy consent is a non-blocking UI banner with zero server-side enforcement.
   - `getLeaderboardData` `anon-${index + 1}` IDs correlate directly with alphabetically ordered `students` (`name ASC`).
   - `acceptOffer` CTC parser (`replace(/[^0-9.]/g, '')`) turns ranges like `"12-15 LPA"` into `1215`, and `createApplicationAtomic` lacks a `FOR UPDATE` student row lock (TOCTOU against concurrent offer acceptance).
   - Student PDF report generation returns a server `Blob` over JSON RPC (`{}`), breaking downloads in the UI.
   - `xlsx` (`0.18.5`) and `exceljs` (`4.4.0`) carry unpatched High-severity advisories (`GHSA-4r6h-8v6p-xvw6`, `GHSA-5pgg-2g8v-p4x9`, `GHSA-2756-j7rr-9464`).

---

## 2. Audit Scope and Methodology

This audit independently inspected:
- **Source Code & Config:** `src/`, `prisma/`, `scripts/`, `tests/`, `e2e/`, `workers/`, `.github/workflows/`, `ecosystem.config.cjs`, `Caddyfile`, `.env.example`, `package.json`, `next.config.ts`, `docs/`.
- **Local Verification Commands:** `git`, `npx prisma validate`, `npx tsc --noEmit`, `npm run lint -- --quiet`, `npm audit --omit=dev --json`, `npm test`, `npm run build` (using local `.env` pointing to `127.0.0.1:54321`/`54322`).
- **Production Read-Only Inspection:** SSH read-only checks on `placely-vm` (`140.245.220.193`), TLS/HTTPS checks on `https://140.245.220.193.sslip.io`, and read-only PostgreSQL metadata `SELECT` queries against production Supabase (`DIRECT_URL`).

**Evidence Classification:**
- **VERIFIED:** Directly inspected in source/production or executed in this session.
- **PARTIALLY VERIFIED:** Partial evidence exists; conditions or production gaps remain.
- **NOT VERIFIED:** Inaccessible system or unrun production check.
- **BLOCKED:** Requires credentials, approval, or a write/mutating operation.
- **NOT APPLICABLE:** Not relevant to Placely's architecture.

---

## 3. Repository and Git State

| Item | Observed Value | Status |
|---|---|---|
| **Branch** | `all` | **VERIFIED** |
| **Local `HEAD`** | `d255ada882721dc8b1f317d0a025a3abd21b1b58` | **VERIFIED** |
| **Remote `origin/all`** | `d255ada882721dc8b1f317d0a025a3abd21b1b58` (`https://github.com/luckycelestial/Placely`) | **VERIFIED** |
| **Working Tree (before report)** | Clean (`git status --short` empty) | **VERIFIED** |
| **Local Runtime** | Node.js `v22.23.2`, npm `12.0.2` | **VERIFIED** |
| **Recent Commits** | `d255ada` (`fix(ci): use Node.js 22`), `e6c53ac` (`fix(ci): align Supabase CLI`), `0203920` (tests), `600a7e3` (ops/DR), `772cf27` (security/compliance), `e30a3a5` (DB migrations) | **VERIFIED** |

---

## 4. Architecture Overview

- **Web Application:** Next.js `16.4.6` App Router, React `19.2.4`, TypeScript `5`, Tailwind CSS `4`.
- **Database & Auth:** Supabase Cloud PostgreSQL `17.6` (`ap-south-1`, `skkxftaqryezezfyrakr`) via Prisma `6.3.1` (`DATABASE_URL` transaction pooler port `6543` with `?pgbouncer=true`; `DIRECT_URL` session pooler port `5432`) + Supabase Auth (`@supabase/ssr` `0.12.7`).
- **Student File Storage:** Google Drive (`googleapis` `191.0.0`, OAuth2 or Service Account) streamed via `/api/upload`, with `drive_folder_cache` in PostgreSQL. *(Cloudflare R2 is proposed only for off-VM encrypted DB backups, not student files.)*
- **Background Jobs:** PostgreSQL `background_jobs` table (`src/infrastructure/queue/queue-service.ts`), intended to be triggered every 15 minutes by Cloudflare Worker `workers/placely-worker` calling `POST /api/cron/process-jobs`.
- **Production Hosting:** OCI VM (`placely-vm`, `140.245.220.193`, Ubuntu 24.04, 2 vCPU, 952 MiB RAM, 2 GiB swap, 45 GB disk), PM2 `7.1.4`, Caddy `2.11.9` (`140.245.220.193.sslip.io`).

---

## 5. Critical Findings Summary

| ID | Severity | Area | Summary | Status |
|---|---|---|---|---|
| **AUDIT-001** | **Critical** | Production DB / RLS | Production `student_projects` has RLS disabled, `anon` has full DML/DDL grants on all 24 tables, and 45 permissive `anon`/`public` policies exist | **Verified** |
| **AUDIT-002** | **Critical** | Migrations / RLS | `20261209140000_p2c_revoke_anon_rls_policies` misses 13 `Allow public ...` (`roles = '{public}'`) policies in production | **Verified** |
| **AUDIT-003** | **Critical** | Migrations / Schema | Production DB has no `_prisma_migrations` table; 8 migrations (including all 5 Dec 9 migrations) are unapplied; `user_consents` and `erasure_*` tables are absent | **Verified** |
| **AUDIT-004** | **Critical** | OCI Infrastructure | Production VM runs an outdated Dec 8 non-Git copy in `/home/ubuntu/placely` (`404` on `/api/health/*`, missing `APP_ENV`, `BACKUP_*`, `CLOUDFLARE_WORKER_URL`) | **Verified** |
| **AUDIT-005** | **Critical** | Backup & DR | Zero off-VM production backups exist; `pg_dump` 17 is not installed on `placely-vm`; `BACKUP_*` credentials and cron are unconfigured | **Verified** |
| **AUDIT-006** | **High** | Eligibility / RPC | `applyToDriveWithForm` silently drops form responses (`formResponses` schema key vs `responses` service key) | **Verified** |
| **AUDIT-007** | **High** | Compliance | Policy consent (`user_consents`) is non-blocking in UI and never enforced in backend RPCs or `/api/upload` | **Verified** |
| **AUDIT-008** | **High** | Cloudflare Worker | Repo `wrangler.jsonc` targets `http://127.0.0.1:3000`; live Worker deployment and `QUEUE_SECRET_KEY` are unverified | **Verified / Blocked** |
| **AUDIT-009** | **High** | Privacy / PII | `getLeaderboardData` `anon-${index + 1}` IDs correlate with alphabetically sorted `students` (`name ASC`) | **Verified** |
| **AUDIT-010** | **High** | Supply Chain | Production dependencies `xlsx` (`0.18.5`, no fix) and `exceljs` (`4.4.0` -> `unzipper`) carry High-severity vulnerabilities | **Verified** |

---

## 6. P0 Security Findings

### **ID:** AUDIT-001
- **Severity:** Critical
- **Status:** Verified
- **Area:** Production Database RLS & Privileges
- **Location:** Production Supabase `skkxftaqryezezfyrakr` (`public` schema, observed 2026-12-09)
- **Evidence:** Read-only metadata query on production PostgreSQL `17.6` showed:
  - `student_projects`: `relrowsecurity = false` (RLS disabled).
  - `anon` role holds `DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE` privileges on all `24` tables in `public`.
  - `45` permissive `anon` / `public` policies exist across `applications`, `companies`, `events`, `job_drives`, `notices`, `offers`, `settings`, `student_profiles`, `students`, and `users`.
  - `service_role_all` policies: `0/24`.
- **Reproduction or verification method:** Read-only `SELECT` against `pg_class`, `pg_policies`, and `information_schema.table_privileges` via `DIRECT_URL`.
- **Impact:** Anyone with the public `NEXT_PUBLIC_SUPABASE_ANON_KEY` can directly read, insert, update, or delete student records, applications, offers, and settings via Supabase PostgREST, completely bypassing Next.js authentication and authorization.
- **Recommended fix:** Take an encrypted backup, baseline `0_init`, run `prisma migrate deploy`, and apply a follow-up migration closing `Allow public ...` policies (see AUDIT-002).
- **Production deployment implications:** Must be resolved before any student or staff traffic uses production.

### **ID:** AUDIT-002
- **Severity:** Critical
- **Status:** Verified
- **Area:** Database Migrations / RLS Cleanup Gap
- **Location:** `prisma/migrations/20261209140000_p2c_revoke_anon_rls_policies/migration.sql:7-19`
- **Evidence:** The cleanup loop drops policies matching `'anon' = ANY(roles) OR policyname ILIKE 'dev_anon%' OR policyname ILIKE 'Allow anon%'`. Production has `13` policies with `roles = '{public}'` named `'Allow public read'` (9 tables: `applications`, `companies`, `events`, `job_drives`, `notices`, `offers`, `student_profiles`, `students`, `users`) and `'Allow public select/insert/update/delete on settings'` (4 policies on `settings`).
- **Reproduction or verification method:** Inspected `migration.sql` lines 7–19 against live `pg_policies` output from production.
- **Impact:** Even after running `20261209140000`, `roles = '{public}'` continues to apply to `authenticated` users, allowing any authenticated student to read all students/offers/applications/users and overwrite `settings` via PostgREST.
- **Recommended fix:** Add a forward-only migration dropping all `Allow public%` policies (and any unexpected `{public}` policies) in `public`.
- **Production deployment implications:** Blocking for production security sign-off.

### **ID:** AUDIT-003
- **Severity:** Critical
- **Status:** Verified
- **Area:** Production Schema & Migration Drift
- **Location:** Production Supabase `skkxftaqryezezfyrakr` vs `prisma/migrations/`
- **Evidence:** `SELECT ... FROM _prisma_migrations` fails (`relation "_prisma_migrations" does not exist`). `user_consents`, `erasure_requests`, and `erasure_external_operations` do not exist; `0/25` P1-B indexes exist; `offers_student_id_drive_id_key` and `offers_application_id_fkey` do not exist; `trg_prevent_user_role_escalation` and `trg_prevent_student_academic_mod` do not exist.
- **Reproduction or verification method:** Read-only `pg_catalog` / `information_schema` inspection on production.
- **Impact:** Running `prisma migrate deploy` without baselining `0_init` will fail on `CREATE TABLE "users"`; meanwhile, production lacks compliance tables, state-engine constraints, triggers, and performance indexes.
- **Recommended fix:** Baseline `0_init` via `npx prisma migrate resolve --applied "0_init"` after duplicate-offer pre-checks and a verified off-VM backup, then run `npx prisma migrate deploy`.
- **Production deployment implications:** Mandatory pre-cutover database step.

---

## 7. Authentication and Authorization

### Verified Controls
- **Session Cookies (`src/modules/auth/services/session-server.ts:14-75`):** Custom HttpOnly cookies (`placely-access-token`, `placely-refresh-token`) use `httpOnly: true`, `secure: process.env.NODE_ENV === "production"`, `sameSite: "lax"`, `path: "/"`, `maxAge` (`3600`s / `2592000`s).
- **Proxy Refresh (`src/proxy.ts:18-45`):** Next.js 16 `proxy.ts` refreshes both `@supabase/ssr` and custom HttpOnly session cookies on page requests and attaches security headers (`X-Frame-Options`, `nosniff`, `HSTS`, `CSP`).
- **Role & Ownership Guards:** `updateStudentProfile` (`rpc-policies.ts:184-199`, `mutations-service.ts:204-251`) enforces `STUDENT_EDITABLE_PROFILE_FIELDS` allowlist; `upsertStudentDocument` (`rpc-policies.ts:298-324`, `document-repo.ts:79-111`) strips verification metadata and blocks overwriting verified documents; `logAudit` (`rpc-policies.ts:104-118`) restricts to `staff` and injects `user.id`.

### Remaining Findings

**ID:** AUDIT-011
- **Severity:** Medium
- **Status:** Verified
- **Area:** Authentication / Multi-Instance Refresh
- **Location:** `src/modules/auth/services/session-server.ts:38-39, 137-203, 265`
- **Evidence:** `inflightRefreshes` and `recentRefreshes` are in-memory `Map`s.
- **Reproduction or verification method:** Code inspection.
- **Impact:** Safe on single-instance PM2 fork (`instances: 1`), but any future horizontal scaling/serverless deployment will cause refresh-token rotation races where losing instances return `clearCookies: true` and log users out.
- **Recommended fix:** Keep single-instance PM2 for now or back refresh deduplication with Redis/DB locks before scaling horizontally.
- **Production deployment implications:** Constrains scaling to `instances: 1`.

**ID:** AUDIT-012
- **Severity:** Medium
- **Status:** Verified
- **Area:** Authentication / Cookie Persistence on Errors
- **Location:** `src/app/api/upload/route.ts:133-209, 296-316, 357-363`
- **Evidence:** `resolveRequestAuth(req)` refreshes expired tokens, but several early `400`/`403`/`413`/`415` error returns omit `withAuthCookies(...)`.
- **Reproduction or verification method:** Code inspection.
- **Impact:** If a refresh occurred on a request that then fails validation, the rotated refresh cookie is dropped, invalidating the user's session.
- **Recommended fix:** Wrap all post-auth responses in `/api/upload` with `withAuthCookies`.
- **Production deployment implications:** Can cause unexpected logouts on failed uploads.

**ID:** AUDIT-013
- **Severity:** Medium
- **Status:** Verified
- **Area:** Authentication / Session Route & Logout
- **Location:** `src/app/api/auth/session/route.ts:58-60, 89-93, 104-113`
- **Evidence:** `POST` stores `refresh_token` without verifying it and uses unbounded `expires_in` for `Max-Age`; lacks Origin/CSRF check. `DELETE` only calls `signOut` if `AUTH_COOKIE_NAME` is present (if access token expired while refresh token remains, session is not revoked server-side), and `GET`/`DELETE` lack rate limits.
- **Reproduction or verification method:** Code inspection.
- **Impact:** Incomplete server-side revocation on logout after access-token expiry; unvalidated `Max-Age`.
- **Recommended fix:** Cap `expires_in`, validate Origin on `POST`, rate-limit `GET`/`DELETE`, and revoke via refresh if access token is absent.
- **Production deployment implications:** Defense-in-depth improvement.

**ID:** AUDIT-014
- **Severity:** Low
- **Status:** Verified
- **Area:** HTTP Security Headers (CSP)
- **Location:** `src/proxy.ts:57-63`
- **Evidence:** `script-src` includes `'unsafe-inline'` and `'unsafe-eval'`; `object-src` is `'self'`.
- **Reproduction or verification method:** Code inspection.
- **Impact:** Weakens XSS defense-in-depth.
- **Recommended fix:** Set `object-src 'none'` and plan nonce-based CSP if feasible.
- **Production deployment implications:** Non-blocking, recommended hardening.

---

## 8. API and RPC Security

### Verified Controls
- **123/123 RPC Actions Have Schemas:** `ACTION_POLICIES` (`rpc-policies.ts`) and `RPC_ARG_SCHEMAS` (`rpc-schemas.ts`) both cover all 123 actions; `validateRpcArgs` fails closed.
- **SSRF & Secret Auth:** `/api/leetcode-graphql` hardcodes host/query, disables redirects, and caps responses at 64 KB; `/api/cron/process-jobs` and `/api/sheet-sync` use `crypto.timingSafeEqual` and fail closed when secrets are unset.

### Remaining Findings

**ID:** AUDIT-015
- **Severity:** Medium
- **Status:** Verified
- **Area:** RPC Input Validation & URL Scheme Safety
- **Location:** `src/modules/auth/schemas/rpc-schemas.ts:149-371`, `src/modules/students/services/mutations-service.ts:351-366`
- **Evidence:**
  - `upsertStudentDocument` (`255-272`), `createStudentDocumentEntry` (`242`), `updateStudentDocumentEntry` (`251`), and `updateStudentProfile` `*_url` fields accept URLs without `http:`/`https:` scheme validation (`javascript:`/`data:` allowed).
  - `upsertStudentDocument` positional tuple branch (`264-271`) conflicts with `rpc-policies.ts:298-324` (`typeof args[0] === "object"`), silently replacing positional args with `{}`.
  - `updateStudentDocumentEntry` schema validates `id` (`248-252`), whereas policy/service read `docId`.
  - ~18 actions use `z.record(z.string(), z.unknown())` or `z.unknown()`, and 16 schemas use `.passthrough()`.
- **Reproduction or verification method:** Code inspection.
- **Impact:** Potential stored `javascript:` URI if rendered in an `href`; broken positional `upsertStudentDocument` / `updateStudentDocumentEntry` calls.
- **Recommended fix:** Enforce `optionalSafeUrl` across all URL fields, align `id`/`docId` and positional vs object schemas, and tighten `z.unknown()`/`passthrough()` schemas.
- **Production deployment implications:** Recommended before broad rollout.

**ID:** AUDIT-016
- **Severity:** Medium
- **Status:** Verified
- **Area:** Rate Limiting & Request Size Limits
- **Location:** `src/shared/security/rate-limit.ts:8, 32-40`; `src/app/api/turnstile/verify/route.ts:11-26`; `src/app/api/students/route.ts`
- **Evidence:**
  - `getClientIp(req)` trusts `cf-connecting-ip`, `x-forwarded-for` (first IP), and `x-real-ip` unconditionally. Caddy sets `X-Forwarded-For`, but direct/spoofed headers if misrouted bypass per-IP rate limits.
  - `GET /api/students` lacks rate limiting; JSON endpoints call `req.json()` without pre-checking `Content-Length`.
  - `POST /api/turnstile/verify` accepts any unvalidated `action` string from unauthenticated callers.
- **Reproduction or verification method:** Code inspection.
- **Impact:** Rate-limit bypass risk if proxy headers are not stripped; large JSON body memory pressure on a 952 MiB RAM VM.
- **Recommended fix:** Use rightmost/trusted-proxy IP extraction, add rate limiting to `GET /api/students`, and enforce JSON body size limits.
- **Production deployment implications:** Important on a 952 MiB VM.

**ID:** AUDIT-009
- **Severity:** High
- **Status:** Verified
- **Area:** PII Exposure / Leaderboard Correlation
- **Location:** `src/modules/analytics/repositories/analytics-repo.ts:225`; `src/modules/analytics/services/analytics-service.ts:607-609`
- **Evidence:** `students` is queried `orderBy: [{ name: "asc" }, { id: "asc" }]` and mapped sequentially to `anon-${index + 1}` in `idMap`, while `name`, `department`, and `year` are returned in `students`.
- **Reproduction or verification method:** Code inspection.
- **Impact:** Any authenticated student can correlate `anon-N` in `offers`, `applications`, `projects`, and `profiles` (`leetcode_count`) directly back to the N-th student's `name`.
- **Recommended fix:** Use a per-request HMAC/random shuffle or omit `name` / per-student correlation IDs for student viewers.
- **Production deployment implications:** Privacy leak in student leaderboard.

---

## 9. Database Schema, Migrations and RLS

*(See AUDIT-001, AUDIT-002, AUDIT-003 in Section 6.)*

**Additional Schema/Storage Findings:**

**ID:** AUDIT-017
- **Severity:** Medium
- **Status:** Verified
- **Area:** Supabase Storage Buckets
- **Location:** Production Supabase `storage.buckets` (observed 2026-12-09)
- **Evidence:** `proofs` (`public: true`) and `student-documents` (`public: true`) exist as public buckets in production.
- **Reproduction or verification method:** Read-only `SELECT id, name, public FROM storage.buckets`.
- **Impact:** Any legacy student files or proofs stored in these buckets are publicly accessible without authentication if their URLs are known/guessed.
- **Recommended fix:** Make both buckets private (`public = false`) after verifying no active UI depends on unauthenticated bucket URLs.
- **Production deployment implications:** Legacy data privacy risk.

**ID:** AUDIT-018
- **Severity:** Low
- **Status:** Verified
- **Area:** Soft-Delete Reapplication Constraint
- **Location:** `prisma/schema.prisma:269`; `src/modules/applications/repositories/application-repo.ts:158, 222, 358-367`
- **Evidence:** `Application` uses a non-partial `@@unique([studentId, driveId])`, and `createApplicationAtomic` does not filter `deletedAt: null`. `findStudentApplications` and `findStudentAppliedDriveIds` also omit `deletedAt: null`.
- **Reproduction or verification method:** Code inspection.
- **Impact:** Soft-deleting an application permanently blocks a student from reapplying to that drive (`409 ALREADY_APPLIED`).
- **Recommended fix:** Replace with a partial unique index `WHERE deleted_at IS NULL` and filter `deletedAt: null` in reads if reapplication is intended.
- **Production deployment implications:** Operational edge case for admin-soft-deleted applications.

---

## 10. Application and Offer Integrity

**ID:** AUDIT-006
- **Severity:** High
- **Status:** Verified
- **Area:** Application Submission / Form Responses
- **Location:** `src/modules/auth/policies/rpc-schemas.ts:202`; `src/modules/applications/services/application-service.ts:194, 232-238`
- **Evidence:** `rpc-schemas.ts:202` validates `formResponses` on `applyToDriveWithForm`, while `application-service.ts:232-238` (`submitDriveApplication` at line 194) destructures `responses = {}`.
- **Reproduction or verification method:** Code inspection.
- **Impact:** Form answers submitted via `/api/rpc` `applyToDriveWithForm` are silently dropped (`responses` becomes `{}`), causing required form validation to fail or saving empty responses.
- **Recommended fix:** Accept `formResponses ?? responses` (or standardize on one key in both schema and service).
- **Production deployment implications:** Breaks drives with custom application forms.

**ID:** AUDIT-019
- **Severity:** Medium
- **Status:** Verified
- **Area:** Application & Offer Concurrency / Policy Consistency
- **Location:** `src/modules/applications/repositories/application-repo.ts:284, 315-318, 462-488, 700-777`; `src/modules/applications/services/application-service.ts:45-50, 154-161`; `src/modules/state-engine/services/transition-engine.ts:234-237, 289, 341`
- **Evidence:**
  1. `createApplicationAtomic` (`application-repo.ts:284`) runs at `READ COMMITTED` without `SELECT ... FOR UPDATE` on `students`, creating a TOCTOU race with concurrent `acceptOffer`.
  2. `transition-engine.ts:236` parses CTC via `.replace(/[^0-9.]/g, '')` (turning `"12-15 LPA"` into `1215`), whereas `application-service.ts:45-50` extracts the first number.
  3. `transition-engine.ts:234` allows `upgradePolicyCtcMultiplier = 0` to bypass upgrade limits (`currentMaxCtc * 0 === 0`); `application-repo.ts:315-318` omits `offerStatus: { not: 'revoked' }`.
  4. `updateOfferRecord` and `reviewOfferApprovalAtomic` mutate `Offer` without updating `Application.status`/`currentStage`.
- **Reproduction or verification method:** Code inspection.
- **Impact:** Inconsistent upgrade-CTC enforcement and potential `Offer`/`Application` stage drift.
- **Recommended fix:** Lock `students` row in `createApplicationAtomic`, unify `parseNumericCtc`, guard `multiplier <= 0`, and sync `Application` stage on offer mutations.
- **Production deployment implications:** Affects multi-offer policy accuracy.

---

## 11. Privacy and Compliance

### Verified Controls
- `/privacy` (`src/app/privacy/page.tsx`) and `/terms` (`src/app/terms/page.tsx`) are public, accurate, and mark `[INSTITUTION NAME]` / `[INSERT ...]` placeholders explicitly.
- `buildStudentDataExport` (`compliance-repo.ts:256-473`) scopes strictly to `(userId, studentId)`, bounds collections (`take: 200`), excludes `driveFileId`/`storagePath`, and audits without logging PII.
- `ErasureExternalOperation` (`compliance-repo.ts:602-1136`) enforces atomic claim (`attempts < max_attempts`), `maxAttempts: 5`, exponential backoff, `failed_permanent` promotion, and manual resolution with audit notes.
- `runTransientRetentionCleanup(500)` is wired into `POST /api/cron/process-jobs` (`route.ts:34-35`).

### Remaining Findings

**ID:** AUDIT-007
- **Severity:** High
- **Status:** Verified
- **Area:** Consent Enforcement
- **Location:** `src/app/(student)/layout.tsx:66-71, 147-180`; `src/modules/auth/policies/rpc-policies.ts`; `src/app/api/upload/route.ts`
- **Evidence:** `(student)/layout.tsx` displays a dismissible/non-blocking banner when `requiresRenewal` is true. Neither `rpc-policies.ts` nor `/api/upload` checks `userConsent` before allowing applications, offer acceptance, or uploads.
- **Reproduction or verification method:** Code inspection.
- **Impact:** Students can ignore policy/consent renewal indefinitely while continuing to use all portal mutations.
- **Recommended fix:** Enforce active required consent (`PRIVACY_POLICY_VERSION`, `TERMS_VERSION`) in `rpc-policies.ts` / `/api/upload` (or gate student mutations with a blocking modal + server check).
- **Production deployment implications:** Compliance/legal gap if consent is mandatory.

**ID:** AUDIT-020
- **Severity:** Medium
- **Status:** Verified
- **Area:** Erasure Completeness (Drive Files)
- **Location:** `src/modules/compliance/repositories/compliance-repo.ts:657, 832-838, 853, 892`; `src/infrastructure/storage/storage.config.ts:48-49`
- **Evidence:**
  1. Erasure only collects `driveFileId` from `studentDocument`, missing Drive file IDs referenced solely in `user.avatarUrl` or `studentProfile.resumeUrl`.
  2. `deleteStudentFile(fileId)` is called without `modeOverride: "delete"`, so it defaults to `GOOGLE_DRIVE_DELETE_MODE="trash"` (30-day retention in Trash).
- **Reproduction or verification method:** Code inspection.
- **Impact:** Avatar/resume Drive files can be orphaned after erasure, and erased files remain in Drive Trash unless `GOOGLE_DRIVE_DELETE_MODE=delete` is set.
- **Recommended fix:** Extract Drive `fileId`s from `avatarUrl` and `resumeUrl` into `ErasureExternalOperation`, and pass `modeOverride: "delete"` (or configure env explicitly).
- **Production deployment implications:** Residual personal files after erasure.

---

## 12. Google Drive File Storage

### Verified Controls
- **Private-by-Default Access:** `google-drive.storage.ts` never creates public Drive permissions; `/api/upload?fileId=...` streams bytes through Next.js with `Cache-Control: private, no-store, max-age=0` and `X-Content-Type-Options: nosniff`.
- **Upload Validation & Isolation:** `storage.types.ts` + `upload/route.ts` enforce byte limits (2MB avatar, 5MB resume/document), MIME/extension allowlists, and magic-byte signatures; non-staff uploads force `authUser.studentId` and block overwriting/deleting `verified` documents.
- **Folder Cache:** `drive_folder_cache` has RLS enabled (`20261209110000`).

### Remaining Findings

**ID:** AUDIT-021
- **Severity:** Low
- **Status:** Verified
- **Area:** Google Drive Ownership Match & Folder Race
- **Location:** `src/app/api/upload/route.ts:77, 82`; `src/infrastructure/storage/folder-manager.ts:78-155`
- **Evidence:** `verifyFileAccessAndOwnership` uses `{ contains: fileId }` on `avatarUrl` and `resumeUrl`; `inFlightFolders` is an in-process `Map`.
- **Reproduction or verification method:** Code inspection.
- **Impact:** Minor substring-matching looseness; harmless duplicate Drive folder creation if scaled beyond 1 instance.
- **Recommended fix:** Match exact `/api/upload?fileId=<id>` pattern for `avatarUrl`/`resumeUrl`.
- **Production deployment implications:** Low impact on single-instance PM2.

---

## 13. Backup and Disaster Recovery

### Verified Code & Local Tests
- `scripts/backup-db.sh` uses `flock`, `mktemp -d` (`chmod 700`), `trap cleanup EXIT INT TERM`, and `pg_dump --schema=auth --schema=public --format=custom --no-owner --no-acl`.
- `scripts/backup-lib.ts` & `scripts/backup-cli.ts` implement AES-256-GCM (`PLCENC01` + 16B salt + `scryptSync` + 12B IV + 16B auth tag), SHA-256 sidecar verification, `HEAD` `Content-Length` verification before retention pruning, and paginated `ListObjectsV2`.
- `scripts/restore-drill.ts` refuses non-local targets without `ALLOW_NON_LOCAL_RESTORE=YES_I_CONFIRM_NON_LOCAL_RESTORE` and verifies `pg_restore --exit-on-error`, row counts, and RLS.
- Local `tests/disaster-recovery-s3.test.ts` and `tests/disaster-recovery.test.ts` pass against local mock S3 and disposable local DB.

### Production Evidence

**ID:** AUDIT-005
- **Severity:** Critical
- **Status:** Verified
- **Area:** Production Backup & DR Infrastructure
- **Location:** `placely-vm` (`/home/ubuntu/placely/.env`, `crontab -l`, `which pg_dump`)
- **Evidence:**
  - **Production backup configuration:** Zero `BACKUP_*` env vars exist on `placely-vm`; `crontab -l` is empty; `pg_dump` is not installed (`apt` default on Ubuntu 24.04 is `postgresql-client` v16, which is incompatible with Supabase PostgreSQL `17.6`).
  - **Actual remote backup evidence:** None (no R2/S3 bucket or credentials provisioned).
  - **Actual restore evidence:** None (local drill only; no remote production restore drill has been run).
  - **RPO / RTO:** **Unachieved** (Supabase Free Tier has no automated backups or PITR).
- **Reproduction or verification method:** Read-only SSH check on `placely-vm`.
- **Impact:** Any accidental data deletion, failed migration, or DB corruption in production results in permanent, unrecoverable data loss.
- **Recommended fix:** Provision private Cloudflare R2 bucket + scoped token, configure `BACKUP_*` vars + `BACKUP_ENCRYPTION_KEY` on VM, install `postgresql-client-17` (PGDG), run first backup + disposable restore drill, and install daily cron.
- **Production deployment implications:** Absolute blocker before running production migrations or onboarding users.

---

## 14. Frontend and UX

### Verified Behaviors
- Custom modals used throughout (zero `window.confirm` / `window.prompt` / `window.alert`).
- Skip-to-content link, `role="dialog"`, `aria-modal`, Escape handling, and Turnstile gate on Google OAuth login (`src/app/page.tsx:50-66`).

### Remaining Findings

**ID:** AUDIT-022
- **Severity:** Medium
- **Status:** Verified
- **Area:** Frontend / Broken Features & Dead Routes
- **Location:** `src/modules/students/components/admin/StudentDetailModal.tsx:41-53`; `src/modules/analytics/services/analytics-service.ts:345-585`; `src/app/(student)/dashboard/page.tsx:93-96`; `src/app/(student)/settings/page.tsx:62-66`; `src/app/(student)/notifications/page.tsx:6-11`; `src/infrastructure/queue/queue-service.ts:265`; `src/app/admin/settings/page.tsx:27-36, 265-303, 525-533`; `src/app/(student)/drives/page.tsx:128-139`; `src/modules/applications/components/ProgressModals.tsx:474-483`
- **Evidence:**
  1. `generateStudentReport` / `generateSystemReport` return a `Blob` over `/api/rpc` JSON (`{}`), causing `URL.createObjectURL(blob)` in `StudentDetailModal.tsx:44` to throw `TypeError`.
  2. Student dashboard notice audience filtering reads `student_profiles?.specializations` (returns array) and `student_preferences?.work_mode_preference` (omitted by `getStudentProfile`), so both are always `undefined`.
  3. Student Settings "Notification Preferences" links to `/notifications` which immediately redirects to `/dashboard`; `SEND_BROADCAST_NOTICE` sets `link: "/notices"` which does not exist.
  4. Admin Settings tabs `branding`, `roles`, `notifications`, and `security` render "Next Sprint" placeholders; term/stage/policy toggles mutate state optimistically without rollback on error.
  5. Student `/drives` `getStudentInfo()` omits `id` and `registerNumber`, breaking `bypass_placement_lock_students` matching in `filteredDrives`.
  6. `ConfirmOfferAcceptanceModal` closes without an `isSubmitting` guard.
- **Reproduction or verification method:** Code inspection.
- **Impact:** Broken PDF export, dead notification links, broken lock-bypass UI, and placeholder admin settings tabs.
- **Recommended fix:** Serve PDF reports via a binary HTTP route (or base64), fix `getStudentProfile` / `getStudentInfo` shapes, remove/wire dead tabs/routes, and add error rollback + `isSubmitting` guards.
- **Production deployment implications:** Degrades admin reporting and student UX.

---

## 15. Performance and Scalability

**ID:** AUDIT-023
- **Severity:** Medium
- **Status:** Verified
- **Area:** Unbounded Queries, N+1 & 952 MiB VM Constraints
- **Location:** `src/modules/analytics/repositories/analytics-repo.ts:67, 114, 124, 134, 149, 159, 209-228`; `src/modules/documents/repositories/document-repo.ts:270, 397-427`; `src/modules/placements/services/drive-service.ts:116, 168`; `src/modules/applications/repositories/application-repo.ts:427, 654`; `src/modules/students/services/fetch-service.ts:88-98, 237`; `ecosystem.config.cjs:12`
- **Evidence:**
  - `analytics-repo.ts` loads full tables into Node memory for JS aggregation; `findLeaderboardDataset` silently truncates at `take: 500` (`name ASC`) and `LeaderboardView.tsx:50-54` runs `O(N^2)` lookups.
  - `findAdminDocumentsOverviewData`, `getDrives`, `getCompanies`, `findAllOffersWithDetails`, and `SEND_BROADCAST_NOTICE` / `EVALUATE_ELIGIBILITY_SHORTLIST` perform unbounded `findMany` queries.
  - `getAllStudents` (`fetch-service.ts:237`) bypasses its `500` cap when `options.limit` is supplied.
  - `bulkInsertOffersWithCompanyResolution` (`application-repo.ts:654`) runs `Promise.all` across all affected students unboundedly, risking connection-pool exhaustion (`connection_limit=5`).
  - `placely-vm` has **`952 MiB` RAM** (`177.6M` swap already in use) and `ecosystem.config.cjs` sets `max_memory_restart: "750M"`. Running `npm run build` on-VM while PM2 is running risks OOM.
  - `scripts/load-test.ts` only ran locally against 5 synthetic students, not against realistic row counts or the 952 MiB VM.
- **Reproduction or verification method:** Code inspection + SSH `free -h` on `placely-vm`.
- **Impact:** Memory spikes/OOM restarts under large college cohorts (1,000+ students) or concurrent `next build`.
- **Recommended fix:** Move analytics aggregations to SQL `COUNT`/`GROUP BY`, paginate/bound `findMany` queries, chunk `recalculateStudentPlacementStatus`, and stop/build carefully (or build in CI) on the 952 MiB VM.
- **Production deployment implications:** Operational capacity risk for college-wide scale.

---

## 16. Cloudflare Worker and Queue

**ID:** AUDIT-008
- **Severity:** High
- **Status:** Verified (Repo) / Blocked (Live Cloudflare)
- **Area:** Cloudflare Worker Configuration
- **Location:** `workers/placely-worker/wrangler.jsonc:13-15`; `workers/placely-worker/src/index.ts:34-36`
- **Evidence:**
  - `wrangler.jsonc:14` sets `"PLACELY_APP_URL": "http://127.0.0.1:3000"`.
  - Live Cloudflare Worker status, deployed version, and `QUEUE_SECRET_KEY` presence are **BLOCKED / NOT VERIFIED** (`wrangler` not installed and no auth in `~/.config/.wrangler`).
  - Worker `index.ts:35` uses plain `!==` string comparison for `QUEUE_SECRET_KEY` (minor timing side-channel, unlike `/api/cron/process-jobs` which uses `timingSafeEqual`).
- **Reproduction or verification method:** File inspection + `ls ~/.config/.wrangler`.
- **Impact:** Scheduled cron (`*/15 * * * *`) cannot wake production `https://140.245.220.193.sslip.io/api/cron/process-jobs` if deployed with `127.0.0.1:3000`, leaving background jobs, erasure outbox retries, and transient retention cleanup unexecuted.
- **Recommended fix:** Authenticate `wrangler`, set `PLACELY_APP_URL` to `https://140.245.220.193.sslip.io`, set `QUEUE_SECRET_KEY` secret, deploy, and verify cron logs.
- **Production deployment implications:** Background jobs & erasure outbox depend on this.

**ID:** AUDIT-024
- **Severity:** Medium
- **Status:** Verified
- **Area:** Queue Leasing & Shortlist Rule Key Mismatch
- **Location:** `src/infrastructure/queue/queue-service.ts:156-224, 484-496, 544`
- **Evidence:** `claimPendingJobs` claims `FOR UPDATE SKIP LOCKED` in a comment (`line 544`), but actually uses `findMany` + per-row `updateMany` (`1 + 2N` queries). `EVALUATE_ELIGIBILITY_SHORTLIST` (`484-496`) reads `rules.minCgpa` / `rules.maxArrears`, while drive rules use snake_case (`min_cgpa` / `max_active_arrears`).
- **Reproduction or verification method:** Code inspection.
- **Impact:** Extra DB round-trips per job cycle; async shortlist job may skip criteria if rules use snake_case.
- **Recommended fix:** Use `$queryRaw` `FOR UPDATE SKIP LOCKED` and support both snake_case and camelCase keys.
- **Production deployment implications:** Reliability of async shortlist evaluation.

---

## 17. OCI Production Infrastructure

**ID:** AUDIT-004
- **Severity:** Critical
- **Status:** Verified
- **Area:** OCI VM Deployment & Configuration Drift
- **Location:** `placely-vm` (`140.245.220.193`) vs `ecosystem.config.cjs`, `Caddyfile`, `scripts/deploy-oci.sh`, `scripts/rollback-oci.sh`
- **Evidence:**
  - **Hardware/OS:** Ubuntu 24.04 (`7.0.0-1013-oracle`), `2` vCPU, `952 MiB` RAM, `2.0 GiB` swap (`177.6M` used), `45G` disk (`36G` free), Node `v22.23.5`, npm `10.9.9`, PM2 `7.1.4`, Caddy `v2.11.9`, `iptables` allows TCP `22, 80, 443`.
  - **TLS:** Valid Let's Encrypt cert for `140.245.220.193.sslip.io` (valid `Dec 9 2026` – `Mar 9 2027`).
  - **Mismatches:**
    1. Running app is in `/home/ubuntu/placely` (lowercase) and **not a Git repo** (`ecosystem.config.cjs` expects `/home/ubuntu/Placely`, and `deploy-oci.sh`/`rollback-oci.sh` require Git).
    2. Running app is an older Dec 8 build: both `https://140.245.220.193.sslip.io/api/health/live` and `http://127.0.0.1:3000/api/health/live` return **`HTTP 404`**.
    3. `/etc/caddy/Caddyfile` lacks `health_uri /api/health/ready` and access logging from repo `Caddyfile`.
    4. VM `.env` is missing `APP_ENV`, `CLOUDFLARE_WORKER_URL`, and all `BACKUP_*` vars.
    5. `postgresql-client-17` is not installed.
    6. Local `oci` CLI session is expired (**BLOCKED** for OCI control-plane inspection).
- **Reproduction or verification method:** Read-only SSH + `curl` + `openssl s_client`.
- **Impact:** Automated deploy/rollback scripts cannot run, production lacks all Dec 9 security/compliance fixes, and Caddy/uptime health checks cannot function.
- **Recommended fix:** Clone repo into `/home/ubuntu/Placely`, migrate `.env` with missing vars, update `/etc/caddy/Caddyfile`, deploy via `deploy-oci.sh`, and switch PM2 to `/home/ubuntu/Placely`.
- **Production deployment implications:** Core cutover requirement.

---

## 18. CI/CD and Release Engineering

- **GitHub Actions CI (`.github/workflows/ci.yml`):** **VERIFIED.** Uses Node `22`, Supabase CLI `3.5.0`, `npm ci --legacy-peer-deps`, `prisma validate/generate/migrate deploy/migrate status/migrate diff`, `tsc --noEmit`, `eslint --quiet`, `npm audit --omit=dev --audit-level=critical`, `npm test`, `npm run build`, and Playwright E2E against a disposable local Supabase stack. Run `48273794350` on `d255ada882721dc8b1f317d0a025a3abd21b1b58` passed (`5m36s`).
- **Gaps:**
  - **No CD / Automated Deployment Workflow:** `.github/workflows/` has only `ci.yml`; deployment is manual via `scripts/deploy-oci.sh`.
  - **Upgrade-Path CI Gap:** CI tests `prisma migrate deploy` on a fresh disposable Supabase DB, not against an existing legacy schema without `_prisma_migrations` (like production).
  - **Non-fatal Runner Notice:** `actions/checkout@v4`, `actions/setup-node@v4`, `supabase/setup-cli@v1` target Node 20 for action runtime and are forced onto Node 24 by GitHub runners.

---

## 19. Dependencies and Supply Chain

Ran `npm audit --omit=dev --json` (exit code `1`): **0 Critical, 7 High, 8 Moderate (15 total)**.

| Package | Installed / Range | Severity | Advisory | Reachability & Context | Recommended Action |
|---|---|---|---|---|---|
| `xlsx` | `^0.18.5` | **High** | `GHSA-4r6h-8v6p-xvw6` (Prototype Pollution), `GHSA-5pgg-2g8v-p4x9` (ReDoS) | Used in client/admin Excel import/export (`StudentImportModal.tsx` etc.). **No fix available** in `xlsx`. | Migrate `xlsx` usages to a maintained parser or strictly isolate/limit untrusted spreadsheets. |
| `exceljs` (`unzipper`, `archiver`, `glob`, `uuid`, `rimraf`) | `^4.4.0` | **High** | `GHSA-2756-j7rr-9464` (Zip Slip in `unzipper <=0.12.3`), `GHSA-c6wh-w8c3-cv3g`, `GHSA-w5hq-g745-h8pq` | Server/client Excel export; `unzipper` is reachable if parsing untrusted `.xlsx` zip streams. | Evaluate `exceljs` replacement or restrict to write-only export. |
| `dompurify` | `<=3.4.18` (transitive via `jspdf`) | **High** | `GHSA-hrxw-jjj6-2g2j` + 14 moderate/low advisories | Transitive via `jspdf` (`^4.2.1`) used in client/server PDF generation. | Update `jspdf`/overrides (`fixAvailable: true`). |
| `zod` | `^4.4.3` (`<4.6.6`) | **High** | `GHSA-mrhx-c7xc-m3w5` (memory exhaustion on oversized collections) | **Directly reachable** on `/api/rpc` schema validation (`rpc-schemas.ts`). | Upgrade `zod` to `>=4.6.6` (`fixAvailable: true`). |
| `brace-expansion` | `<=1.1.20` | **High** | `GHSA-3jxr-9vmj-r5cp`, `GHSA-mh99-v99m-4gvg`, `GHSA-rgw5-rvv9-x895`, `GHSA-qhr7-859c-m2p7`, `GHSA-6j4f-fj2g-mc7p` | Transitive dependency. | Run `npm audit fix` (non-breaking). |
| `source-map-js` | `1.0.0 - 1.2.1` | **High** | `GHSA-68fv-2mgg-jv7q` (DoS) | Transitive build/CSS dependency. | Update via lockfile refresh (`fixAvailable: true`). |
| `fflate` / `baseline-browser-mapping` | `0.8.0-0.8.2` / `<2.11.0` | **Moderate** | `GHSA-px8p-9vwx-vf98`, `GHSA-w5vr-8v7q-w6rv` | Transitive (`jspdf` / Next). | Update via lockfile refresh (`fixAvailable: true`). |

---

## 20. Test Quality and Coverage

- **Local Execution Results (`d255ada`):**
  - `npx prisma validate`: **PASS** (exit `0`)
  - `npx tsc --noEmit`: **PASS** (exit `0`)
  - `npm run lint -- --quiet`: **PASS** (exit `0`)
  - `npm test`: **PASS** — `108/108` tests (`0` failed, `0` skipped, `11.05s`) across 20 test files (`15` real DB/Supabase integration files, `5` unit/static/mock-S3 files).
  - `npm run build`: **PASS** (exit `0`, `14s`)
  - `npm run test:e2e`: **NOT RUN locally in this session** (verified passing in GitHub Actions CI Run `48273794350`; `playwright.config.ts` targets local `127.0.0.1:3100` only).
- **Test Quality Gaps:**
  1. `e2e/student-lifecycle.spec.ts:82-145` submits `applyToDrive` and `acceptOffer` via `page.request.post("/api/rpc")` instead of clicking through the actual UI (`DriveDetailModal`, Turnstile, `/progress`, `ConfirmOfferAcceptanceModal`).
  2. `tests/frontend-a11y-ux.test.ts` uses static regex checks on `.tsx` source rather than runtime DOM/keyboard/focus-trap assertions.
  3. `e2e/admin-staff-and-responsive.spec.ts:33-54` intercepts `/api/rpc` with 500 but only asserts URL, not error UI rendering.
  4. `e2e/compliance-privacy.spec.ts:67-69` clicks `.first()` on `"Review"` without scoping to the created test row.

---

## 21. Previous Remediation Verification

| Area | Previous Claim | Verdict | Evidence & Remaining Gaps |
|---|---|---|---|
| **P0-A** | Student auth & PII protection | **PARTIALLY FIXED** | `updateStudentProfile`, `upsertStudentDocument`, `logAudit` fixed locally; **gap:** `getLeaderboardData` `anon-N` correlates with alphabetical `name ASC`, `leetcode_count` self-editable, URL schemes unchecked. |
| **P0-B1** | Backend application eligibility | **PARTIALLY FIXED** | Core eligibility & `PlacementPolicy` enforced in `createApplicationAtomic`; **gap:** `applyToDriveWithForm` drops `formResponses` (`responses` mismatch), missing `FOR UPDATE` student lock, soft-delete blocks reapplication. |
| **P0-B2** | Offer acceptance & state consistency | **PARTIALLY FIXED** | `acceptOffer` schema aligned, `FOR UPDATE` + `expectedCurrentStage` implemented; **gap:** CTC range parser `"12-15"` -> `1215`, `multiplier === 0` bypass, `updateOfferRecord` doesn't sync `Application`. |
| **P0-C** | Prisma schema & migration alignment | **PARTIALLY FIXED** | Fixed in repo & local CI; **NOT FIXED in production** (`_prisma_migrations` absent, 8 migrations unapplied). |
| **P0-D** | Session refresh | **PARTIALLY FIXED** | Custom HttpOnly cookies + `proxy.ts` refresh work for single-instance; **gap:** `/api/upload` early errors drop cookies, `DELETE` logout doesn't revoke via refresh token, process-local `Map` limits scaling. |
| **P0-E** | Privacy, consent, export, erasure, retention | **PARTIALLY FIXED** | `/privacy`, `/terms`, export, and cron cleanup wired; **gap:** consent is non-blocking and unverified server-side; erasure misses `avatarUrl`/`resumeUrl` Drive files & defaults to `trash`; tables missing in production. |
| **P0-E-H** | Erasure RLS & outbox | **PARTIALLY FIXED** | Implemented in repo (`20261209150000`); **not applied in production**. |
| **P0-E-H1** | Erasure retry limits | **VERIFIED FIXED** | Atomic `attempts < max_attempts` claim, `failed_permanent`, and manual resolution verified in `compliance-repo.ts` & tests. |
| **P1-A** | API/RPC hardening | **PARTIALLY FIXED** | 123/123 schemas exist, timing-safe cron/sheet-sync; **gap:** ~18 permissive `z.unknown()` schemas, URL scheme gaps, `updateStudentDocumentEntry` `id`/`docId` mismatch, trusted proxy IP headers. |
| **P1-B** | DB performance & integrity | **PARTIALLY FIXED** | 25 indexes in `20261209130000` (unapplied in prod); **gap:** unbounded `findMany` in analytics/documents/drives, `Promise.all` pool burst in bulk offer import. |
| **P1-C** | Monitoring & observability | **PARTIALLY FIXED** | `/api/health/*` & `logStructured` implemented locally; **returning 404 in production**, external uptime alerting not configured. |
| **P1-D** | Frontend accessibility & UX | **PARTIALLY FIXED** | Custom modals & ARIA dialogs present; **gap:** broken PDF RPC download, dead `/notifications` & `/notices` links, placeholder admin settings tabs, broken dashboard audience filter. |
| **P1-E** | CI/CD deployment safety | **VERIFIED FIXED** (CI) / **PARTIALLY FIXED** (CD) | CI Run `48273794350` passed; no automated CD and CI doesn't test legacy DB upgrade path. |
| **P1-F** | Documentation & configuration | **PARTIALLY FIXED** | Runbooks & `.env.example` accurate, **but** `ecosystem.config.cjs` (`/home/ubuntu/Placely`) and `wrangler.jsonc` (`127.0.0.1:3000`) mismatch production. |
| **P2-A** | E2E | **PARTIALLY FIXED** | 4 Playwright specs pass in CI; student apply/accept flows bypass UI via `/api/rpc`. |
| **P2-B** | Load testing | **PARTIALLY FIXED** | `scripts/load-test.ts` runs locally on 5 synthetic students; never tested against realistic row counts or 952 MiB OCI VM. |
| **P2-C** | Security/adversarial testing | **PARTIALLY FIXED** | `tests/security-adversarial.test.ts` passes locally; production still exposes `anon` grants and `Allow public` policies. |
| **P2-D** | Disaster recovery | **NOT FIXED** (Prod) | Runbooks exist, **zero** production backups or restore drills exist. |
| **P2-D1** | Encrypted off-VM backup tooling | **VERIFIED FIXED** (Code) / **NOT FIXED** (Prod) | Scripts & local mock-S3 tests pass; unconfigured on `placely-vm`. |
| **P3-A** | Repo cleanup, commits & CI | **VERIFIED FIXED** | Clean working tree, `.env.example` tracked, CI Run `48273794350` green. |
| **P3-B1** | Production infrastructure inventory | **VERIFIED** | Completed via SSH + read-only DB inspection; Cloudflare Worker live state remains blocked. |
| **P3-B2** | Production DB baseline & backup preflight | **VERIFIED** | Completed; identified `0_init` baseline requirement, `postgresql-client-17` requirement, and `Allow public ...` RLS gap. |
| **P3-B3** | Backup provisioning & first restore drill | **BLOCKED** | Stopped at preflight: awaiting R2 bucket/credentials, `BACKUP_ENCRYPTION_KEY`, and approval to install `postgresql-client-17`. |

---

## 22. Production Readiness Checklist

- [x] GitHub CI passing (`d255ada`, Run `48273794350`)
- [x] Local `prisma validate`, `tsc`, `eslint`, `npm test` (`108/108`), `npm run build` passing
- [ ] Off-VM encrypted production backup provisioned, executed, and restore-drilled
- [ ] `postgresql-client-17` and daily backup cron installed on `placely-vm`
- [ ] Production Supabase `_prisma_migrations` baselined (`0_init`) and all 8 pending migrations deployed
- [ ] Residual `13` `Allow public ...` RLS policies dropped and `proofs` / `student-documents` buckets privatized
- [ ] `placely-vm` migrated to Git-backed `/home/ubuntu/Placely` at `d255ada` with complete `.env`, Caddy health checks, and `200 OK` on `/api/health/ready`
- [ ] Cloudflare Worker `placely-worker` updated to `https://140.245.220.193.sslip.io`, `QUEUE_SECRET_KEY` set, and cron verified
- [ ] Critical code bugs fixed (`applyToDriveWithForm`, consent enforcement, leaderboard correlation, `zod` upgrade)

---

## 23. Blockers Before Production

1. **Provision Off-VM Backup Storage & `BACKUP_ENCRYPTION_KEY` + Install `postgresql-client-17`** (AUDIT-005).
2. **Baseline & Migrate Production DB + Drop `13` `Allow public ...` Policies + Privatize Legacy Storage Buckets** (AUDIT-001, AUDIT-002, AUDIT-003, AUDIT-017).
3. **Fix High-Severity Code Bugs** (`applyToDriveWithForm` `formResponses` key, server-side consent enforcement, `getLeaderboardData` `anon-N` correlation, `acceptOffer` CTC parser, `zod >= 4.6.6`) (AUDIT-006, AUDIT-007, AUDIT-009, AUDIT-010, AUDIT-019).
4. **Deploy Current Code to `/home/ubuntu/Placely` on `placely-vm`, Update Caddy & `.env`, and Deploy Cloudflare Worker** (AUDIT-004, AUDIT-008).

---

## 24. Recommended Remediation Roadmap

1. **Phase 1 — Backup & DR Gate (Immediate):** Provision private Cloudflare R2 bucket + scoped token, configure `BACKUP_*` + `BACKUP_ENCRYPTION_KEY` on `placely-vm`, install `postgresql-client-17`, run first `scripts/backup-db.sh`, execute disposable `restore-drill.ts`, and install daily cron.
2. **Phase 2 — Targeted Code Fixes (Before Cutover):** Fix `applyToDriveWithForm` (`formResponses` -> `responses`), enforce consent server-side, remove alphabetical `anon-N` correlation in `getLeaderboardData`, fix `parseNumericCtc` & `createApplicationAtomic` `FOR UPDATE`, wrap `/api/upload` errors with `withAuthCookies`, fix PDF download route, and add a forward-only migration dropping `Allow public ...` policies. Upgrade `zod` (`npm audit fix`).
3. **Phase 3 — Production Database Migration:** Run duplicate-offer pre-check, baseline `0_init` (`prisma migrate resolve --applied "0_init"`), run `prisma migrate deploy` (including the `Allow public ...` cleanup migration), and privatize legacy Supabase storage buckets.
4. **Phase 4 — VM & Worker Cutover:** Clone repo to `/home/ubuntu/Placely`, migrate `.env` (`APP_ENV=production`, `CLOUDFLARE_WORKER_URL`, `BACKUP_*`), update `/etc/caddy/Caddyfile`, deploy via `deploy-oci.sh`, switch PM2, verify `/api/health/ready` `200 OK`, and deploy `placely-worker` targeting `https://140.245.220.193.sslip.io`.

---

## 25. Evidence and Commands Appendix

| Command / Check | Result / Exit Code | Scope |
|---|---|---|
| `git rev-parse --abbrev-ref HEAD && git rev-parse HEAD` | `all`, `d255ada882721dc8b1f317d0a025a3abd21b1b58` (exit `0`) | Local repo |
| `npx prisma validate` | Valid (exit `0`) | Local schema |
| `npx tsc --noEmit` | Passed (exit `0`) | Full codebase |
| `npm run lint -- --quiet` | Passed (exit `0`) | Full codebase |
| `npm audit --omit=dev --json` | `15` vulns: `0` critical, `7` high, `8` moderate (exit `1`) | Production deps |
| `npm test` | `108/108` passed, `0` failed, `0` skipped, `11.05s` (exit `0`) | Local `127.0.0.1:54322` |
| `npm run build` | Passed, `14s` (exit `0`) | Local production build |
| `gh run watch 48273794350` | `success` (`5m36s`, 18 active steps passed, 1 failure-artifact step skipped) | GitHub Actions CI |
| `ssh ubuntu@140.245.220.193` (read-only) | `placely-vm`, 2 vCPU, 952 MiB RAM, `/home/ubuntu/placely` non-Git, no `pg_dump`, no crontab | Production OCI VM |
| `curl -i https://140.245.220.193.sslip.io/api/health/live` | `HTTP/2 404` | Production HTTPS |
| `openssl s_client` on `140.245.220.193:443` | Valid Let's Encrypt cert (`Dec 9 2026` – `Mar 9 2027`) | Production TLS |
| Read-only `pg` query via `DIRECT_URL` | PG `17.6`, `max_connections=60`, `_prisma_migrations` absent, `student_projects` RLS `false`, 45 `anon`/`public` policies | Production Supabase |
| `wrangler` / `oci` CLI checks | **BLOCKED** (`wrangler` unauthenticated; `oci` session expired) | Cloudflare / OCI API |
