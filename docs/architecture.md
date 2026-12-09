# Placely — Modular Monolith Architecture

Placely is a **Next.js 16 (App Router + Turbopack)** modular monolith backed by **PostgreSQL** (**Prisma 6** + **Supabase Auth**), **Google Drive** document storage, **Cloudflare Turnstile** bot verification, and a PostgreSQL-backed job queue triggered by **Cloudflare Workers** (`workers/placely-worker`).

## System Topology

```mermaid
flowchart LR
  Browser["Browser (Student / Staff / Admin)"] --> Caddy["Caddy Reverse Proxy (TLS)"]
  Caddy --> Proxy["Next.js 16 src/proxy.ts (Headers + Session Refresh)"]
  Proxy --> Pages["App Router Pages & Layouts"]
  Proxy --> API["API Routes (/api/rpc, /api/auth/session, /api/upload, /api/health/*)"]
  API --> Policies["RPC Policies & Zod Schemas"]
  Policies --> Services["Domain Modules (src/modules/*)"]
  Services --> Prisma["Prisma 6 (Pooled DATABASE_URL)"]
  Prisma --> Postgres["Supabase PostgreSQL"]
  Services --> Drive["Google Drive API"]
  Worker["Cloudflare Worker Cron (*/15 * * * *)"] --> CronAPI["POST /api/cron/process-jobs"]
  CronAPI --> Queue["Queue Runner (FOR UPDATE SKIP LOCKED)"]
  Queue --> Postgres
```

## Directory Structure

```text
src/
├── config/                 # Runtime environment validation (env.ts)
├── infrastructure/         # External adapters & cross-cutting plumbing
│   ├── database/           # Prisma singleton (prisma.ts), Supabase service-role & browser clients
│   ├── storage/            # Google Drive folder & file storage provider
│   ├── queue/              # Postgres-backed async job queue (SKIP LOCKED + SSRF-safe webhooks)
│   └── integrations/       # Cloudflare Turnstile verification
├── shared/                 # Domain-independent UI, API client, errors, rate-limit, logger, metrics
├── modules/                # Cohesive business domains
│   ├── auth/               # Session refresh, RPC RBAC policies (rpc-policies.ts), Zod schemas (rpc-schemas.ts)
│   ├── administration/     # System settings, cohorts/groups, audit logs, infrastructure metrics
│   ├── students/           # Student directory, profiles, academic records, bulk sheet import, projects
│   ├── documents/          # Student document verification vault & broadcast requests
│   ├── eligibility/        # Pure eligibility evaluator & shortlist automation
│   ├── placements/         # Companies, job drives, drive templates, dynamic forms
│   ├── state-engine/       # Canonical application statuses & atomic transition engine
│   ├── applications/       # Applications, offers, offer acceptance, ATS board & student progress
│   ├── communications/     # Notices, events, RSVPs, deadline reminders
│   └── analytics/          # Placement KPIs, trends, cross-analytics, anonymized leaderboard
├── server/                 # Central RPC service registry (src/server/index.ts)
└── app/                    # Next.js App Router pages, layouts, and API route handlers
```

## Key Architectural Flows

1. **Authentication & Session Refresh**:
   - Google OAuth completes at `/auth/callback`, posting `access_token`, `refresh_token`, and `expires_in` to `POST /api/auth/session`, which sets `HttpOnly`, `SameSite=lax` cookies (`placely-access-token` and `placely-refresh-token`).
   - `src/proxy.ts` and `resolveRequestAuth` (`src/modules/auth/services/session-server.ts`) automatically refresh expired access tokens via Supabase `refreshSession` with single-flight in-memory deduplication.
2. **RPC Security Pipeline (`POST /api/rpc`)**:
   - Validates JSON envelope (`rpcRequestEnvelopeSchema`), checks `ACTION_POLICIES`, authenticates via `resolveRequestAuth`, enforces RBAC (`public | authenticated | staff | admin`) and ownership, validates args via `RPC_ARG_SCHEMAS` (failing closed if missing), sanitizes server-derived IDs, checks Turnstile where required, and dispatches to `serverServices`.
3. **State Engine & Concurrency**:
   - Application and offer transitions use PostgreSQL transactions, `FOR UPDATE` row locking on student/offer acceptance, `expectedCurrentStage` optimistic checks, and `PlacementPolicy` (`maxOffersAllowed`, `upgradePolicyCtcMultiplier`) enforcement.
4. **Google Drive Document Storage**:
   - Files uploaded via `/api/upload` are stored in Google Drive folders cached in `drive_folder_cache` (`DriveFolderCache`), with metadata in `student_documents` (`StudentDocument`). Downloads proxy through `GET /api/upload?fileId=...` after ownership/role verification.
