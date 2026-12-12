# Placely — Supabase PostgreSQL Extension Audit

**Audit Type:** Read-Only Architectural & Database Assessment  
**Target Database:** Supabase PostgreSQL (Production) + Prisma ORM (`6.19.3`)  
**Authoritative Scheduler:** Cloudflare Worker (`workers/placely-worker`) -> `POST /api/cron/process-jobs`  
**Status:** No extensions enabled, no migrations executed, no application code modified.

---

## 1. Executive Summary & Prioritized Recommendations

| Priority | Extension | Recommendation | Solves Existing Problem? | Primary Rationale |
| :--- | :--- | :--- | :--- | :--- |
| **1** | `pg_trgm` | **ENABLE** | **Yes** | Eliminates sequential scans on leading-wildcard `ILIKE '%...%'` searches across `students`, `companies`, and `job_drives`. |
| **2** | `index_advisor` | **DEFER** *(Dev/Staging only)* | **Diagnostic** | Useful for validating missing indexes (e.g. `student_profiles.specializations` GIN, partial queue index), but should not be installed in production for ad-hoc experimentation. |
| **3** | `hypopg` | **DEFER** *(Dev/Staging only)* | **Diagnostic** | Required dependency for `index_advisor` hypothetical index testing; keep to local/staging tuning passes. |
| **4** | `pg_jsonschema` | **DEFER** | **Partial** | JSONB columns lack DB-level schema enforcement, but `job_drives.eligibility_rules` is polymorphic and CI enforces zero `prisma migrate diff` drift. Harden Zod first. |
| **5** | `pgtap` | **DEFER** *(Never in Prod)* | **Partial** | Valuable for pure-SQL RLS/trigger testing in CI (`supabase test db`), but TypeScript `SET LOCAL ROLE` tests already cover key RLS boundaries. |
| **6** | `unaccent` | **DEFER** | **No** *(Hypothetical)* | Current student/company data is ASCII; `unaccent()` is `STABLE` (not `IMMUTABLE`) and incompatible with Prisma `contains` without `$queryRaw`. |
| **7** | `vector` | **DEFER** | **No** *(Hypothetical)* | Zero AI/LLM/embedding dependencies or features exist in `package.json` or `src/`. |
| **8** | `citext` | **DO NOT USE** | **No** | `users.email` is already `.toLowerCase()`-normalized in code; PostgreSQL recommends `LOWER()` expression indexes over `citext`. |
| **9** | `pgaudit` | **DO NOT USE** | **No** | Placely already has structured `public.audit_logs`; `pgaudit` floods raw Postgres logs with every Prisma query and cannot power the admin UI. |
| **10** | `pgmq` | **DO NOT USE** | **No** | Redundant with Placely's tested `public.background_jobs` (`FOR UPDATE SKIP LOCKED`) queue and `erasure_external_operations` outbox. |
| **11** | `pg_cron` | **DO NOT USE** | **No** | Would introduce a competing scheduler against the authoritative Cloudflare Worker (`*/15 * * * *`). |
| **12** | `pg_net` | **DO NOT USE** | **No** | Outbound HTTP from PostgreSQL increases SSRF surface and bypasses Next.js/Worker rate limiting, auth, and `logStructured` observability. |

---

## 2. Architectural & CI Constraints Observed

1. **Zero-Drift Prisma CI Gate (`.github/workflows/ci.yml:49-74`):**
   - CI boots the Supabase local stack (`supabase start`, `supabase/setup-cli@v1` `3.5.0`), runs `npx prisma migrate deploy`, `npx prisma migrate status`, and **fails on any schema drift**:
     `npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`.
   - **Implication:** Any extension, custom `CHECK` constraint, `citext` column type, or non-standard index added in SQL migrations **must** be represented in `prisma/schema.prisma` (via `previewFeatures = ["postgresqlExtensions"]` and Prisma 6 index/type syntax) or CI will fail.
2. **Existing Custom Queue & Authoritative Scheduler:**
   - `public.background_jobs` (`prisma/schema.prisma:485-502`) uses `FOR UPDATE SKIP LOCKED`, 10-minute stale lease recovery, and exponential backoff (`src/infrastructure/queue/queue-service.ts:156-223`).
   - `workers/placely-worker/wrangler.jsonc:8-12` triggers `POST /api/cron/process-jobs` every 15 minutes (`*/15 * * * *`) plus instant webhook wakeups (`POST /wake`), coordinated by a 120s `cron_maintenance_lease` in `public.settings` (`src/app/api/cron/process-jobs/route.ts:15-51`).
