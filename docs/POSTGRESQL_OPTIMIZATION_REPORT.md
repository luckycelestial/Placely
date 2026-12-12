# Placely — PostgreSQL Search and Index Optimization Report

**Environment Tested:** Local Supabase PostgreSQL `17.12` (`127.0.0.1:54322`) + Prisma `6.19.3`  
**Production Status:** **Not deployed or migrated.** All migrations and benchmarks ran exclusively against the local database.

---

## 1. Summary of Implemented Changes

### 1.1 `prisma/schema.prisma`
- Enabled `previewFeatures = ["postgresqlExtensions"]` in `generator client`.
- Declared `extensions = [pg_trgm(schema: "extensions")]` in `datasource db`.
- Added Prisma-tracked indexes:
  - `Student`: `students_name_trgm_idx`, `students_register_number_trgm_idx`, `students_roll_number_trgm_idx` (`type: Gin`, `ops: raw("gin_trgm_ops")`).
  - `Company`: `companies_name_trgm_idx` (`type: Gin`, `ops: raw("gin_trgm_ops")`).
  - `JobDrive`: `job_drives_title_trgm_idx`, `job_drives_role_title_trgm_idx` (`type: Gin`, `ops: raw("gin_trgm_ops")`).
  - `StudentProfile`: `student_profiles_specializations_gin_idx` (`type: Gin`, `ops: JsonbPathOps`).
  - `AuditLog`: `@@index([entityId, action])` (`audit_logs_entity_id_action_idx`).
- Preserved all existing B-tree, unique, composite, and partial indexes.

### 1.2 Migration (`prisma/migrations/20261211193000_pg_trgm_search_and_index_optimizations/migration.sql`)
```sql
CREATE SCHEMA IF NOT EXISTS "extensions";
CREATE EXTENSION IF NOT EXISTS "pg_trgm" WITH SCHEMA "extensions";
GRANT USAGE ON SCHEMA "extensions" TO postgres, anon, authenticated, service_role;

CREATE INDEX IF NOT EXISTS "students_name_trgm_idx"
  ON "public"."students" USING GIN ("name" extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "students_register_number_trgm_idx"
  ON "public"."students" USING GIN ("register_number" extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "students_roll_number_trgm_idx"
  ON "public"."students" USING GIN ("roll_number" extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "companies_name_trgm_idx"
  ON "public"."companies" USING GIN ("name" extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "job_drives_title_trgm_idx"
  ON "public"."job_drives" USING GIN ("title" extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "job_drives_role_title_trgm_idx"
  ON "public"."job_drives" USING GIN ("role_title" extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "student_profiles_specializations_gin_idx"
  ON "public"."student_profiles" USING GIN ("specializations" jsonb_path_ops);

CREATE INDEX IF NOT EXISTS "audit_logs_entity_id_action_idx"
  ON "public"."audit_logs"("entity_id", "action");

CREATE INDEX IF NOT EXISTS "background_jobs_pending_scheduled_for_partial_idx"
  ON "public"."background_jobs"("scheduled_for" ASC)
  WHERE "status" = 'pending';
```

### 1.3 Disaster-Recovery Restore Compatibility (`scripts/restore-drill.ts`)
- `pg_dump` in `scripts/restore-drill.ts:102` is schema-scoped (`--schema=auth --schema=public`), which omits database-level `CREATE EXTENSION` statements.
- Updated `scripts/restore-drill.ts:125-127` to create `extensions` and `pg_trgm` in the disposable restore database before `pg_restore`, verified by `tests/disaster-recovery-s3.test.ts` passing.

---

## 2. Prisma SQL Inspection & Design Decisions

### 2.1 JSONB Indexes
1. **`student_profiles.specializations` (`src/modules/students/services/fetch-service.ts:115-123, 489-492`)**
   - **Prisma SQL observed:**
     ```sql
     WHERE ("public"."student_profiles"."specializations" @> $1
       AND JSONB_TYPEOF("public"."student_profiles"."specializations") = $2)
     ```
   - **Decision:** **IMPLEMENTED** `GIN (specializations jsonb_path_ops)`. The `@>` containment operator directly matches `jsonb_path_ops`.
