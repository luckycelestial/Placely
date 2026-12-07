# Placely — Modular Monolith Architecture

Placely is a single-application **Next.js 16 (App Router + Turbopack)** modular monolith backed by **PostgreSQL** (accessed via **Prisma 6** for transactional operations and **Supabase service-role / anon SDK**), **Cloudflare R2** object storage, **Cloudflare Turnstile** bot verification, and an optional background worker (`workers/placely-worker`).

## High-Level Directory Structure

```text
src/
├── config/                 # Typed environment variable validation & flags (env.ts)
├── infrastructure/         # External adapters & cross-cutting technical plumbing
│   ├── database/           # Prisma client, Supabase service-role client, Supabase browser client
│   ├── storage/            # StorageProvider abstraction + Cloudflare R2 S3 adapter
│   ├── queue/              # Postgres-backed async job queue with pluggable registerJobHandler()
│   └── integrations/       # Cloudflare Turnstile verification + Google Drive link validation
├── shared/                 # Domain-independent UI primitives, utilities, and typed RPC bridge
│   ├── api-client/         # Authenticated fetch, R2 upload/signed URL helpers, RPC Proxy (db/apiCall)
│   ├── components/         # Layout shells, navigation bars, Skeleton/CompanyLogo/Export/Select primitives
│   ├── types/              # Common shared interfaces
│   └── utils/              # cn(), batch-utils, date-utils, export-utils
├── modules/                # 10 cohesive business domains
│   ├── auth/               # Session resolution, RPC RBAC policies, dev persona helpers, Turnstile widget
│   ├── administration/     # System settings, custom cohorts/groups, admin tasks, infra quota metrics
│   ├── students/           # Student directory, profiles, academic records, bulk sheet import, projects
│   ├── documents/          # Student document verification vault & admin broadcast requests
│   ├── eligibility/        # Unified pure eligibility evaluator + shortlist automation
│   ├── placements/         # Companies, job drives, placement templates, dynamic application forms
│   ├── state-engine/       # Canonical application statuses, transition rules, atomic transition engine
│   ├── applications/       # Applications, offers, approvals, ATS board & student progress UI
│   ├── communications/     # Notices, events, RSVPs, audience targeting, deadline reminders
│   └── analytics/          # Placement KPIs, trends, cross-analytics, leaderboard, PDF reports
├── server/                 # Central RPC action registry (index.ts)
└── app/                    # Next.js App Router pages, layouts, and API route handlers
```

## Request & Execution Architecture

1. **Client UI Components (`src/app/**`, `src/modules/*/components/**`)**:
   - Communicate exclusively through Next.js API routes (`/api/rpc`, `/api/auth/session`, `/api/students`, `/api/students/demo`, `/api/sheet-sync`, `/api/upload`, `/api/validate-drive-link`, `/api/turnstile/verify`).
   - Browser-side code never imports `@/modules/*/server`, repositories, `prisma`, or `serverDb`.
2. **Central RPC Security Gate (`src/app/api/rpc/route.ts`)**:
   - Authenticates every request via `@/modules/auth/server` (`resolveApiUser`).
   - Enforces declarative per-action RBAC and ownership checks via `RPC_ACTION_POLICIES` (`@/modules/auth/server`).
   - Dispatches validated calls into `serverServices` (`src/server/index.ts`), which spreads each module's `server.ts` surface.
3. **Domain Modules (`src/modules/<domain>/`)**:
   - Separate client-safe entry points (`index.ts`) from `server-only` entry points (`server.ts`).
   - Structure internal logic cleanly across `types/`, `schemas/`, `policies/`, `repositories/`, `services/`, `utils/`, and `components/`.
4. **Queue Decoupling (`src/infrastructure/queue/`)**:
   - Uses `registerJobHandler(jobType, handler)` in `src/server/index.ts` so `infrastructure/queue` dispatches background jobs (e.g., `IMPORT_STUDENT_BATCH`) without statically importing `modules/students`.

## Preserved Partial / Static Features

During the modular monolith refactoring, incomplete, static, or local-only features were preserved without silent replacement:
- Coding tracker problem completion stores user progress in `localStorage` via `@/modules/students` (`coding-problems-mock.ts`).
- `src/app/(student)/settings/page.tsx` remains static UI; `src/app/applications/page.tsx`, `src/app/offers/page.tsx`, and `src/app/notifications/page.tsx` remain redirect routes.
- `getReportStats().atRisk` remains `0` pending a dedicated risk-scoring feature.
- Legacy batch display rules (`getBatchDetails`) continue computing `2023 - 2027 • IV Year` dynamically from graduation year.