3. **Hardened RLS & Least-Privilege Roles:**
   - `20261209140000_p2c_revoke_anon_rls_policies` and `20261209160000_p3_drop_public_policies_and_harden_rls` revoke `anon` privileges and restrict policies to `authenticated`, `service_role`, and `public.is_admin()`.

---

## 3. Detailed Extension Evaluations

### 3.1 `pg_trgm` — **ENABLE (Priority 1)**
- **Actual Placely Use Case:** Accelerating substring (`ILIKE '%...%'`) searches for students, companies, drives, and applications.
- **Repository Evidence:**
  - `src/modules/students/services/fetch-service.ts:244-251` (`getAllStudents`): searches `students.name`, `students.register_number`, and `students.roll_number` using Prisma `{ contains: q, mode: 'insensitive' }` (SQL `ILIKE '%...%'`).
  - `src/modules/students/services/fetch-service.ts:87-99` (`getStudents`): filters `companies.name` with `{ contains: company, mode: 'insensitive' }`.
  - `src/modules/placements/services/drive-service.ts:102-114` (`getDrives`) & `162-166` (`getCompanies`): searches `job_drives.title`, `job_drives.role_title`, and `companies.name` with `{ contains: q, mode: 'insensitive' }`.
  - `src/modules/applications/repositories/application-repo.ts:70-80` (`findApplicationsFiltered`): searches linked `students.name`, `register_number`, `roll_number` with `mode: 'insensitive'`.
  - *Note on Skill Search:* `student_profiles.specializations` and `student_projects.skills` are `JSONB` arrays queried via `array_contains` (`fetch-service.ts:115-123, 489-492`). `pg_trgm` indexes `TEXT`, not `JSONB`; skill array filtering should instead use a native PostgreSQL `GIN` index (`jsonb_path_ops`), which requires **no extension**.
- **Existing Problem vs. Hypothetical:** **Existing problem.** Leading-wildcard `ILIKE '%q%'` cannot use existing B-tree indexes (such as `students_register_number_key`), forcing sequential scans as student, company, and drive counts grow.
- **Performance & Operational Costs:** `GIN (col gin_trgm_ops)` indexes dramatically speed up `ILIKE '%...%'` queries with low storage/write overhead at campus scale (thousands of rows). Avoid `GiST` unless nearest-neighbor `<->` sorting is needed.
- **Prisma & Migration Implications:** Enable `previewFeatures = ["postgresqlExtensions"]` in `prisma/schema.prisma`, declare `pg_trgm` in `datasource.extensions`, and add `@@index([name(ops: raw("gin_trgm_ops"))], type: Gin)` on indexed text columns so `prisma migrate diff --exit-code` stays green.
- **Security, Permissions & RLS:** Install in the `extensions` schema (`CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;`) and ensure `authenticated` and `service_role` have `USAGE ON SCHEMA extensions`. Trigram operators respect all existing RLS policies.

---

### 3.2 `unaccent` — **DEFER**
- **Actual Placely Use Case:** Accent/diacritic-insensitive matching on `students.name`, `companies.name`, or `job_drives.title`.
- **Repository Evidence:** Same search paths as `pg_trgm` (`fetch-service.ts:244-251`, `drive-service.ts:102-114`, `application-repo.ts:70-80`).
- **Existing Problem vs. Hypothetical:** **Hypothetical.** Placely serves an Indian engineering institution (SECE) where student names, register numbers, and recruiter names are overwhelmingly ASCII.
- **Performance & Operational Costs:** `unaccent(text)` is marked `STABLE` (not `IMMUTABLE`) because it depends on an external dictionary file. It **cannot** be used directly in functional `GIN` or `B-tree` indexes without wrapping it in a custom `IMMUTABLE` SQL function.
- **Prisma & Migration Implications:** Prisma's `contains` + `mode: 'insensitive'` cannot emit `unaccent(...)`; using it would require rewriting Prisma queries into `prisma.$queryRaw`.
- **Security, Permissions & RLS:** Low risk if installed in `extensions`, but unnecessary complexity today.

---

