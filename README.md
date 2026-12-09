# Placely

Placely is an institutional Campus Placement & Recruitment Management System built as a Next.js modular monolith. It streamlines company drives, eligibility evaluation, applicant tracking (ATS), offer acceptance workflows, document verification, and placement analytics.

## User Roles & Capabilities

- **Student**: Discover eligible placement drives, apply (including custom drive forms), track ATS round progress, accept offers under active placement policies, upload resumes/documents, and manage career profile details.
- **Staff / Placement Coordinator**: Manage partner companies, create/publish drives, review student documents, advance ATS application stages, broadcast notices/events, and view analytics.
- **Administrator**: Full placement control, system settings, cohort/domain configuration, placement policy rules, user/student lifecycle management, and infrastructure metrics.

## Tech Stack

- **Framework**: Next.js 16 (App Router, Turbopack, `src/proxy.ts`) & React 19
- **Language**: TypeScript 5 (strict mode)
- **Database & ORM**: PostgreSQL (Supabase) + Prisma 6 (`prisma/schema.prisma`)
- **Authentication**: Supabase Auth (Google OAuth + `HttpOnly` access/refresh token rotation)
- **Document Storage**: Google Drive API (`src/infrastructure/storage/`)
- **Bot Protection**: Cloudflare Turnstile (`src/infrastructure/integrations/turnstile.ts`)
- **Background Jobs**: PostgreSQL `background_jobs` queue + Cloudflare Worker cron (`workers/placely-worker/`)
- **Styling & UI**: Tailwind CSS v4, `react-icons/lu`, `sonner`, `recharts`

## High-Level Architecture

Placely follows a domain-driven **modular monolith** under `src/modules/` with strict ESLint module boundaries (`eslint.config.mjs`):
- Client code imports `@/modules/<domain>` and communicates with the backend via `POST /api/rpc` or dedicated `/api/*` route handlers.
- `POST /api/rpc` enforces allowlist policies (`rpc-policies.ts`), Zod input validation (`rpc-schemas.ts`), role checks, ownership checks, and Turnstile verification before dispatching to `src/server/index.ts`.
- See [docs/architecture.md](docs/architecture.md) and [docs/api.md](docs/api.md) for detailed diagrams and endpoint contracts.

## Prerequisites

- Node.js 20+
- npm
- Supabase CLI (for local PostgreSQL + Auth stack) or a PostgreSQL 15+ database

## Local Development Setup

1. **Install dependencies**:
   ```bash
   npm ci --legacy-peer-deps
   ```
2. **Configure environment variables**:
   ```bash
   cp .env.example .env.local
   ```
   Fill in your local or Supabase project values in `.env.local` (never commit real secrets).
3. **Start local Supabase stack** (if using local Supabase):
   ```bash
   supabase start
   ```
4. **Generate Prisma client & apply migrations**:
   ```bash
   npx prisma validate
   npx prisma generate
   npx prisma migrate deploy
   ```
5. **Start the development server**:
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.

## Running Tests & Quality Checks

```bash
# Run full automated test suite (Node test runner + tsx)
npm test

# TypeScript check
npx tsc --noEmit

# ESLint check
npm run lint

# Production build (runs prisma generate && next build)
npm run build
```

## Deployment Overview

Placely is designed to run on an Oracle Cloud Infrastructure (OCI) VM using PM2 (`ecosystem.config.cjs`) behind Caddy (`Caddyfile`), backed by Supabase PostgreSQL/Auth and an optional Cloudflare Worker (`workers/placely-worker/`) for 15-minute cron job execution.

- Operational runbook, backup/restore verification, health checks, and rollback procedures: [docs/operations-runbook.md](docs/operations-runbook.md)
- Deployment script: `scripts/deploy-oci.sh`
- Rollback script: `scripts/rollback-oci.sh`

## Project Structure

```text
├── prisma/                  # Prisma schema and forward-only SQL migrations
├── scripts/                 # OCI deployment and rollback shell scripts
├── src/
│   ├── app/                 # Next.js App Router pages, layouts, and API routes
│   ├── config/              # Environment variable schema validation (env.ts)
│   ├── infrastructure/      # Prisma/Supabase clients, Google Drive storage, queue, Turnstile
│   ├── modules/             # Domain modules (auth, students, placements, applications, state-engine, etc.)
│   ├── server/              # Central RPC service registry
│   ├── shared/              # Shared UI primitives, error handling, rate limiting, logger, metrics
│   └── proxy.ts             # Next.js 16 proxy (session refresh + security headers)
├── tests/                   # Unit, integration, security, DB, and frontend a11y tests
├── workers/placely-worker/  # Cloudflare Worker cron trigger for /api/cron/process-jobs
├── Caddyfile                # Caddy reverse proxy & TLS config template
└── ecosystem.config.cjs     # PM2 process configuration
```

## Contribution Workflow

1. Create a feature branch from `all` (or open a Pull Request targeting `all`).
2. Keep server-only imports isolated behind `@/modules/<domain>/server` (enforced by `eslint.config.mjs`).
3. Ensure `npx prisma validate`, `npx tsc --noEmit`, `npm run lint`, `npm test`, and `npm run build` pass before requesting review.
