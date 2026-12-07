# Placely Modular Monolith — Refactoring Progress Log

## Overview
Incremental refactoring of Placely from a flat service/page structure into a domain-driven Modular Monolith (`src/modules/`, `src/infrastructure/`, `src/shared/`, `src/config/`, thin `src/app/`).

---

## Phase 0 — Baseline & Planning (`Completed`)
- Audited all 156 files in `src/`, 6 test suites, Prisma schema/migrations, CI workflow, and Cloudflare Worker.
- Recorded baseline verification: `tsc --noEmit` (0 errors), `eslint` (0 errors, 246 warnings), `npm test` (24/24 passing), `next build` (34 routes passing).
- Documented findings, boundary rules, and full file migration matrix in [`docs/architecture-audit.md`](./architecture-audit.md).

---

## Phase 1 — Foundation (`Completed`)
### Created
- `src/config/env.ts`
- `src/infrastructure/database/{index,prisma,server-db,supabase-browser}.ts`
- `src/infrastructure/storage/{index,types,r2}.ts`
- `src/infrastructure/integrations/{index,turnstile,drive-link}.ts`
- `src/infrastructure/queue/{index,queue-service}.ts` (decoupled `IMPORT_STUDENT_BATCH` via `registerJobHandler`)
- `src/shared/api-client/index.ts`
- `src/shared/types/common.ts`
- `src/shared/utils/{index,cn,batch-utils,export-utils}.ts` (decoupled `export-utils` from `@/services/database`)
- `src/shared/components/theme-sync.tsx`
- `src/shared/components/ui/{CompanyLogo,ExportDropdown,SearchableSelect,skeleton,stat-card}.tsx`
- `src/shared/components/navigation/{nav-config,design-toggle,typography-toggle,bottom-nav,admin-bottom-nav,admin-header,sidebar}.tsx`

### Verification
- `npx tsc --noEmit`: 0 errors
- `npm run lint`: 0 errors (246 warnings)
- `npm test`: 24/24 passing
- `npm run build`: 34/34 routes compiled

---

## Phase 2 — Auth & Administration (`Completed`)
### Created
- `src/modules/auth/{index,server}.ts`, `types/index.ts`, `utils/{dev-session,client-auth}.ts`, `repositories/user-repo.ts`, `services/session-server.ts`, `policies/rpc-policies.ts`, `components/{TurnstileWidget,DevDock}.tsx`
- `src/app/api/auth/session/route.ts` (replaces direct browser `supabase.from('users')` checks in `admin/layout.tsx` & `auth/callback/page.tsx`)
- `src/modules/administration/{index,server,client}.ts`, `types/index.ts`, `repositories/settings-repo.ts`, `services/{settings-service,audit-tasks-service,infrastructure-service}.ts`, `components/{CohortSelector,groups/*}.tsx`

### Verification
- `npx tsc --noEmit`: 0 errors
- `npm run lint`: 0 errors (245 warnings)
- `npm test`: 24/24 passing
- `npm run build`: 35 routes compiled cleanly

---

## Phase 3 — Core Placement Domains: Students, Documents, Placements, Eligibility (`Completed`)
### Created
- `src/modules/students/{index,server,client}.ts`, `types/index.ts`, `repositories/student-repo.ts`, `services/{fetch-service,mutations-service,bulk-service,projects-service,coding-problems-mock}.ts`, `components/{admin/*,profile/*,CompletedProblemsView}.tsx`
- `src/modules/documents/{index,server}.ts`, `types/index.ts`, `repositories/document-repo.ts`, `services/document-service.ts`, `components/admin/*`
- `src/modules/eligibility/{index,server}.ts`, `types/index.ts`, `services/{evaluator,shortlist-service}.ts`
- `src/modules/placements/{index,server}.ts`, `types/index.ts`, `schemas/form-validator.ts`, `repositories/placement-repo.ts`, `services/drive-service.ts`, `components/{admin/*,student/*}.tsx`

### Key Architectural Improvements
- Eliminated all 18 direct browser `supabase` PostgREST queries from `(student)/documents/page.tsx` and `admin/documents/page.tsx` (now enforced server-side via `/api/rpc`).
- Fixed broken avatar upload (`profile/page.tsx` -> `uploadAvatarClient` instead of calling RPC with a browser `File`).
- Converted `createStudent`, `deleteDrive`, `deleteCompany`, and `updateAllDriveStages` to atomic Prisma `$transaction` operations.
- Consolidated 3 drifted eligibility evaluators into a single pure evaluator supporting camelCase & snake_case rules.
- Removed cross-page import (`admin/dashboard/page.tsx` -> `@/modules/placements`).