### 3.3 `pg_jsonschema` — **DEFER**
- **Actual Placely Use Case:** Database-level JSON Schema validation on `JSONB` columns, particularly `job_drives.eligibility_rules`, `drive_templates.eligibility_rules`, `student_profiles.specializations`, `students.semester_cgpa`, and `background_jobs.payload`.
- **Repository Evidence:**
  - `prisma/schema.prisma` defines 12 `Json`/`Json?` (`JSONB`) columns: `students.semester_cgpa` (L58), `student_profiles.specializations/preferred_roles/preferred_locations` (L106-108), `student_projects.skills` (L439), `job_drives.eligibility_rules` (L197), `drive_templates.eligibility_rules` (L423), `analytics_snapshots.metric_value_json` (L383), `audit_logs.old_data_json/new_data_json` (L396-397), `settings.setting_value_json` (L409), `background_jobs.payload` (L488), `erasure_requests.retention_summary` (L537).
  - **Dynamic Placement Forms:** Form definitions (`custom_questions`/`formQuestions`) are stored inside `job_drives.eligibility_rules` (`JSONB`), while student **responses** are currently serialized as a JSON string inside `application_timeline.notes` (`src/modules/applications/services/application-service.ts:197-200`), not a `JSONB` column. Responses are validated imperatively in `src/modules/placements/schemas/form-validator.ts:6-41`.
  - **Validation Gaps:** `src/modules/auth/policies/rpc-schemas.ts` uses `.passthrough()` or `z.record(z.string(), z.unknown())` for `driveInputSchema` (L86-104), `updateStudentProfile` (L247), and `enqueueJob` (L319). `src/modules/students/services/mutations-service.ts:52-64, 182-185` writes `specializations` and `semesterCgpa` without Zod validation.
- **Existing Problem vs. Hypothetical:** **Partial.** Tighter validation is warranted, but `pg_jsonschema` is the wrong first layer here: `job_drives.eligibility_rules` intentionally mixes camelCase and legacy snake_case keys (`src/modules/eligibility/services/evaluator.ts:13-70`), so a rigid DB `CHECK` constraint risks rejecting valid legacy/admin payloads.
- **Performance & Operational Costs:** Evaluates JSON Schema on every `INSERT`/`UPDATE` of the constrained column.
- **Prisma & Migration Implications:** High friction. `prisma migrate diff --exit-code` in `.github/workflows/ci.yml:74` does not natively model `CHECK (jsonb_matches_schema(...))` constraints, causing CI drift failures unless bypassed.
- **Security, Permissions & RLS:** No RLS bypass, but tighten Zod schemas in `rpc-schemas.ts` and `mutations-service.ts` first; revisit `pg_jsonschema` only if a dedicated `application_form_responses` `JSONB` column is introduced.

---

### 3.4 `pgaudit` — **DO NOT USE**
- **Actual Placely Use Case:** Statement-level audit logging of DDL/DML operations.
- **Repository Evidence:** Placely already implements structured, domain-aware auditing in `public.audit_logs` (`prisma/schema.prisma:389-404`) with indexes on `(actor_user_id, created_at)`, `(action, created_at)`, and `(created_at)` (`20261209130000_p1b_performance_indexes/migration.sql:68-75`), written across uploads, settings, documents, drives, applications, and DPDP erasure (`src/modules/compliance/repositories/compliance-repo.ts`).
- **Existing Problem vs. Hypothetical:** **No existing problem.**
- **Performance & Operational Costs:** Generates heavy log volume in PostgreSQL server logs (every Prisma query, cron poll, and health check) and cannot be queried by Placely's admin dashboard or retention jobs.
- **Prisma & Migration Implications:** None, beyond unnecessary log configuration.
- **Security, Permissions & RLS:** Server-log-only; does not improve RLS or `public.audit_logs` tamper resistance.

---

### 3.5 `pgtap` — **DEFER (Never enable in Production; optional in Dev/CI only)**
- **Actual Placely Use Case:** Automated SQL unit tests for RLS policies, `SECURITY DEFINER` helpers, `BEFORE UPDATE` triggers, and constraints.
- **Repository Evidence:**
  - Helpers & Triggers (`20261123144500_enable_row_level_security/migration.sql`, `20261123174500_harden_admin_trigger_roles/migration.sql`, `20261209160000_p3_drop_public_policies_and_harden_rls/migration.sql`): `public.is_admin()`, `public.get_current_student_id()`, `trg_prevent_user_role_escalation` on `public.users`, `trg_prevent_student_academic_mod` on `public.students`.
  - RLS across 27+ tables, including `user_consents`, `erasure_requests`, `erasure_external_operations` (`20261209150000_p0e_erasure_rls_and_outbox/migration.sql`), and `anon` revocation (`20261209140000_p2c_revoke_anon_rls_policies/migration.sql`).
  - Partial unique index `erasure_requests_one_active_per_user_idx`.
  - Existing TypeScript tests (`tests/compliance-hardening.test.ts`, `tests/security-adversarial.test.ts`, `tests/db-performance-integrity.test.ts`) already verify RLS via `SET LOCAL ROLE anon/authenticated/service_role` in `prisma.$transaction`.