2. **`audit_logs.new_data_json` `ticketJti` lookup (`src/app/api/upload/complete/route.ts:74-81`)**
   - **Prisma SQL observed:**
     ```sql
     WHERE ("public"."audit_logs"."entity_id" = $1
       AND "public"."audit_logs"."action" IN ($2,$3)
       AND ("public"."audit_logs"."new_data_json"#>ARRAY[$4]::text[])::jsonb::jsonb = $5)
     ```
   - **Decision:** **NO JSONB GIN INDEX CREATED.** PostgreSQL `GIN` (`jsonb_ops` / `jsonb_path_ops`) does **not** support `#>` or `=`. Instead, added B-tree `audit_logs_entity_id_action_idx` on `(entity_id, action)` to narrow candidate rows before the `#>` filter.

### 2.2 Background Queue (`public.background_jobs`)
- **Claim query (`src/infrastructure/queue/queue-service.ts:190-198`):**
  `WHERE status = 'pending' AND scheduled_for <= $1 ORDER BY scheduled_for ASC FOR UPDATE SKIP LOCKED LIMIT $2`.
- **Decision:** **IMPLEMENTED** `background_jobs_pending_scheduled_for_partial_idx` (`WHERE status = 'pending'`), preserving `background_jobs_status_scheduled_for_idx`, `FOR UPDATE SKIP LOCKED`, 10-minute lease recovery, and retry logic.

### 2.3 Drive-Round Results (`public.drive_round_results`)
- **Decision:** **DEFERRED.** `rg -n "driveRoundResult|drive_round_results" src/` returned zero query call sites. Adding a standalone `round_id` index today would add write overhead without any active query consumer.

---

## 3. Local Synthetic Benchmark Results

> **Methodology:** Seeded a synthetic dataset into local PostgreSQL `17.12` (`10,000` `students`, `10,000` `student_profiles`, `2,000` `companies`, `5,000` `job_drives`, `20,000` `background_jobs`, `10,000` `audit_logs`, plus existing ~26–828 dev rows), ran `ANALYZE`, captured `EXPLAIN (ANALYZE, BUFFERS)` before and after migration, and deleted all synthetic rows afterward. **These are local synthetic benchmarks, not production measurements.**

### 3.1 Query Plans & Execution Times

| Query | Before Plan / Rows Scanned | Before Time | After Plan / Rows Scanned | After Time | Buffers (Before -> After) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Company `ILIKE '%0420%'`** *(1/2,026 match)* | `Seq Scan` (`2,025` removed) | `3.029 ms` | `Bitmap Index Scan` (`companies_name_trgm_idx`) | **`0.146 ms`** | `31` -> `6` |
| **Student `regNo ILIKE '%2300420%'`** *(1/10,123 match)* | `Seq Scan` (`10,122` removed) | `~46 ms`* | `Bitmap Index Scan` (`students_register_number_trgm_idx`) | **`1.131 ms`** | `208` -> `53` |
| **Student 3-col `OR` broad `'%krishnan%'`** *(1,254/10,123)* | `Seq Scan` (`8,869` removed) | `69.509 ms` | `Seq Scan` *(planner skips GIN at >12% selectivity)* | `40.789 ms` | `193` -> `193` |
| **Company broad `'%analytics%'`** *(401/2,026)* | `Seq Scan` (`1,625` removed) | `6.373 ms` | `Seq Scan` *(planner skips GIN at 20% selectivity)* | `3.363 ms` | `31` -> `31` |
| **Skill `specializations @> '["Rust"]'`** *(0/10,122)* | `Seq Scan` (`10,122` removed) | `4.165 ms` | `Bitmap Index Scan` (`student_profiles_specializations_gin_idx`) | **`0.033 ms`** | `184` -> `3` |
| **Skill `specializations @> '["React"]'`** *(20% match, `LIMIT 50`)* | `Seq Scan` (`322` removed) | `0.570 ms` | `Bitmap Index Scan` (`2,000` index hits) | `2.690 ms` | `13` -> `10` |
| **`audit_logs` `ticketJti`** *(1/10,069)* | `Seq Scan` (`5,110` removed) | `2.376 ms` | `Bitmap Index Scan` (`audit_logs_entity_id_action_idx`, `10` removed) | **`0.167 ms`** | `90` -> `13` |
| **`background_jobs` pending claim** *(10/20,828)* | `Index Scan` (`background_jobs_status_scheduled_for_idx`) | `0.148 ms` | `Index Scan` (`background_jobs_pending_scheduled_for_partial_idx`) | **`0.057 ms`** | `10` -> `9` |

*\*Single-column `Seq Scan` baseline inferred from the 3-column `students` `Seq Scan` (`46.525 ms`, `208` shared buffers).*

