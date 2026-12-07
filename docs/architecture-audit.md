# Placely — Architecture Audit & Modular Monolith Migration Plan (Phase 0)

> **Status**: Phase 0 Audit Complete (Read-Only Analysis — No Application Code Modified)  
> **Repository**: `luckycelestial/Placely` (Branch: `all`)  
> **Date**: 2026-12-07  
> **Baseline Scope**: 156 source files in `src/` (37,229 LOC), 6 test suites in `tests/` (1,070 LOC), 4 Prisma migrations + schema, and 1 Cloudflare Worker in `workers/placely-worker/`.

---

## 1. Executive Summary

Placely is an integrated Next.js 16 (App Router) campus placement management platform built on Supabase (PostgreSQL + Auth), Prisma ORM, Cloudflare R2 (object storage), Cloudflare Turnstile (bot protection), and Cloudflare Workers (background job wakeup & cron).

The codebase currently suffers from **organic layering drift** typical of rapid full-stack iteration:
1. **Duplicate Client/Server Service Trees**: `src/services/` contains ~3,450+ LOC of legacy client-side Supabase services that mirror `src/server/services/`, including stale business logic (such as the deprecated `autoCreateOfferAndPlaceStudent()` in `src/services/applications.ts`).
2. **Broken Client/Server Boundaries**:
   - Server modules (`src/server/services/students/fetch.ts`, `bulk.ts`) import client-side `@/services/settings` (which attempts relative `fetch('/api/rpc')` and references `localStorage`).
   - `'server-only'` modules contain browser APIs (`uploadAvatar` in `src/server/services/students/mutations.ts` uses `fetch('/api/upload')` and `FileReader`; `src/server/services/settings.ts` and `problemNumbers.ts` access `localStorage`).
   - UI pages (`src/app/(student)/documents/page.tsx`, `src/app/admin/documents/page.tsx`, `src/components/coding/CompletedProblemsView.tsx`) bypass `/api/rpc` and query Supabase directly from the browser.
3. **Bypassed State Engine & Non-Transactional Writes**: While `src/server/services/state-engine/transition-engine.ts` implements an atomic Prisma transaction for ATS transitions, several mutation paths (`acceptOffer`, `bulkCreateOffers`, `autoShortlistDriveApplicants`, `reviewOfferApproval`) still mutate `applications`, `offers`, and `students.placement_status` directly via `serverDb` (Supabase PostgREST), bypassing timeline auditing and status recalculation.
4. **Dual Database Client Split**: `transition-engine.ts` and three REST routes use Prisma, while 12 other server service files use Supabase PostgREST (`serverDb`), preventing cross-domain atomic transactions.
5. **Oversized UI Files & Scattered Business Logic**: Eligibility evaluation is implemented three times with mismatched schema keys; cross-analytics runs on the client over `getAllStudents()`; several route pages exceed 700–1,300 LOC (`documents`, `drive-dialog`, `drives`, `ats`, `progress`, `notices`).

This document records the baseline verification results, complete codebase inventory, domain/security/state-engine audit findings, target Modular Monolith architecture, enforceable boundary rules, and a concrete **156-file migration plan** across Phases 1–6.

---

## 2. Technology Stack & Deployment Baseline

### 2.1 Framework, Runtime & Dependencies (`package.json`)
- **Framework**: Next.js `16.4.6` (App Router, Turbopack dev server, `src/proxy.ts` replacing `middleware.ts`)
- **Language / Runtime**: TypeScript `^5` (`strict: true`, `@/*` -> `./src/*` in `tsconfig.json`), React `19.2.4`
- **Database & ORM**:
  - PostgreSQL (Supabase Local CLI / Supabase Cloud)
  - Prisma `^6.3.1` (`@prisma/client` `6.19.3` generated in `node_modules`)
  - `@supabase/supabase-js` `^2.105.1` (Auth + PostgREST client & service-role admin client)
  - `pg` `^8.22.0`
- **Storage, Security & Cloud Integrations**:
  - Cloudflare R2 (`@aws-sdk/client-s3` `^3.1175.0`, `@aws-sdk/s3-request-presigner`)
  - Cloudflare Turnstile (client widget + server siteverify)
  - Cloudflare Worker (`workers/placely-worker/`, `@cloudflare/workers-types`, `wrangler.jsonc` with 15-min cron trigger `*/15 * * * *`)
- **UI, Charts, Forms & Document Export**:
  - Tailwind CSS `^4` (`@tailwindcss/postcss`), `framer-motion`, `react-icons` (`lu`, `si`, `fa`), `sonner`, `recharts`
  - `react-hook-form`, `@hookform/resolvers`, `zod` `^4.4.3`
  - `jspdf`, `jspdf-autotable`, `xlsx`
- **Testing & Linting**:
  - Node built-in test runner via `tsx --conditions=react-server --test tests/*.test.ts`
  - ESLint `^9` (`eslint-config-next/core-web-vitals`, `eslint-config-next/typescript`)