- **Existing Problem vs. Hypothetical:** **Partial.** `pgtap` + `supabase test db` would formalize full-matrix SQL RLS tests, but TS tests already cover critical boundaries.
- **Performance & Operational Costs:** Zero if kept strictly out of production; **never** install test frameworks on the production database.
- **Prisma & Migration Implications:** If enabled only via `supabase/tests/` (outside `prisma/migrations/`), it does not trigger `prisma migrate diff` drift.
- **Security, Permissions & RLS:** Must not be installed in production.

---

### 3.6 `vector` (`pgvector`) — **DEFER**
- **Actual Placely Use Case:** Semantic matching between student resumes/projects and job descriptions.
- **Repository Evidence:** None. `package.json` has zero AI/LLM/embedding packages, and `src/` has no vector/embedding code (only commented-out template config in `supabase/config.toml:146-153`).
- **Existing Problem vs. Hypothetical:** **Hypothetical future feature.**
- **Performance & Operational Costs:** High memory/disk footprint for `vector(1536)` columns and `HNSW` indexes, plus external embedding API cost/latency.
- **Prisma & Migration Implications:** Requires `Unsupported("vector(1536)")` in `prisma/schema.prisma` and `$queryRaw` for similarity queries.
- **Security, Permissions & RLS:** Standard RLS applies, but no current need exists.

---

### 3.7 `pgmq` — **DO NOT USE**
- **Actual Placely Use Case:** PostgreSQL-native message queue.
- **Repository Evidence:** Placely already runs `public.background_jobs` (`prisma/schema.prisma:485-502`, `src/infrastructure/queue/queue-service.ts`) with `FOR UPDATE SKIP LOCKED`, 10-minute lease recovery, exponential backoff (`30 * 2^(attempts-1)`), and 7 job types, plus `erasure_external_operations` (`compliance-repo.ts:670-711`).
- **Existing Problem vs. Hypothetical:** **No existing problem.**
- **Performance & Operational Costs:** Migrating a working, tested (`tests/queue.test.ts`) queue introduces operational risk without throughput benefits.
- **Prisma & Migration Implications:** `pgmq` manages its own `pgmq` schema tables outside Prisma models; violates the constraint against migrating the existing queue without separate justification.
- **Security, Permissions & RLS:** Would require new RPC/permission wrappers to match existing `rpc-security.test.ts` protections.

---

### 3.8 `pg_cron` — **DO NOT USE**
- **Actual Placely Use Case:** In-database cron scheduling for job processing or retention cleanup.
- **Repository Evidence:** Cloudflare Worker (`workers/placely-worker/wrangler.jsonc:8-12`, `src/index.ts:72-75`) runs on `*/15 * * * *` and calls `POST /api/cron/process-jobs` (`src/app/api/cron/process-jobs/route.ts`), which already handles job execution, `runTransientRetentionCleanup(500)`, and `processDueErasureOperations()` under `cron_maintenance_lease`.
- **Existing Problem vs. Hypothetical:** **No existing problem.**
- **Architectural Constraint:** Explicitly prohibited (*"Cloudflare Worker remains the authoritative scheduler... Do not introduce competing schedulers"*).
- **Security, Permissions & RLS:** `pg_cron` runs as `postgres` inside the DB, bypassing Next.js rate limiting, `QUEUE_SECRET_KEY` auth, and application-level observability.

---

### 3.9 `pg_net` — **DO NOT USE**
- **Actual Placely Use Case:** Async HTTP requests from SQL triggers/functions.
- **Repository Evidence:** Outbound HTTP (worker wakeups in `queue-service.ts:130-151`, `DISPATCH_WEBHOOK`, Google Drive/Auth erasure in `compliance-repo.ts`) is already executed safely in Next.js/Cloudflare Worker.
- **Existing Problem vs. Hypothetical:** **No existing problem.**
- **Performance & Operational Costs:** Ties up DB background worker slots on external network latency/retries.
- **Security, Permissions & RLS:** Increases SSRF risk from the database tier and bypasses app-layer secret/egress controls.

---

### 3.10 `citext` — **DO NOT USE**
- **Actual Placely Use Case:** Case-insensitive email/identifier columns (`users.email`, `students.register_number`, `students.roll_number`, `students.college_email`, `students.personal_email`).
- **Repository Evidence:**
  - `src/modules/auth/repositories/user-repo.ts:59, 95` and `src/modules/students/services/bulk-service.ts:22-24` already normalize `email` with `.trim().toLowerCase()`.
  - Exact lookups on `students.register_number` (`student-repo.ts:109`, `bulk-service.ts:196`) should normalize case in TS or use a `LOWER(register_number)` expression index.