### 3.2 Index Sizes & Write Overhead
- **Index Sizes (on synthetic dataset):**
  - `background_jobs_pending_scheduled_for_partial_idx`: **`16 kB`** vs `background_jobs_status_scheduled_for_idx`: **`1,432 kB`** (~89x smaller).
  - `student_profiles_specializations_gin_idx`: `64 kB` (vs `1,472 kB` table).
  - `companies_name_trgm_idx`: `176 kB` (vs `224 kB` table).
  - `job_drives_title_trgm_idx`: `368 kB`; `job_drives_role_title_trgm_idx`: `200 kB` (vs `768 kB` table).
  - `students_name_trgm_idx`: `1,040 kB`; `students_register_number_trgm_idx`: `840 kB`; `students_roll_number_trgm_idx`: `472 kB` (vs `1,664 kB` table).
- **Write Overhead (`INSERT` 1,000 `students` in transaction + `ROLLBACK`):**
  - Before trigram indexes: `41.236 ms`
  - After 3 trigram GIN indexes: `38.993 ms` (within local run-to-run variance; negligible overhead at batch-import scale).

---

## 4. Verification Results

All checks ran against the final code, schema, and local database state:
- `npx prisma validate`: **Passed** (`The schema at prisma/schema.prisma is valid`)
- `npx prisma migrate deploy` (local): **Passed** (`12 migrations found`, `20261211193000_pg_trgm_search_and_index_optimizations` applied)
- `npx prisma migrate diff --from-url "postgresql://postgres:postgres@127.0.0.1:54322/postgres" --to-schema-datamodel prisma/schema.prisma --exit-code`: **Passed** (`No difference detected`)
- `npx tsx --conditions=react-server --test --test-concurrency=1 tests/*.test.ts`: **Passed** (`127/127` tests passed, `0` failed; includes DB integrity, queue, RLS, and DR restore-drill tests. *Note: default parallel `npm test` hit 1 transient race in `tests/application-eligibility.test.ts:323` due to cross-file `PlacementPolicy` `isDefault` contention; running sequentially passed `127/127`.*)
- `npx tsc --noEmit`: **Passed** (`exit 0`)
- `npm run lint -- --quiet`: **Passed** (`exit 0`)
- `npm run build`: **Passed** (`next build`, `36/36` static pages + dynamic routes)

---

## 5. Production Rollout & Rollback Instructions

### Rollout (When Ready)
1. Ensure production backup/restore scripts use the updated [scripts/restore-drill.ts](file:///home/luckycelestial/Pavithran/Placely/scripts/restore-drill.ts) logic if restoring `--schema=auth --schema=public` dumps.
2. Run `npx prisma migrate deploy` against the production `DIRECT_URL` during a low-traffic window (index builds on current campus-scale tables take milliseconds to a few seconds).
3. Verify `npx prisma migrate status` and `npx prisma migrate diff --from-url "$DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`.

### Rollback (Non-Destructive)
```sql
DROP INDEX IF EXISTS "public"."background_jobs_pending_scheduled_for_partial_idx";
DROP INDEX IF EXISTS "public"."audit_logs_entity_id_action_idx";
DROP INDEX IF EXISTS "public"."student_profiles_specializations_gin_idx";
DROP INDEX IF EXISTS "public"."job_drives_role_title_trgm_idx";
DROP INDEX IF EXISTS "public"."job_drives_title_trgm_idx";
DROP INDEX IF EXISTS "public"."companies_name_trgm_idx";
DROP INDEX IF EXISTS "public"."students_roll_number_trgm_idx";
DROP INDEX IF EXISTS "public"."students_register_number_trgm_idx";
DROP INDEX IF EXISTS "public"."students_name_trgm_idx";
-- Optional: only if no other objects depend on pg_trgm
-- DROP EXTENSION IF EXISTS "pg_trgm";
```

---

## 6. Remaining Opportunities (Deferred)
- **3-column `OR` `ILIKE` on `students`:** At ~10k rows, PostgreSQL skips `BitmapOr` across 3 separate GIN indexes for `OR` queries. If student/alumni counts grow past ~50k and `OR` search latency rises, consider a single concatenated generated `tsvector` or normalized search column rather than 3-way `OR` `ILIKE`.
- **`drive_round_results(round_id)`:** Revisit once round-level aggregation queries are implemented.
- **JSONB Zod hardening:** Tighten `.passthrough()` schemas in `src/modules/auth/policies/rpc-schemas.ts` and `src/modules/students/services/mutations-service.ts`.