### 2.2 Deployment & CI Configuration
- **Next.js Config (`next.config.ts`)**: Single rewrite `/api/leetcode-graphql` → `https://leetcode.com/graphql`.
- **Edge/Proxy (`src/proxy.ts`)**: Applies security headers (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`, `x-middleware-type`). Does **not** enforce authentication.
- **CI Pipeline (`.github/workflows/ci.yml`)**: Starts Supabase CLI (`supabase start`), generates Prisma client, runs `tsc --noEmit`, `npm run lint`, `prisma migrate deploy`, `prisma migrate status`, `npm test`, and `npm run build` on `main`, `master`, and `all`.
- **Background Worker (`workers/placely-worker/wrangler.jsonc`)**: Standalone TypeScript worker forwarding `/wake`, `/process`, `/api/cron/process-jobs`, and 15-minute cron events to Next.js `POST /api/cron/process-jobs` using `QUEUE_SECRET_KEY`. Excluded from root `tsconfig.json` and `eslint.config.mjs`.

### 2.3 Baseline Verification Results (Recorded 2026-12-07)

| Check | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| **TypeScript Check** | `npx tsc --noEmit` | **PASS** (exit 0) | 0 errors across `src/` and `tests/` |
| **ESLint** | `npm run lint` | **PASS w/ Warnings** (exit 0) | **0 errors, 246 warnings** (`@typescript-eslint/no-explicit-any`, `@typescript-eslint/no-unused-vars`, `react-hooks/set-state-in-effect`) |
| **Automated Tests** | `npm test` | **PASS** (exit 0) | **24/24 tests passing** across 6 suites (`auth-permissions`, `placement-state-engine`, `queue`, `rpc-security`, `smoke`, `workflows`), 890ms–4.7s |
| **Production Build** | `npm run build` | **PASS** (exit 0) | Prisma Client generated + Next.js compiled cleanly; 34 App Router endpoints built (26 static `○`, 8 dynamic `ƒ`) |

> **Pre-existing ESLint / Technical Debt Baseline**: The 246 ESLint warnings and unused files (e.g., `src/app/admin/ats/use-ats-tracker.ts`, `src/services/*` shadow duplicates) are pre-existing.

---

## 3. Complete Inventory of the Existing Codebase

### 3.1 App Router Pages & Layouts (27 Route Files)

| Route | File | LOC | Primary Domain / Responsibility |
| :--- | :--- | :--- | :--- |
| `/` | `src/app/page.tsx` | 376 | Login portal (Google OAuth, Turnstile, local dev quick login) |
| `/auth/callback` | `src/app/auth/callback/page.tsx` | 125 | OAuth callback, role & student lookup via browser Supabase client |
| `/dev-login` | `src/app/dev-login/page.tsx` | 154 | Local dev persona switcher (`active_admin_email`, `active_student_id`) |
| `/(student)/layout.tsx` | `src/app/(student)/layout.tsx` | 72 | Student portal guard (checks `getActiveStudentId()`, renders `StudentShell`) |
| `/dashboard` | `src/app/(student)/dashboard/page.tsx` | 347 | Student KPIs, recent activity, filtered notices/events |
| `/profile` | `src/app/(student)/profile/page.tsx` | 385 | Student profile, academic scores, career preferences, social links |
| `/drives` | `src/app/(student)/drives/page.tsx` | 361 | Student job drives discovery, eligibility filtering, apply flow |
| `/progress` | `src/app/(student)/progress/page.tsx` | 738 | Application pipeline, offers/joining dates, LeetCode sync, projects |
| `/documents` | `src/app/(student)/documents/page.tsx` | **1,313** | Student documents center (R2 upload, Drive link check, direct Supabase CRUD) |
| `/leaderboard` | `src/app/(student)/leaderboard/page.tsx` | 11 | Wrapper around `LeaderboardView` |
| `/settings` | `src/app/(student)/settings/page.tsx` | 94 | **Static placeholder** settings UI (non-functional cards) |
| `/applications` | `src/app/(student)/applications/page.tsx` | 23 | Redirect shim → `/progress` |
| `/offers` | `src/app/(student)/offers/page.tsx` | 23 | Redirect shim → `/progress` |
| `/notifications` | `src/app/(student)/notifications/page.tsx` | 19 | Redirect shim → `/dashboard` |
| `/admin/layout.tsx` | `src/app/admin/layout.tsx` | 65 | Admin/staff gate querying `users` via browser Supabase client |
| `/admin/dashboard` | `src/app/admin/dashboard/page.tsx` | 452 | TPO KPIs, recent drives, approvals, tasks; imports `DriveDialog` |
| `/admin/students` | `src/app/admin/students/page.tsx` | 461 | Student directory, filters, bulk import, CRUD, detail modal |
| `/admin/groups` | `src/app/admin/groups/page.tsx` | 681 | Custom groups, placement groups, placement lock management |
| `/admin/drives` | `src/app/admin/drives/page.tsx` | 843 | Companies, job drives, templates CRUD |
| `/admin/ats` | `src/app/admin/ats/page.tsx` | **841** | Kanban ATS board, drag-and-drop, bulk stage moves, custom stages |
| `/admin/notices` | `src/app/admin/notices/page.tsx` | 680 | Notices, events, RSVPs, outbox (currently commented out in sidebar) |
| `/admin/documents` | `src/app/admin/documents/page.tsx` | **832** | Admin document review, broadcast doc requests, direct Supabase CRUD |
| `/admin/reports` | `src/app/admin/reports/page.tsx` | 564 | Placement funnel, dept/company/year/group tabs, client cross-analytics |
| `/admin/leaderboard` | `src/app/admin/leaderboard/page.tsx` | 11 | Wrapper around `LeaderboardView` |
| `/admin/settings` | `src/app/admin/settings/page.tsx` | 474 | System settings (academic year, infra metrics, drive stages) |

### 3.2 Feature-Colocated UI Components, Types & Hooks (40 Files)
- **Admin ATS**: `ats-candidate-card.tsx`, `ats-column.tsx`, `ats-modals.tsx`, `types.ts` (re-exports state-engine stage helpers), `use-ats-tracker.ts` (**209 LOC, unused**)
- **Admin Drives**: `company-dialog.tsx`, `drive-dialog.tsx` (**907 LOC**), `template-dialog.tsx`
- **Admin Documents**: `BroadcastModal.tsx`, `DeleteConfirmationModal.tsx`, `DetailsModal.tsx`, `EditModal.tsx`, `PreviewModal.tsx`
- **Admin Groups**: `CreateGroupModal.tsx`, `GroupConfigDrawer.tsx`, `GroupHeader.tsx`, `GroupTable.tsx` (494 LOC)
- **Admin Notices**: `event-dialog.tsx`, `notice-dialog.tsx`, `outbox-modal.tsx`, `rsvp-modal.tsx`
- **Admin Reports**: `CompanyTab.tsx`, `DepartmentTab.tsx`, `DrillDownPanel.tsx`, `GroupTab.tsx`, `OverviewTab.tsx`, `ReportsUiPrimitives.tsx`, `YearTab.tsx`, `types.ts`
- **Admin Students**: `StudentDetailModal.tsx`, `StudentFilters.tsx`, `StudentFormModal.tsx`, `StudentImportModal.tsx`, `StudentTable.tsx`, `types.ts`
- **Student Drives**: `drive-card.tsx`, `drive-detail-modal.tsx`, `filter-drawer.tsx`, `types.ts` (contains `resolveDriveState` business logic)
- **Student Profile**: `AcademicScoresCard.tsx`, `CareerPreferencesCard.tsx`, `ProfessionalLinksCard.tsx`, `ProfileHeaderCard.tsx`, `ProfileUiPrimitives.tsx`
- **Student Progress**: `CodingProfileTab.tsx`, `PipelineCard.tsx`, `PlacementStreamsTab.tsx`, `ProgressModals.tsx`, `ProjectsPortfolioTab.tsx`, `types.ts`

### 3.3 Shared / Global Components (`src/components/`, 23 Files)
- **Shells & Nav**: `layout/admin-shell.tsx`, `layout/student-shell.tsx`, `navigation/admin-sidebar.tsx`, `navigation/admin-header.tsx`, `navigation/admin-bottom-nav.tsx`, `navigation/sidebar.tsx`, `navigation/header.tsx`, `navigation/bottom-nav.tsx`, `navigation/nav-config.ts`, `navigation/design-toggle.tsx`, `navigation/typography-toggle.tsx`
- **UI Primitives**: `ui/CohortSelector.tsx`, `ui/CompanyLogo.tsx`, `ui/ExportDropdown.tsx`, `ui/SearchableSelect.tsx`, `ui/skeleton.tsx`, `ui/stat-card.tsx`, `theme-sync.tsx`, `turnstile-widget.tsx`
- **Misplaced Domain Views**: `student/active-drives.tsx`, `student/notification-inbox.tsx`, `student/profile-completeness.tsx`, `student/profile-section.tsx`, `leaderboard/LeaderboardView.tsx` (395 LOC), `coding/CompletedProblemsView.tsx` (607 LOC), `dev/DevDock.tsx` (217 LOC)

### 3.4 API Endpoints (`src/app/api/`, 8 Route Handlers)

| Endpoint | File | Auth Mechanism | Role / Purpose |
| :--- | :--- | :--- | :--- |
| `POST /api/rpc` | `src/app/api/rpc/route.ts` (420 LOC) | `getAuthenticatedUser` + `ACTION_POLICIES` + Turnstile on 3 actions | Central RPC dispatcher delegating to `serverServices` |
| `POST/GET/DELETE /api/upload` | `src/app/api/upload/route.ts` (208 LOC) | `getAuthenticatedUser` + path ownership check | Cloudflare R2 object upload, delete, presigned GET |
| `GET /api/students` | `src/app/api/students/route.ts` (57 LOC) | `getAuthenticatedUser` (`role === 'admin'`) | Admin student directory lookup via Prisma |
| `GET /api/students/demo` | `src/app/api/students/demo/route.ts` (84 LOC) | Disabled when `NODE_ENV === 'production'` | Returns seeded/fallback demo student personas via Prisma |
| `POST /api/sheet-sync` | `src/app/api/sheet-sync/route.ts` (89 LOC) | `x-api-key` (`SHEET_SYNC_API_KEY`) | External Google Sheet student upsert via Prisma |
| `POST/GET /api/cron/process-jobs` | `src/app/api/cron/process-jobs/route.ts` (35 LOC) | Bearer `QUEUE_SECRET_KEY` | Worker/Cron trigger for `runJobProcessingCycle(25)` |
| `POST /api/turnstile/verify` | `src/app/api/turnstile/verify/route.ts` (35 LOC) | Public (verifies Cloudflare token) | Login Turnstile verification |
| `GET /api/validate-drive-link` | `src/app/api/validate-drive-link/route.ts` (62 LOC) | **Unauthenticated** | Fetches Google Drive/Docs URL to check public visibility |

### 3.5 Server Services (`src/server/`, 15 Files) & Client Services (`src/services/`, 12 Files)

**Authoritative Server Layer (`src/server/`)**:
- `src/server/index.ts` (25 LOC): Flattens all server service exports into `serverServices: Record<string, any>`.
- `src/server/services/students/{fetch,mutations,bulk,index}.ts` (1,213 LOC total)
- `src/server/services/drives.ts` (354 LOC)
- `src/server/services/applications.ts` (519 LOC)
- `src/server/services/state-engine/transition-engine.ts` (424 LOC)
- `src/server/services/workflows.ts` (506 LOC)
- `src/server/services/analytics.ts` (593 LOC)
- `src/server/services/communications.ts` (335 LOC)
- `src/server/services/core.ts` (211 LOC)
- `src/server/services/settings.ts` (227 LOC)
- `src/server/services/queue.ts` (499 LOC)
- `src/server/services/infrastructure.ts` (121 LOC)
- `src/server/services/problemNumbers.ts` (207 LOC — dead/misplaced mock file)

**Client Layer (`src/services/`)**:
- `src/services/database.ts` (101 LOC): Exports named wrappers + dynamic `Proxy` `db` calling `apiCall(prop, ...args)`.
- `src/services/settings.ts` (120 LOC): Client RPC wrapper for settings + `DEFAULT_CUSTOM_GROUPS` + `localStorage` fallback.
- `src/services/problemNumbers.ts` (206 LOC): Client-side `localStorage` + `SEEDED_STUDENTS` + `FAMOUS_PROBLEMS` used by `CompletedProblemsView.tsx`.
- **Unused Legacy Duplicates (9 files, ~3,450 LOC)**: `analytics.ts`, `applications.ts`, `communications.ts`, `core.ts`, `drives.ts`, `students/{index,fetch,mutations,bulk}.ts`.

### 3.6 Core `src/lib/` Utilities (15 Files)
- **Database & Infrastructure**: `prisma.ts`, `server-db.ts`, `supabase.ts`, `r2.ts`, `env.ts`
- **Auth & Security**: `auth-server.ts`, `turnstile-server.ts`, `dev-config.ts`, `api-client.ts`
- **State Engine (Isomorphic Pure Logic)**: `state-engine/types.ts`, `state-engine/stage-resolver.ts`, `state-engine/transition-rules.ts`
- **Domain & Shared Helpers**: `batch-utils.ts` (Batch/Year domain standard), `export-utils.ts` (couples `db.logAudit` with XLSX/jsPDF), `utils.ts` (`cn` + notice audience matcher `isStudentInAudience` / `formatAudienceDisplay`)

---

## 4. Deep Architectural Findings

### 4.1 Business Domains Identified
Derived strictly from active application features and Prisma models (`prisma/schema.prisma`, 24 models):
1. **Authentication & Access Control (`auth`)**: Google OAuth via Supabase Auth, Turnstile bot protection, server session/header authentication (`auth-server.ts`), RPC policy gate, dev-mode persona management.
2. **Students & Profiles (`students`)**: `User` + `Student` + `StudentProfile` + `StudentProject`, directory pagination/filtering, academic tracking, bulk onboarding, Google Sheet sync, coding profile stats.
3. **Documents & Storage (`documents`)**: `StudentDocument`, R2 upload/delete/presigned retrieval, admin verification workflows, broadcast document-request notices, Drive link validation.
4. **Placements — Drives, Companies & Policies (`placements`)**: `Company`, `JobDrive`, `DriveRound`, `DriveRoundResult`, `DriveTemplate`, `PlacementPolicy`, dynamic application `FormQuestion` schema/validation.
5. **Eligibility & Shortlisting (`eligibility`)**: Drive eligibility criteria evaluation, placement-lock enforcement/bypass rules, shortlist generation, auto-shortlisting.
6. **Applications & Offers (`applications`)**: `Application`, `Offer`, ATS Kanban board UI, offer issuance/acceptance/revocation, joining date tracking, bulk offer import.
7. **Placement State Engine (`state-engine`)**: Canonical statuses (`CanonicalApplicationStatus`, `CanonicalStudentPlacementStatus`, `CanonicalOfferStatus`), authoritative `metaStage` resolution, FSM transition validation, atomic `ApplicationTimeline` persistence & status recalculation.
8. **Communications (`communications`)**: `Notice`, `Event`, `NoticeRsvp`, `Notification`, audience targeting (`isStudentInAudience`), notification dispatch & deadline reminders.
9. **Analytics & Reporting (`analytics`)**: Dashboard KPIs, funnel & trend aggregations, department/company/year/group drilldowns, `PlacementHistory`, `AnalyticsSnapshot`, Leaderboard, Excel/PDF exports.
10. **Administration (`administration`)**: `Setting` (academic year completion, custom groups, ATS defaults), `AdminTask`, `AuditLog`, infrastructure & free-tier quota telemetry.

### 4.2 Tight Coupling, Circular Risks & Misplaced Logic

| Issue | Location(s) | Impact |
| :--- | :--- | :--- |
| **Server imports Client RPC module** | `src/server/services/students/fetch.ts:3`, `bulk.ts:3` → `@/services/settings` | Calls `apiCall("getSystemSettings")` (`fetch("/api/rpc")`) inside Node server; silently fails back to `{ isAcademicYearCompleted: false }`! |
| **Browser APIs in `'server-only'` modules** | `students/mutations.ts:352` (`fetch('/api/upload')`, `FileReader`); `settings.ts:26` & `problemNumbers.ts:94` (`localStorage`) | Dead/unsafe runtime code inside `'server-only'` files; confuses bundlers and contributors. |
| **Direct DB calls in UI Pages** | `src/app/(student)/documents/page.tsx` (10 queries), `src/app/admin/documents/page.tsx` (8 queries), `src/app/admin/layout.tsx`, `src/app/auth/callback/page.tsx` | Bypasses `/api/rpc`, service layer, and server authorization; breaks when local dev student has no Supabase JWT under RLS. |
| **Business logic in UI / Route Handlers** | `(student)/drives/types.ts` & `drives/page.tsx` (eligibility rules); `admin/reports/page.tsx` (`getClientCrossAnalytics`); `api/sheet-sync/route.ts`, `api/students/route.ts`, `api/students/demo/route.ts` | Logic duplicated with drifted field names (`min_cgpa` vs `minCgpa`, `branches` vs `allowedDepartments`). |
| **Cross-page UI coupling** | `src/app/admin/dashboard/page.tsx:27` imports `../drives/drive-dialog` | Prevents isolated refactoring of drives UI. |
| **Untyped Dynamic Proxy RPC** | `src/services/database.ts` (`db: any`) & `src/server/index.ts` (`serverServices: Record<string, any>`) | Defeats TypeScript compile-time contract checks between client callers and RPC endpoints. |
| **Giant Monolithic Files** | `(student)/documents/page.tsx` (1,313), `drive-dialog.tsx` (907), `admin/drives/page.tsx` (843), `admin/ats/page.tsx` (841), `admin/documents/page.tsx` (832) | Tightly interleaves UI rendering, form state, validation, and data-fetching. |
| **Dead & Duplicate Files** | 9 unused files in `src/services/*` (~3,450 LOC) + unused `src/app/admin/ats/use-ats-tracker.ts` (209 LOC) | Maintenance trap; `src/services/applications.ts` still hosts the buggy `autoCreateOfferAndPlaceStudent`. |

### 4.3 Authentication, Authorization & Security Analysis
- **Server Auth (`src/lib/auth-server.ts`)**: Verifies Bearer JWT via `serverDb.auth.getUser(token)`, maps `users.role`, and falls back to `x-placely-admin-email` / `x-placely-student-id` only when `NODE_ENV !== 'production'`.
- **RBAC Role Gap (`staff` vs `admin`)**: `src/app/admin/layout.tsx:40` allows both `admin` and `staff` (`officer@placement.edu` is seeded as `staff`), whereas `auth-server.ts:49` maps non-`admin`/non-`student` roles to `'guest'` during JWT login, and `api/rpc/route.ts` checks `role !== 'admin'` everywhere!
- **Coarse RPC Authorization**: `src/app/api/rpc/route.ts` enforces `ACTION_POLICIES`, ownership sanitizers on student updates, and Turnstile checks on 3 mutations. However:
  - `getApplications`, `getDrives`, `updateDrive`, `transitionApplication` have no per-drive/staff scope validation or optimistic version checks.
  - `GET /api/validate-drive-link` lacks `getAuthenticatedUser()` protection.
  - `/api/sheet-sync` and `/api/cron/process-jobs` allow hardcoded default dev secrets (`dev-sheet-sync-key-12345`, `placely-queue-dev-secret`) whenever `NODE_ENV !== 'production'` (so staging/preview must ensure `NODE_ENV === 'production'` or explicit env secrets).
- **RLS & Triggers (`prisma/migrations/20261123144500_enable_row_level_security`)**: Triggers protect `users.role` escalation and student academic/placement column tampering; `20261123174500_harden_admin_trigger_roles` allows `postgres`/`supabase_admin`/`service_role`. However, `documents/page.tsx` calls `supabase` directly from the client without a JWT in local dev persona mode.

### 4.4 Placement State Engine Audit
- **Authoritative Core (Clean)**:
  - `src/lib/state-engine/types.ts`: Defines `CanonicalApplicationStatus` (`Applied`, `Shortlisted`, `In Review`, `Selected`, `Offered`, `Accepted`, `Joined`, `Rejected`, `Withdrawn`), `CanonicalStudentPlacementStatus`, `CanonicalOfferStatus`, `CanonicalOfferAcceptance`, `CanonicalOfferJoining`.
  - `src/lib/state-engine/stage-resolver.ts`: Honors per-drive `eligibilityRules.stages[].metaStage` and uses token matching instead of naive substring checks.
  - `src/lib/state-engine/transition-rules.ts`: Pure FSM validator (`validateTransition`, `canTransition`) handling role rules (`student` vs `admin`/`staff`), `force` overrides, and `requiresOfferRevocation` rollback detection.
  - `src/server/services/state-engine/transition-engine.ts`: Executes atomic `prisma.$transaction` updating `Application`, appending `ApplicationTimeline`, upserting/revoking `Offer`, recalculating `Student.placementStatus`, and queuing async notifications.
- **Confirmed Gaps / Bypass Paths**:
  1. **Bypass in `src/server/services/applications.ts`**:
     - `acceptOffer()` (lines 398–458) writes directly to `offers` and `applications` via `serverDb` outside `prisma.$transaction`, skips `ApplicationTimeline` logging, and doesn't validate via `validateTransition()`.
     - `bulkCreateOffers()` (lines 279–370) + `assignPlacementLockIfEnabled()` (line 254) blindly mark `placement_status = 'placed'` without calling `recalculateStudentPlacementStatus()` or checking `acceptanceStatus` / `PlacementPolicy` (`maxOffersAllowed`, `upgradePolicyCtcMultiplier`).
     - `applyToDrive()` (line 108) doesn't record an initial `ApplicationTimeline` entry, validate eligibility or placement lock server-side, or prevent closed-drive applications (unlike `workflows.ts:applyToDriveWithForm`).
  2. **Bypass in `src/server/services/workflows.ts`**:
     - `autoShortlistDriveApplicants()` (lines 273–300) performs N+1 updates directly on `applications` (`status`/`current_stage`), bypassing `bulkTransitionApplications` and skipping `ApplicationTimeline`.
     - `reviewOfferApproval()` (lines 404–466) sets `acceptance_status` to `'approved'` / `'rejected'` (which aren't even in `CanonicalOfferAcceptance`: `'pending' | 'accepted' | 'declined'`) and never calls `recalculateStudentPlacementStatus()`.
  3. **Concurrency / Idempotency**: `transitionApplication` reads `app` *before* opening `prisma.$transaction` (TOCTOU race on concurrent staff updates), lacks `expectedCurrentStage` / `expectedVersion` optimistic concurrency check, and `SEND_APPLICATION_NOTIFICATION` queue jobs lack deduplication keys.
  4. **Unused Policy & Round Models**: `PlacementPolicy`, `DriveRound`, and `DriveRoundResult` exist in `prisma/schema.prisma` but are not wired into `transition-engine.ts` or ATS stage transitions.
  5. **Analytics Status Drift**: `src/server/services/analytics.ts` queries `'applied'`, `'shortlisted'`, `'interviewing'`, `'in_progress'`, `'offered'`, `'selected'` (lowercase/legacy strings), causing zero counts against canonical Title Case statuses (`'Applied'`, `'Shortlisted'`, `'In Review'`, `'Offered'`, etc.).
  6. **ATS UI Matching by String**: `src/app/admin/ats/page.tsx:303-305` resolves the candidate's drive during All-Drives drag-and-drop by comparing `"${company} - ${role}"` instead of `drive_id`.

### 4.5 Database Access Patterns & N+1 Queries
- **Dual Client Split**: Prisma (`transition-engine.ts` + 3 API routes) vs Supabase PostgREST `serverDb` (12 server services). Migrating repository internals incrementally to Prisma (or clean repository interfaces wrapping Prisma/serverDb) enables true `$transaction` boundaries.
- **Missing Transactions**: `createStudent`, `syncStudentRow`, `deleteDrive`, `deleteCompany`, `bulkCreateStudents`, `bulkCreateOffers`, `reviewStudentDocument`, `reviewOfferApproval`.
- **N+1 / Unbounded Queries**:
  - `drives.ts:updateAllDriveStages` (loops N drives, sequential updates)
  - `workflows.ts:autoShortlistDriveApplicants` (loops N apps, sequential updates)
  - `students/bulk.ts:bulkUploadResults` (fires N concurrent individual updates via `Promise.all`)
  - `analytics.ts` (`getDepartmentAnalytics`, `getCompanyAnalytics`, `getYearAnalytics`, `getCrossAnalytics`) & `core.ts:getLeaderboardData` load entire tables into memory instead of SQL aggregations / `groupBy` / `count`.

### 4.6 Incomplete, Static, Mocked & Partial Features (Preserved, Not Silently Replaced)
1. **Coding Practice Tracker (`src/server/services/problemNumbers.ts`, `src/services/problemNumbers.ts`, `CompletedProblemsView.tsx`)**: Hardcoded 40 `FAMOUS_PROBLEMS`, hardcoded 8 `SEEDED_STUDENTS`, backed by browser `localStorage` (`placely_student_solved_problems_v2`).
2. **Student Settings (`src/app/(student)/settings/page.tsx`)**: Static decorative cards with no handlers or DB persistence.
3. **Student Redirect Shims**: `/applications`, `/offers` → `/progress`; `/notifications` → `/dashboard` (while dashboard bell icon still links to `/notifications`).
4. **Admin Notices (`src/app/admin/notices/page.tsx`)**: Active route, commented out in `nav-config.ts`.
5. **Predictive Analytics**: `getReportStats().atRisk` is hardcoded to `0`; `PredictiveTeaser` in `ReportsUiPrimitives.tsx` is static UI; `AnalyticsSnapshot` model is unused.
6. **Admin Tasks (`admin_tasks`)**: UI reads active rows (`getAdminTasks`), but no workflow updates task counts dynamically.

---

## 5. Target Modular Monolith Architecture

### 5.1 Directory Structure

```text
Placely/
├── src/
│   ├── app/                          # Next.js App Router (thin routing, layouts, API route handlers only)
│   │   ├── (student)/                # Student portal pages (delegating to modules/*/components & hooks)
│   │   ├── admin/                    # Admin portal pages (delegating to modules/*/components & hooks)
│   │   ├── api/                      # REST/RPC entrypoints (thin auth/validation/dispatch)
│   │   ├── auth/
│   │   ├── dev-login/
│   │   ├── layout.tsx
│   │   ├── globals.css
│   │   └── page.tsx
│   ├── modules/                      # Business-domain modules (client & server explicit boundaries)
│   │   ├── auth/                     # Authentication, Turnstile, RBAC policies, dev login personas
│   │   ├── students/                 # Student directory, profiles, academics, projects, sheet/bulk sync
│   │   ├── documents/                # Document center, R2 upload/presign, Drive link verify, approval
│   │   ├── placements/               # Companies, job drives, templates, forms, placement policies
│   │   ├── eligibility/              # Pure eligibility evaluator, placement-lock checks, shortlisting
│   │   ├── applications/             # Applications, ATS board UI/hooks, offers & joining workflows
│   │   ├── state-engine/             # Canonical statuses, stage resolver, FSM rules, atomic transitions
│   │   ├── communications/           # Notices, events, RSVPs, in-app notifications, reminders
│   │   ├── analytics/                # Dashboard stats, placement reports, cross-analytics, leaderboard
│   │   └── administration/           # System settings, custom groups, admin tasks, audit logs, infra metrics
│   ├── infrastructure/               # Technical integrations (domain-agnostic)
│   │   ├── database/                 # prisma.ts, server-db.ts, supabase-browser.ts, tx helpers
│   │   ├── storage/                  # Cloudflare R2 provider + StorageProvider interface
│   │   ├── queue/                    # background_jobs repository, runner, cron/worker triggers
│   │   └── integrations/             # Cloudflare Turnstile, outbound webhooks, Google Drive link probe
│   ├── shared/                       # Domain-independent UI primitives, layout shells, generic utils
│   │   ├── api-client/               # Typed RPC client + auth header injection + upload client
│   │   ├── components/               # ui/*, layout/*, navigation/*, theme-sync
│   │   ├── utils/                    # cn, batch-utils, export-utils (injected audit callback)
│   │   └── types/                    # Common pagination, API response, result types
│   └── proxy.ts                      # Security headers middleware
├── workers/
│   └── placely-worker/               # Cloudflare Worker cron & webhook trigger (kept independent)
├── prisma/                           # Schema, migrations, SQL seed/init scripts
├── tests/                            # Integration & unit tests (plus module-level tests where suited)
└── docs/                             # Architecture, boundaries, state-engine, progress docs
```

> **Why these 10 modules?** Every module corresponds directly to substantial existing features and database tables in Placely. Smaller tightly coupled concepts (`companies` + `drive_templates` + `forms` → `placements`; `users` role helpers → `auth`/`students`) are kept together rather than creating 30-line micro-modules, avoiding artificial over-abstraction.

### 5.2 Standard Module Anatomy (Server vs Client Split)
Because Next.js 16 bundles Client Components separately from Server Components/API handlers (`server-only`), **every module exposes distinct entry points**:

```text
src/modules/<domain>/
├── index.ts              # Client-safe public API (types, pure functions, hooks, client components, RPC callers)
├── server.ts             # Server-only public API (`import 'server-only'`; services, repositories, policies)
├── components/           # Domain React UI components
├── hooks/                # Client hooks (state, optimistic updates, data fetching)
├── services/             # Server use cases & orchestration (coordinates repositories & other modules)
├── repositories/         # Prisma / DB persistence encapsulated per module
├── schemas/              # Zod validation & DTO contracts
├── policies/             # Server RBAC & business constraint checks
└── types/                # Isomorphic TypeScript interfaces & canonical domain models
```

---

## 6. Enforceable Architectural Boundaries

### 6.1 Dependency Rules
1. **`src/app/` → `modules/*/index.ts` (client pages) or `modules/*/server.ts` (API routes/RSC)**: Routes must be thin shells without inline SQL/Prisma/PostgREST queries or business rules.
2. **`modules/*/services/` → own `repositories/` + other `modules/*/server.ts` (public server API) + `infrastructure/`**: Services orchestrate business logic; no module may import another module's internal `repositories/` or private files.
3. **`modules/*/repositories/` → `infrastructure/database/`**: Encapsulate all Prisma / Supabase DB reads & writes. Each table has one **primary write owner**:
   - `auth`: `users` (role/status auth checks)
   - `students`: `students`, `student_profiles`, `student_projects` (+ user creation sync with `auth`)
   - `documents`: `student_documents` (+ R2 objects via `infrastructure/storage`)
   - `placements`: `companies`, `job_drives`, `drive_rounds`, `drive_templates`, `placement_policies`
   - `applications`: `applications`, `offers`, `drive_round_results` (status/stage/offer transitions delegated to `state-engine`)
   - `state-engine`: `application_timeline` (append-only) + atomic transactional updates coordinating `applications`, `offers`, `students.placementStatus`
   - `communications`: `notices`, `events`, `notice_rsvps`, `notifications`
   - `analytics`: `analytics_snapshots`, `placement_history` (read-only queries across tables via explicit read views/services)
   - `administration`: `settings`, `admin_tasks`, `audit_logs`
   - `infrastructure/queue`: `background_jobs`
4. **`shared/` → Zero domain or infrastructure imports**: `shared/` must remain domain-independent (e.g., `export-utils` accepts an optional `onExportComplete` callback instead of importing `db.logAudit`).
5. **No Browser Privileges**: `src/lib/supabase.ts` (`infrastructure/database/supabase-browser.ts`) may **only** be used by `modules/auth` (OAuth/session) and must never be used in `documents`, `students`, `applications`, etc. for table CRUD.
6. **Zero Circular Dependencies**:
   - `state-engine` sits below `applications` and `eligibility`: `applications` → `state-engine`; `eligibility` → `placements` (read) & `students` (read) & `state-engine` (bulk transition); `state-engine` → `infrastructure/database`, `infrastructure/queue` (via job contract). Neither `state-engine` nor `eligibility` imports UI or `applications`.

### 6.2 Module Dependency Graph

```mermaid
flowchart TD
  App["src/app (Pages & API Routes)"]
  Auth["modules/auth"]
  Admin["modules/administration"]
  Students["modules/students"]
  Documents["modules/documents"]
  Placements["modules/placements"]
  Eligibility["modules/eligibility"]
  Applications["modules/applications"]
  StateEngine["modules/state-engine"]
  Comms["modules/communications"]
  Analytics["modules/analytics"]
  Infra["src/infrastructure (DB, R2, Queue, External)"]
  Shared["src/shared (UI, API Client, Utils)"]

  App --> Auth & Admin & Students & Documents & Placements & Eligibility & Applications & StateEngine & Comms & Analytics & Shared
  Applications --> StateEngine & Placements & Eligibility & Students
  Eligibility --> Placements & Students & StateEngine
  Documents --> Auth & Comms & Admin
  Placements --> Comms & StateEngine
  Students --> Auth & Admin & Placements
  Comms --> Infra
  Analytics --> Infra & Shared
  Admin --> Infra & Shared
  StateEngine --> Infra & Shared
  Auth --> Infra & Shared
```

### 6.3 Automated Boundary Enforcement Plan (Phase 1)
Configure ESLint `no-restricted-imports` rules in `eslint.config.mjs` to fail lint on:
- Importing `@/infrastructure/database/server-db` or `@/infrastructure/database/prisma` outside `repositories/`, `infrastructure/`, or `tests/`.
- Importing `@/infrastructure/database/supabase-browser` outside `src/modules/auth/`.
- Importing internal module subdirectories (`@/modules/*/repositories/*`, `@/modules/*/services/*`) from outside that module (must go through `@/modules/<name>` or `@/modules/<name>/server`).
- Importing `src/modules/*` or `src/infrastructure/*` from `src/shared/*`.
- Importing legacy `@/services/*` or `@/server/*` once Phase 6 completes.

---

## 7. Concrete File-Level Migration Plan

### Phase Summary & Sequence Justification
| Phase | Focus | Why Here |
| :--- | :--- | :--- |
| **Phase 1** | Foundation (`infrastructure/`, `shared/`, ESLint boundaries) | Establishes DB, R2, queue, typed API client, and lint rules before moving business modules. |
| **Phase 2** | `auth` & `administration` | All protected endpoints and `getSystemSettings()` (currently broken in `students`!) depend on these. |
| **Phase 3** | `students`, `placements`, `eligibility`, `documents` | Core entities and eligibility rules needed by applications and workflows. |
| **Phase 4** | `state-engine` & `applications` | Eliminates all bypass paths (`acceptOffer`, `bulkCreateOffers`, `autoShortlistDriveApplicants`), wires `PlacementPolicy`, fixes optimistic locking. |
| **Phase 5** | `communications` & `analytics` | Aligns analytics with canonical state engine statuses, eliminates full-table scans & client cross-analytics. |
| **Phase 6** | Cleanup, typed RPC, doc completion & verification | Deletes dead `src/services/*`, unused `use-ats-tracker.ts`, enables strict ESLint boundaries, completes `docs/`. |

---

### Complete 156-File Mapping (`src/` + `tests/` + `workers/`)

#### A. Infrastructure & Shared (`Phase 1`)
| Current Path | Target Path | Action / Notes |
| :--- | :--- | :--- |
| `src/lib/prisma.ts` | `src/infrastructure/database/prisma.ts` | Move & re-export from `infrastructure/database/index.ts` |
| `src/lib/server-db.ts` | `src/infrastructure/database/server-db.ts` | Move (add `server-only` boundary check) |
| `src/lib/supabase.ts` | `src/infrastructure/database/supabase-browser.ts` | Restrict usage strictly to `modules/auth` |
| `src/lib/r2.ts` | `src/infrastructure/storage/r2.ts` | Wrap behind `StorageProvider` interface in `infrastructure/storage/index.ts` |
| `src/server/services/queue.ts` | `src/infrastructure/queue/queue-service.ts` | Extract job handlers registration / decouple direct `bulkCreateStudents` import via callback/registry |
| `src/lib/turnstile-server.ts` | `src/infrastructure/integrations/turnstile.ts` | Move external Cloudflare verify integration |
| `src/app/api/validate-drive-link/route.ts` | Extract logic → `src/infrastructure/integrations/drive-link.ts` | Route stays at `src/app/api/validate-drive-link/route.ts` with added auth check |
| `src/lib/env.ts` | `src/config/env.ts` (or `src/shared/config/env.ts`) | Centralize & validate server/client env |
| `src/lib/api-client.ts` | `src/shared/api-client/index.ts` | Keep typed `apiCall`, `authenticatedFetch`, `uploadFileToR2`, `getSignedDownloadUrl` |
| `src/lib/batch-utils.ts` | `src/shared/utils/batch-utils.ts` | Preserve mandatory `getBatchDetails` standard |
| `src/lib/utils.ts` | Split: `cn` → `src/shared/utils/cn.ts`; `isStudentInAudience`/`formatAudienceDisplay` → `src/modules/communications/utils/audience.ts` | Remove domain logic from shared utils |
| `src/lib/export-utils.ts` | `src/shared/utils/export-utils.ts` | Remove `@/services/database` import; accept optional `onAudit` callback |
| `src/components/ui/*` (6 files) | `src/shared/components/ui/*` | Domain-agnostic (`CohortSelector` moves to `modules/administration` or accepts props!) |
| `src/components/layout/*` (2 files) | `src/shared/components/layout/*` | `admin-shell.tsx`, `student-shell.tsx` |
| `src/components/navigation/*` (9 files) | `src/shared/components/navigation/*` | Move; decouple `header.tsx` & `admin-sidebar.tsx` from direct `dev-config` / `supabase` calls via `modules/auth` & `modules/students` hooks |
| `src/components/theme-sync.tsx` | `src/shared/components/theme-sync.tsx` | Keep global UI theme synchronizer |
| `src/proxy.ts` | `src/proxy.ts` | **Keep in place** (Next.js 16 convention) |

#### B. `modules/auth` & `modules/administration` (`Phase 2`)
| Current Path | Target Path | Action / Notes |
| :--- | :--- | :--- |
| `src/lib/auth-server.ts` | `src/modules/auth/services/session-server.ts` | Fix `staff` role resolution (`officer@placement.edu`) alongside `admin` |
| `src/lib/dev-config.ts` | `src/modules/auth/utils/dev-session.ts` | Expose via `modules/auth` client entry |
| `src/components/turnstile-widget.tsx` | `src/modules/auth/components/TurnstileWidget.tsx` | Move auth UI widget |
| `src/components/dev/DevDock.tsx` | `src/modules/auth/components/DevDock.tsx` | Move dev persona switcher |
| `src/app/page.tsx`, `src/app/auth/callback/page.tsx`, `src/app/dev-login/page.tsx` | Keep routes in `src/app/`; extract auth/user resolution logic into `src/modules/auth/` | Remove direct `supabase.from('users')` in `auth/callback/page.tsx` -> RPC/API |
| `src/app/admin/layout.tsx`, `src/app/(student)/layout.tsx` | Keep Next layouts in `src/app/`; delegate checks to `modules/auth` | Replace direct `supabase.from('users')` check in `admin/layout.tsx` with server session endpoint |
| `src/server/services/settings.ts` | `src/modules/administration/services/settings-service.ts` + `repositories/settings-repo.ts` | Remove dead browser `localStorage` code from server file |
| `src/services/settings.ts` | Split: client hooks/RPC calls → `src/modules/administration/client.ts`; `CustomGroup` & defaults → `types/` | Fix server `students` bug importing client `settings.ts` |
| `src/server/services/infrastructure.ts` | `src/modules/administration/services/infrastructure-service.ts` | Move quota & DB telemetry |
| `src/server/services/core.ts` (tasks & audit parts) | `src/modules/administration/services/audit-service.ts` & `tasks-service.ts` | Split mixed `core.ts` into rightful modules |
| `src/app/admin/groups/*` (5 files) | Keep route shell `src/app/admin/groups/page.tsx`; move components → `src/modules/administration/components/groups/*` | Decouple group rule logic from UI |
| `src/app/admin/settings/page.tsx` | Keep route shell; extract sections → `src/modules/administration/components/settings/*` | Thin route wrapper |

#### C. `modules/students`, `modules/documents`, `modules/placements`, `modules/eligibility` (`Phase 3`)
| Current Path | Target Path | Action / Notes |
| :--- | :--- | :--- |
| `src/server/services/students/{fetch,mutations,bulk,index}.ts` | `src/modules/students/{repositories,services,schemas,types}/*` | Split into `student-repo.ts`, `student-service.ts`, `bulk-import-service.ts`; use Prisma `$transaction` for `createStudent` & `syncStudentRow`; fix `uploadAvatar` bug |
| `src/server/services/core.ts` (project CRUD) | `src/modules/students/services/projects-service.ts` | Move `getStudentProjects`, `create/update/deleteStudentProject` |
| `src/app/api/students/route.ts`, `demo/route.ts`, `sheet-sync/route.ts` | Keep thin HTTP handlers in `src/app/api/*`; delegate DB queries to `src/modules/students/server.ts` | Remove direct `prisma` queries from route handlers |
| `src/server/services/problemNumbers.ts` & `src/services/problemNumbers.ts` | `src/modules/students/services/coding-problems-mock.ts` (client-only or marked TODO) | Remove `'server-only'` file containing `localStorage`; preserve mock behavior explicitly |
| `src/components/coding/CompletedProblemsView.tsx` | `src/modules/students/components/CompletedProblemsView.tsx` | Move out of generic `src/components/` |
| `src/components/student/profile-completeness.tsx`, `profile-section.tsx` | `src/modules/students/components/` | Move out of generic `src/components/` |
| `src/app/(student)/profile/*` (6 files) & `src/app/admin/students/*` (7 files) | Keep thin route `page.tsx`; move domain cards/modals/types → `src/modules/students/components/` & `types/` | Enforce thin routing layer |
| `src/app/(student)/settings/page.tsx` | Keep route in `src/app/(student)/settings/page.tsx` | Preserved static placeholder (documented as incomplete) |
| `src/server/services/core.ts` (document CRUD) & `workflows.ts:reviewStudentDocument` | `src/modules/documents/{services,repositories,policies}/*` | Add RPC actions for all document operations currently run via browser Supabase |
| `src/app/api/upload/route.ts` | Keep route in `src/app/api/upload/route.ts`; call `modules/documents` policy & `infrastructure/storage` | Thin HTTP adapter |
| `src/app/(student)/documents/page.tsx` (1,313 LOC) & `src/app/admin/documents/*` (6 files) | Thin route `page.tsx`; extract hooks & modals → `src/modules/documents/components/*` & `hooks/` | **Eliminate all 18 direct browser `supabase` queries**; route via `/api/rpc` |
| `src/server/services/drives.ts` | `src/modules/placements/{repositories,services,schemas,types}/*` | Split into `company-repo`, `drive-repo`, `template-repo`, `policy-repo`; make `deleteDrive`/`deleteCompany` transactional; fix N+1 `updateAllDriveStages` |
| `src/server/services/workflows.ts` (`reviewDriveApproval`, `validatePlacementFormResponses`) | `src/modules/placements/services/` & `src/modules/placements/schemas/form-validator.ts` | Consolidate custom drive form validation & drive approval |
| `src/components/student/active-drives.tsx` | `src/modules/placements/components/ActiveDrivesWidget.tsx` | Move out of generic `src/components/` |
| `src/app/admin/drives/*` (4 files) & `src/app/(student)/drives/*` (5 files) | Keep route `page.tsx`; move `DriveDialog`, `CompanyDialog`, `TemplateDialog`, `DriveCard`, etc. → `src/modules/placements/components/*` | Fixes `admin/dashboard` importing `../drives/drive-dialog`! |
| `src/server/services/workflows.ts` (`evaluateStudentEligibility`, `generateDriveEligibilityShortlist`, `autoShortlistDriveApplicants`) + `src/app/(student)/drives/types.ts` (`resolveDriveState`) | `src/modules/eligibility/{services,policies,types}/*` | **Single authoritative eligibility + placement-lock evaluator** (supports canonical `eligibilityRules` & legacy `eligibility_rules` keys cleanly) |

#### D. `modules/state-engine` & `modules/applications` (`Phase 4`)
| Current Path | Target Path | Action / Notes |
| :--- | :--- | :--- |
| `src/lib/state-engine/{types,stage-resolver,transition-rules}.ts` | `src/modules/state-engine/{types,domain}/stage-resolver.ts`, `transition-rules.ts` | Re-export client-safe pure functions via `modules/state-engine/index.ts` |
| `src/server/services/state-engine/transition-engine.ts` | `src/modules/state-engine/services/transition-engine.ts` + `repositories/` | Read inside `$transaction` / optimistic stage guard to eliminate TOCTOU; wire `PlacementPolicy`; deduplicate notifications |
| `src/server/services/applications.ts` | `src/modules/applications/{services,repositories,types}/*` | Route `applyToDrive`, `acceptOffer`, `updateOffer*`, `bulkCreateOffers`, `setOfferJoiningDate` through `state-engine` & Prisma transactions; eliminate `assignPlacementLockIfEnabled` bypass |
| `src/server/services/workflows.ts` (`applyToDriveWithForm`, `reviewOfferApproval`) | `src/modules/applications/services/` | Merge `applyToDrive` + `applyToDriveWithForm` cleanly; align `reviewOfferApproval` with canonical offer statuses + placement recalculation |
| `src/server/services/core.ts` (`getPendingApprovals`) | `src/modules/applications/services/offer-service.ts` | Offer approval query belongs to `applications` |
| `src/app/admin/ats/*` (5 active files; delete unused `use-ats-tracker.ts`) | Thin route `src/app/admin/ats/page.tsx`; components & unified hook → `src/modules/applications/components/ats/*` & `hooks/useAtsBoard.ts` | Fix `"Company - Role"` string drive lookup → use `drive_id`; fix double fetch in `ats/page.tsx` |
| `src/app/(student)/progress/*` (7 files) & shims `(student)/applications/page.tsx`, `(student)/offers/page.tsx` | Thin route `progress/page.tsx`; components → `src/modules/applications/components/progress/*` | Keep `/applications` & `/offers` redirect shims for backward compatibility |

#### E. `modules/communications` & `modules/analytics` (`Phase 5`)
| Current Path | Target Path | Action / Notes |
| :--- | :--- | :--- |
| `src/server/services/communications.ts`, `core.ts:getNoticeRsvps`, `workflows.ts:scanAndQueueDeadlineReminders` | `src/modules/communications/{repositories,services,utils,types}/*` | Consolidate notices, events, RSVPs, in-app notifications, deadline reminders |
| `src/components/student/notification-inbox.tsx` | `src/modules/communications/components/NotificationInbox.tsx` | Move out of `src/components/student/` |
| `src/app/admin/notices/*` (5 files) & `src/app/(student)/notifications/page.tsx` | Thin route `admin/notices/page.tsx`; components → `src/modules/communications/components/` | Keep `/notifications` redirect shim |
| `src/server/services/analytics.ts`, `core.ts:getLeaderboardData` | `src/modules/analytics/{repositories,services,types}/*` | Fix status strings (`'In Review'`, `'Offered'`, `'Selected'`); replace full-table client/Node loops with SQL aggregations |
| `src/components/leaderboard/LeaderboardView.tsx` | `src/modules/analytics/components/LeaderboardView.tsx` | Move out of global `src/components/` |
| `src/app/admin/reports/*` (9 files), `src/app/admin/dashboard/page.tsx`, `src/app/(student)/dashboard/page.tsx`, `leaderboard/page.tsx` | Thin route pages; move report tabs/primitives → `src/modules/analytics/components/*` | Move `getClientCrossAnalytics` computation to server `analytics` service |

#### F. Entrypoints, RPC Registry & Tests (`Phases 1–6`)
| Current Path | Target Path | Action / Notes |
| :--- | :--- | :--- |
| `src/server/index.ts` | Replace generic `Record<string, any>` barrel with typed `RPC_HANDLERS` registry importing from `modules/*/server.ts` | Eliminates unsafe dynamic exports |
| `src/app/api/rpc/route.ts` | Keep Next.js route; split action policy table into `src/modules/auth/policies/rpc-policies.ts` | Enforce strict Zod validation & `staff`/`admin` checks |
| `src/app/api/cron/process-jobs/route.ts` | Keep Next.js route; calls `src/infrastructure/queue` | Thin HTTP cron trigger |
| `src/app/api/turnstile/verify/route.ts` | Keep Next.js route; calls `src/infrastructure/integrations/turnstile` | Thin verification handler |
| `src/services/*` (12 files) | **Delete** legacy duplicates once all callers use `modules/*` and typed `shared/api-client`; keep temporary re-export shims during Phases 2–5 | Eliminates ~3,450 LOC of duplicate code |
| `tests/*.test.ts` (6 files) | Keep integration tests in `tests/` + add module boundary/unit tests per phase | Update imports incrementally as modules migrate |
| `workers/placely-worker/*` | **Keep in place** | Independent Cloudflare Worker package |

---

## 8. Risks & Mitigation Checklist During Migration

1. **Backward Compatibility for `/api/rpc` Contracts**: UI refactoring must keep identical action names (`transitionApplication`, `getStudents`, `applyToDrive`, etc.) until all callers are migrated, or maintain aliases.
2. **`localStorage` Fallbacks & Dev Personas**: `active_admin_email` (`admin@placement.edu`) and `active_student_id` local dev headers must stay isolated to `modules/auth` and non-production guards.
3. **Zero Silent Behavioral Changes**: Incomplete features (`problemNumbers.ts` localStorage store, static `(student)/settings`, `atRisk: 0`) must remain intact and documented until explicitly scheduled for implementation.
4. **Prisma vs Supabase PostgREST**: When migrating a repository from `serverDb` to Prisma, preserve identical snake_case/camelCase response DTO shapes expected by existing React components to avoid silent `undefined` field regressions.

---

## 9. Next Step (Awaiting Review & Approval)

Per the execution instruction, **no application code has been modified in Phase 0**.  
Upon review and approval of this audit and migration plan, execution will begin with **Phase 1 — Foundation** (`infrastructure/`, `shared/`, and ESLint boundary rules), followed by verification (`tsc`, `lint`, `test`, `build`) before proceeding to Phase 2.