- **Existing Problem vs. Hypothetical:** **No existing problem** requiring `citext`.
- **Performance & Operational Costs:** `ALTER COLUMN ... TYPE citext` rewrites/locks tables and introduces locale/collation quirks (PostgreSQL docs recommend `LOWER()` indexes or ICU collations instead).
- **Prisma & Migration Implications:** Requires `@db.Citext` + `postgresqlExtensions` in `schema.prisma` to avoid `prisma migrate diff` drift.

---

### 3.11 `index_advisor` & 3.12 `hypopg` — **DEFER (Dev/Staging only)**
- **Actual Placely Use Case:** Evaluating missing-index opportunities against real Placely query patterns without creating physical indexes on production.
- **Actual Missing-Index / Slow-Query Opportunities Found in Placely:**
  1. **Substring search (`ILIKE '%...%'`):** `students(name, register_number, roll_number)`, `companies(name)`, `job_drives(title, role_title)` -> solved by `pg_trgm` `GIN` indexes.
  2. **Skill array containment (`array_contains`):** `student_profiles.specializations` (`fetch-service.ts:115-123, 489-492`) -> unindexed `JSONB`; candidate for native `CREATE INDEX ... ON public.student_profiles USING gin (specializations jsonb_path_ops)`.
  3. **Upload ticket audit lookup:** `audit_logs.new_data_json` (`src/app/api/upload/complete/route.ts:78`: `path: ["ticketJti"]`) -> currently scans recent `audit_logs` without a JSONB GIN index.
  4. **Active queue partial index:** `background_jobs(status, scheduled_for)` (`0_init/migration.sql:448`) indexes all historical `completed`/`failed` rows; a partial index `WHERE status IN ('pending', 'running')` keeps the claim index minimal.
  5. **Round results by round:** `drive_round_results` has `@@unique([application_id, round_id])` (`schema.prisma:245`) but no standalone index on `(round_id)` for round-level aggregations.
- **Existing Problem vs. Hypothetical:** **Diagnostic.** `hypopg` creates in-memory hypothetical indexes (zero disk/write overhead), and `index_advisor` tests queries against them.
- **Operational & Production Rule:** Do **not** install in production merely for experimentation; run `hypopg` + `index_advisor` in local (`supabase start`) or staging branches during targeted query-tuning passes.

---

## 4. Proposed SQL Migration Example (Only Recommended `ENABLE`: `pg_trgm`)

> **Note:** Provided for review only. **Not executed.** Must be paired with `prisma/schema.prisma` updates (`postgresqlExtensions` + `@index(..., type: Gin)`) so `.github/workflows/ci.yml` (`prisma migrate diff --exit-code`) passes.

### Forward Migration (`prisma/migrations/<timestamp>_enable_pg_trgm_search/migration.sql`)
```sql
-- 1. Enable pg_trgm in the Supabase-standard extensions schema
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

GRANT USAGE ON SCHEMA extensions TO postgres, anon, authenticated, service_role;

-- 2. Trigram GIN indexes for existing ILIKE '%...%' hot-path searches
-- Note: Use CONCURRENTLY only outside transactional migrations if table size warrants it.
CREATE INDEX IF NOT EXISTS "students_name_trgm_idx"
  ON "public"."students" USING gin ("name" extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "students_register_number_trgm_idx"
  ON "public"."students" USING gin ("register_number" extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "students_roll_number_trgm_idx"
  ON "public"."students" USING gin ("roll_number" extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "companies_name_trgm_idx"
  ON "public"."companies" USING gin ("name" extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "job_drives_title_trgm_idx"
  ON "public"."job_drives" USING gin ("title" extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "job_drives_role_title_trgm_idx"
  ON "public"."job_drives" USING gin ("role_title" extensions.gin_trgm_ops);
```

### Rollback Considerations
```sql
DROP INDEX IF EXISTS "public"."job_drives_role_title_trgm_idx";
DROP INDEX IF EXISTS "public"."job_drives_title_trgm_idx";
DROP INDEX IF EXISTS "public"."companies_name_trgm_idx";
DROP INDEX IF EXISTS "public"."students_roll_number_trgm_idx";
DROP INDEX IF EXISTS "public"."students_register_number_trgm_idx";
DROP INDEX IF EXISTS "public"."students_name_trgm_idx";
-- Only drop extension if no other objects depend on it:
-- DROP EXTENSION IF EXISTS pg_trgm;
```
- Dropping the indexes is non-destructive and preserves all production data.
- If `pg_trgm` is enabled, **expected benefits** include eliminating full-table sequential scans on `students`, `companies`, and `job_drives` during admin/student `ILIKE '%...%'` search and application filtering, keeping search latency sub-10ms as multi-batch alumni records accumulate.