### Verification
- `npx tsc --noEmit`: 0 errors
- `npm run lint`: 0 errors
- `npm test`: 24/24 passing
- `npm run build`: 35 routes compiled cleanly

---

## Phase 4 — Placement State Engine & Applications (`Completed`)
### Created
- `src/modules/state-engine/{index,server}.ts`, `types/index.ts`, `domain/{stage-resolver,transition-rules}.ts`, `services/transition-engine.ts`
- `src/modules/applications/{index,server}.ts`, `types/index.ts`, `repositories/application-repo.ts`, `services/{application-service,offer-service}.ts`, `components/{ats/*,progress/*}.tsx`
- Added `src/shared/utils/date-utils.ts` (`formatRelativeTime`)

### Key Architectural Improvements
- Eliminated TOCTOU race condition in `transitionApplication` by reading application state inside `prisma.$transaction`, enforcing `expectedCurrentStage` conflict detection, skipping duplicate timeline/notification inserts on idempotent same-stage transitions, and enforcing `PlacementPolicy` offer limits on `Accepted`.
- Eliminated state-engine bypasses in `applyToDrive`, `applyToDriveWithForm`, `acceptOffer`, `bulkCreateOffers`, `reviewOfferApproval`, and `autoShortlistDriveApplicants`.
- Added `driveId` to ATS `Application` type, deduplicated `admin/ats/page.tsx` fetch effects, and deleted dead `src/app/admin/ats/use-ats-tracker.ts`.
- Expanded `tests/placement-state-engine.test.ts` with idempotent transition, concurrent/stale stage guard, and `PlacementPolicy` limit tests.

### Verification
- `npx tsc --noEmit`: 0 errors
- `npm run lint`: 0 errors
- `npm test`: 27/27 passing
- `npm run build`: 35 routes compiled cleanly

---

## Phase 5 — Supporting Domains: Communications & Analytics (`Completed`)
### Created
- `src/modules/communications/{index,server}.ts`, `types/index.ts`, `utils/audience.ts`, `repositories/comm-repo.ts`, `services/comm-service.ts`, `components/{admin/*,student/notification-inbox}.tsx`
- `src/modules/analytics/{index,server}.ts`, `types/index.ts`, `utils/cross-analytics.ts`, `repositories/analytics-repo.ts`, `services/analytics-service.ts`, `components/{LeaderboardView,reports/*}.tsx`

### Key Architectural Improvements
- Normalized application status comparisons in `getStudentDashboardStats`, `getApplicationStats`, and `getReportStats` across canonical (`Shortlisted`, `In Review`, `Offered`, `Accepted`, `Joined`) and legacy lowercase statuses.
- Consolidated audience targeting utilities (`isStudentInAudience`, `formatAudienceDisplay`) and deadline reminder scanner (`scanAndQueueDeadlineReminders`) into `communications`.
- Moved report aggregation and leaderboard data/UI into `analytics`.

### Verification
- `npx tsc --noEmit`: 0 errors
- `npm run lint`: 0 errors
- `npm test`: 27/27 passing
- `npm run build`: 35 routes compiled cleanly

---

## Phase 6 — Cleanup, Strict Boundaries & Documentation (`Completed`)
### Removed
- Eliminated legacy compatibility shims and obsolete folders: `src/services/`, `src/server/services/`, `src/lib/`, `src/components/`, and unused `src/app/admin/ats/use-ats-tracker.ts`.
- Removed `core` and `workflows` barrel spreads in `src/server/index.ts`; all RPC endpoints resolve directly from `@/modules/*/server` and `@/infrastructure/queue`.

### Consolidated
- Moved client RPC proxy (`db` and named RPC wrappers) into `src/shared/api-client/rpc-client.ts`.
- Moved layout shells (`AdminShell`, `StudentShell`) and navigation chrome (`AdminSidebar`, `Header`) cleanly into `src/shared/components/` with callback/prop injection so `src/shared/` holds zero domain imports.
- Updated `tests/*.test.ts` imports to point directly to `@/modules/*` and `@/infrastructure/*`.
- Enforced global ESLint `no-restricted-imports` error blocking `@/services/*`, `@/server/services/*`, `@/lib/*`, and `@/components/*` across `src/`.

### Documentation Deliverables
- [architecture.md](file:///home/luckycelestial/Pavithran/Placely/docs/architecture.md)
- [module-boundaries.md](file:///home/luckycelestial/Pavithran/Placely/docs/module-boundaries.md)
- [dependency-graph.md](file:///home/luckycelestial/Pavithran/Placely/docs/dependency-graph.md)
- [state-engine.md](file:///home/luckycelestial/Pavithran/Placely/docs/state-engine.md)
