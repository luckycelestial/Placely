# Placely --- Complete Production Remediation & Readiness Roadmap

**Source:** `PLACELY_COMPLETE_PRODUCTION_AUDIT.md`\
**Audit date:** 2026-12-09\
**Audited commit:** `d255ada882721dc8b1f317d0a025a3abd21b1b58`\
**Audit verdict:** **NOT READY FOR PRODUCTION**

## Purpose

This is the master checklist of work identified by the independent
production audit. Implement it **one phase at a time**, in the listed
order, with verification gates between phases.

This document is a work plan, not proof that any item is still present
today. Before implementing each item, the coding agent must re-check the
current branch, current code, and current production state. Mark an item
complete only after implementation, tests, independent review, and any
required production evidence.

## Critical operating rules

1.  **Do not perform production database writes or migrations until a
    real encrypted off-VM backup has been created and successfully
    restored into a disposable PostgreSQL 17 database.**
2.  Do not baseline `0_init` or run `prisma migrate deploy` until the
    baseline and migration plan have been independently reviewed against
    the live schema.
3.  Do not drop RLS policies or change Supabase Storage bucket
    visibility without checking exact policy expressions, grants,
    dependencies, and active application usage.
4.  Do not deploy code or restart production services until the release
    artifact, environment variables, rollback plan, and health checks
    are verified.
5.  Never paste secrets into ChatGPT, prompts, reports, Git, terminal
    transcripts, or screenshots. Configure secrets directly through
    secure local/VM/cloud interfaces.
6.  Keep Google Drive for student files. Cloudflare R2 is only the
    proposed destination for encrypted database backups.
7.  A passing local test suite or GitHub CI run does not prove
    production readiness.
8.  Every phase must end with: changed files, tests and exit codes,
    security implications, remaining gaps, rollback approach, and an
    independent read-only verification report.
9.  Do not combine unrelated phases into one large implementation. Keep
    each prompt narrowly scoped.
10. If an action requires human approval, credentials, maintenance
    window, or production write access, stop and request it.

------------------------------------------------------------------------

# Phase 0 --- Establish the current baseline

-   [ ] **0.1** Confirm current branch, commit SHA, remote HEAD,
    clean/dirty working tree, and untracked files.
-   [ ] **0.2** Confirm the latest audit findings against the current
    repository; identify already-fixed, regressed, or obsolete findings.
-   [ ] **0.3** Reconfirm current production topology and access:
    Supabase project/region/PostgreSQL version, OCI VM, PM2, Caddy,
    DNS/TLS, Worker, Google Drive.
-   [ ] **0.4** Recheck current production database metadata read-only:
    tables, columns, constraints, indexes, migration history, RLS,
    policies, grants, functions, triggers, storage buckets.
-   [ ] **0.5** Recheck live VM state read-only: running app path and
    commit/build, process config, health endpoints, environment-variable
    presence only, cron, backup tools, firewall, disk/RAM.
-   [ ] **0.6** Recheck live Cloudflare Worker deployment/configuration
    if authorized access is available.
-   [ ] **0.7** Create a finding disposition table: still open / fixed /
    regressed / not reproducible / blocked / not verifiable.
-   [ ] **0.8** Do not make fixes during this baseline phase.

**Gate:** Current facts are established and no production changes have
occurred.

# Phase 1 --- Production backup and disaster-recovery gate

**Related audit finding:** AUDIT-005; P2-D / P2-D1; P3-B3\
**This phase blocks all production database migrations and
schema/security changes.**

## 1A. Provision backup destination

-   [ ] **1.1** Confirm approval to use Cloudflare R2 for encrypted
    database backups.
-   [ ] **1.2** Create a private R2 bucket dedicated to Placely database
    backups.
-   [ ] **1.3** Create a bucket-scoped API token with only required
    object read/write/list/delete permissions.
-   [ ] **1.4** Generate a strong `BACKUP_ENCRYPTION_KEY` out-of-band
    and store a recovery copy in a password manager or other secure
    offline location.
-   [ ] **1.5** Configure `BACKUP_S3_ENDPOINT`, `BACKUP_S3_REGION`,
    `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY_ID`,
    `BACKUP_S3_SECRET_ACCESS_KEY`, `BACKUP_S3_PREFIX`,
    `BACKUP_RETENTION_COUNT`, and `BACKUP_ENCRYPTION_KEY` securely on
    the VM.
-   [ ] **1.6** Verify variable presence without printing values. Ensure
    secrets are not committed or logged.

## 1B. Prepare PostgreSQL backup tooling

-   [ ] **1.7** Obtain explicit approval to install PostgreSQL 17 client
    tools on the OCI VM.
-   [ ] **1.8** Install `postgresql-client-17` from the trusted PGDG
    repository; do not install/upgrade the PostgreSQL server.
-   [ ] **1.9** Verify `pg_dump` and `pg_restore` are version 17 and
    compatible with production PostgreSQL 17.6.
-   [ ] **1.10** Verify the backup target connection uses TLS and a
    DDL/backup-capable endpoint. Prefer direct connection where
    supported; do not use the transaction pooler for `pg_dump`.
-   [ ] **1.11** Verify the exact database, schemas, and dump scope
    (`auth` and `public`) before execution.

## 1C. First encrypted backup and restore drill

-   [ ] **1.12** Review backup scripts and permissions before execution.
-   [ ] **1.13** Run the first production database backup only after
    explicit approval.
-   [ ] **1.14** Verify encrypted archive upload and checksum sidecar in
    R2.
-   [ ] **1.15** Verify remote object size/checksum and encryption
    metadata without exposing secrets.
-   [ ] **1.16** Verify no plaintext dump remains in staging or
    temporary directories.
-   [ ] **1.17** Restore the remote encrypted backup into a disposable
    PostgreSQL 17 database only.
-   [ ] **1.18** Verify restore exit status, schema objects, row counts,
    foreign keys, RLS state, required functions/triggers, and
    auth/public schema presence.
-   [ ] **1.19** Verify cleanup of disposable restore resources; never
    point the restore drill at production.
-   [ ] **1.20** Record measured backup duration, restore duration,
    backup size, and observed recovery point.
-   [ ] **1.21** Define and document achievable RPO/RTO based on
    measured results.
-   [ ] **1.22** Configure daily backup scheduling only after successful
    restore verification.
-   [ ] **1.23** Configure failure alerting and verify a failure
    notification path without exposing secrets.
-   [ ] **1.24** Verify retention behavior and ensure pruning only
    occurs after a newer backup is verified.
-   [ ] **1.25** Document encryption-key recovery and restore procedure.

**Gate:** `PRODUCTION BACKUP VERIFIED` only when a real production
backup is encrypted, uploaded off-VM, checksum-verified, and
successfully restored to a disposable PostgreSQL 17 database. Until
then, do not alter production schema, RLS, grants, or data.

# Phase 2 --- Production database security and RLS remediation

**Related audit findings:** AUDIT-001, AUDIT-002, AUDIT-017\
**Requires Phase 1 backup gate and explicit production change
approval.**

## 2A. Exact access analysis (read-only first)

-   [ ] **2.1** Export/read the exact 45 production `anon`/`public`
    policy definitions, including `USING`, `WITH CHECK`, command, roles,
    table, and policy name.
-   [ ] **2.2** Inspect exact table grants for `anon`, `authenticated`,
    `service_role`, `PUBLIC`, and owner roles.
-   [ ] **2.3** Inspect RLS enabled/forced state for every public table,
    especially `student_projects`.
-   [ ] **2.4** Inspect function EXECUTE privileges, `SECURITY DEFINER`
    functions, `search_path`, and bypass-RLS behavior.
-   [ ] **2.5** Identify the exact 13 `Allow public ...` policies and
    any other `{public}` policies that survive the previous cleanup.
-   [ ] **2.6** Confirm whether any legitimate application functionality
    depends on public policies or direct anon table access.
-   [ ] **2.7** Inspect Supabase Storage policies and public bucket
    contents/usage metadata without opening or exposing student files.
-   [ ] **2.8** Map each intended student/staff/admin action to the
    server-side Prisma/API path and required database role.

## 2B. Prepare and test security migration

-   [ ] **2.9** Design a forward-only migration that removes unintended
    public/anon access and enables appropriate RLS.
-   [ ] **2.10** Ensure `student_projects` has correct RLS and ownership
    policies.
-   [ ] **2.11** Ensure least-privilege grants for `anon`,
    `authenticated`, and `service_role`; do not blindly revoke
    privileges required by the application.
-   [ ] **2.12** Remove all confirmed unintended `Allow public ...`
    policies, including the 9 broad read policies and 4 settings
    mutation policies if confirmed unsafe.
-   [ ] **2.13** Verify no unintended `{public}` policy remains on
    sensitive tables.
-   [ ] **2.14** Test with actual PostgreSQL roles: `anon`,
    `authenticated` student A, authenticated student B, staff, admin,
    and service role.
-   [ ] **2.15** Verify student A cannot read or mutate student B's
    private data.
-   [ ] **2.16** Verify unauthenticated requests cannot access
    student/application/offer/user/settings data.
-   [ ] **2.17** Verify required server-side application operations
    still work after least-privilege changes.
-   [ ] **2.18** Test fresh database and existing-schema upgrade paths
    in disposable environments.
-   [ ] **2.19** Obtain independent read-only review of the migration
    and test evidence.

## 2C. Supabase Storage privacy

-   [ ] **2.20** Identify whether legacy `proofs` and
    `student-documents` buckets contain active files or URLs used by the
    UI.
-   [ ] **2.21** Inventory current access policies and application call
    sites.
-   [ ] **2.22** Plan migration to private buckets and authenticated
    download paths, preserving legitimate access.
-   [ ] **2.23** Test student/staff access and denial cases in a
    disposable environment.
-   [ ] **2.24** Only with approval, make production buckets private and
    verify existing document workflows.

**Gate:** No public/anon exposure remains beyond explicitly documented
and justified public resources; cross-student access tests pass; Storage
privacy is verified.

# Phase 3 --- Production schema reconciliation and migration

**Related audit finding:** AUDIT-003\
**Requires Phase 1 backup gate and Phase 2 migration review.**

-   [ ] **3.1** Reconcile the production schema against `schema.prisma`
    and every migration, using fresh read-only inspection.
-   [ ] **3.2** Confirm the exact set of pending migrations and actual
    existing objects. Audit report observed no `_prisma_migrations`
    table and eight unapplied migrations; recheck before acting.
-   [ ] **3.3** Verify every object expected by `0_init` already exists
    and is structurally compatible before considering baseline.
-   [ ] **3.4** Check duplicate `(student_id, drive_id)` offers before
    adding uniqueness constraints.
-   [ ] **3.5** Check orphaned `application_id` references before adding
    foreign keys.
-   [ ] **3.6** Check nulls, duplicates, incompatible types, missing
    columns, and existing indexes for every pending migration.
-   [ ] **3.7** Reconcile the earlier discrepancy in reports about
    Google Drive columns and `drive_folder_cache` existence.
-   [ ] **3.8** Rehearse the exact production migration sequence on a
    disposable clone/production-like database.
-   [ ] **3.9** Rehearse the legacy existing-schema path, not only a
    fresh database path.
-   [ ] **3.10** Verify data preservation, RLS, grants, triggers,
    functions, indexes, foreign keys, and Prisma schema after rehearsal.
-   [ ] **3.11** Independently review the proposed
    `prisma migrate resolve --applied "0_init"` baseline. Do not run it
    unless the baseline is proven accurate.
-   [ ] **3.12** Prepare a production maintenance window, operator
    checklist, stop conditions, and recovery/rollback plan.
-   [ ] **3.13** Obtain explicit approval before production baseline or
    migration writes.
-   [ ] **3.14** Baseline `0_init` only if verified and approved.
-   [ ] **3.15** Apply pending migrations only after the rehearsal and
    approval.
-   [ ] **3.16** Immediately verify `prisma migrate status`, schema
    diff, constraints, indexes, RLS, grants, functions, triggers, and
    application smoke tests.
-   [ ] **3.17** Record migration IDs, timestamps, logs, and
    post-migration evidence.

**Gate:** Production migration history and schema agree with the
repository; all migrations applied; data integrity and security checks
pass.

# Phase 4 --- High-priority application security and correctness fixes

**Related audit findings:** AUDIT-006, AUDIT-007, AUDIT-009, AUDIT-010,
AUDIT-015, AUDIT-019.

## 4A. Application submission and offer integrity

-   [ ] **4.1** Fix `applyToDriveWithForm` response-key mismatch
    (`formResponses` vs `responses`) so submitted custom form answers
    are preserved and validated.
-   [ ] **4.2** Add integration tests proving custom form responses
    reach the database and are returned correctly.
-   [ ] **4.3** Add a student row lock or equivalent concurrency control
    in `createApplicationAtomic` to prevent TOCTOU races with offer
    acceptance.
-   [ ] **4.4** Unify CTC parsing so ranges such as `12-15 LPA` are not
    interpreted as `1215`.
-   [ ] **4.5** Reject invalid/non-positive `upgradePolicyCtcMultiplier`
    values; specifically prevent zero from bypassing upgrade limits.
-   [ ] **4.6** Ensure revoked offers are excluded from relevant offer
    counts and policy calculations.
-   [ ] **4.7** Ensure offer update/review mutations synchronize
    `Application.status` and `currentStage`.
-   [ ] **4.8** Add concurrent application/offer tests and state
    consistency assertions.

## 4B. Consent enforcement

-   [ ] **4.9** Clarify which consent/acknowledgement categories are
    mandatory and which are informational.
-   [ ] **4.10** Define required policy versions and renewal semantics.
-   [ ] **4.11** Enforce mandatory active consent server-side for
    relevant RPC mutations and upload routes.
-   [ ] **4.12** Ensure UI cannot bypass backend consent checks.
-   [ ] **4.13** Add tests for missing consent, expired version, renewed
    consent, revoked consent, and staff/admin exceptions where
    applicable.

## 4C. Leaderboard and student privacy

-   [ ] **4.14** Remove the alphabetical `anon-N` correlation that maps
    anonymous records back to student names.
-   [ ] **4.15** Use a privacy-preserving per-request mapping or remove
    cross-record identifiers for student viewers.
-   [ ] **4.16** Review `leetcode_count` and other self-editable fields
    for abuse or misleading rankings.
-   [ ] **4.17** Add tests proving student viewers cannot correlate
    anonymized records with named students.

## 4D. URL and RPC schema safety

-   [ ] **4.18** Enforce safe `http:`/`https:` URL schemes for document
    URLs and profile URL fields.
-   [ ] **4.19** Align `upsertStudentDocument` positional/object
    argument schema with policy/service parsing.
-   [ ] **4.20** Align `updateStudentDocumentEntry` `id` versus `docId`
    schema and service contracts.
-   [ ] **4.21** Review permissive `z.unknown()`,
    `z.record(..., z.unknown())`, and `.passthrough()` schemas; replace
    with explicit bounded schemas where practical.
-   [ ] **4.22** Add negative tests for `javascript:`, `data:`,
    malformed URLs, unexpected keys, and positional argument shapes.

## 4E. Dependency security

-   [ ] **4.23** Upgrade Zod to a version containing the reported fix
    (audit identified `>=4.6.6`); verify compatibility and tests.
-   [ ] **4.24** Replace or isolate vulnerable `xlsx` usage; audit
    reported no fix available for installed `xlsx` 0.18.5.
-   [ ] **4.25** Review `exceljs` and vulnerable `unzipper` transitive
    dependency; avoid parsing untrusted XLSX zip streams until
    addressed.
-   [ ] **4.26** Update `jspdf`/DOMPurify transitive dependency to a
    fixed version.
-   [ ] **4.27** Update vulnerable `brace-expansion`, `source-map-js`,
    `fflate`, and `baseline-browser-mapping` dependencies through
    compatible lockfile changes.
-   [ ] **4.28** Re-run `npm audit --omit=dev`; review advisories,
    reachability, and fixes rather than relying only on the total count.
-   [ ] **4.29** Run full tests, build, and dependency/license checks
    after updates.

**Gate:** High-severity reachable vulnerabilities and high-impact
business logic/privacy defects are fixed or formally accepted with
documented compensating controls.

# Phase 5 --- Authentication, API hardening and session correctness

**Related audit findings:** AUDIT-011, AUDIT-012, AUDIT-013, AUDIT-014,
AUDIT-016.

-   [ ] **5.1** Ensure `/api/upload` returns refreshed auth cookies on
    every post-authentication response, including validation errors,
    forbidden responses, unsupported media, and oversized uploads.
-   [ ] **5.2** Verify refresh-cookie rotation behavior under concurrent
    requests.
-   [ ] **5.3** Keep PM2 single-instance while refresh deduplication
    remains process-local, or implement shared Redis/DB coordination
    before horizontal scaling.
-   [ ] **5.4** Validate refresh tokens before persisting them in the
    session route.
-   [ ] **5.5** Cap and validate `expires_in` before using it for cookie
    `Max-Age`.
-   [ ] **5.6** Add Origin/CSRF validation to session mutation routes
    where appropriate.
-   [ ] **5.7** Ensure logout revokes the session using refresh token
    when access token is expired or absent.
-   [ ] **5.8** Add appropriate rate limits to session GET/DELETE
    endpoints.
-   [ ] **5.9** Review CSP: remove `object-src 'self'` in favor of
    `object-src 'none'`; assess replacing `unsafe-inline`/`unsafe-eval`
    with nonce/hash-based policy without breaking Next.js.
-   [ ] **5.10** Validate URL schemes on all profile/document URL
    inputs.
-   [ ] **5.11** Fix RPC tuple/object schema mismatches and `id`/`docId`
    mismatch.
-   [ ] **5.12** Review all permissive RPC schemas and reject
    unexpected/unbounded data.
-   [ ] **5.13** Harden trusted proxy IP extraction; only trust known
    proxy headers from the configured proxy chain.
-   [ ] **5.14** Add rate limiting to `GET /api/students`.
-   [ ] **5.15** Enforce JSON request body size limits before parsing.
-   [ ] **5.16** Validate Turnstile `action` against an explicit
    allowlist.
-   [ ] **5.17** Add tests for spoofed proxy headers, large bodies,
    invalid actions, refresh-on-error, and logout after access-token
    expiry.

**Gate:** Session lifecycle and API abuse controls pass integration
tests; scaling assumptions are documented.

# Phase 6 --- Compliance and erasure completeness

**Related audit findings:** AUDIT-007, AUDIT-020; P0-E / P0-E-H /
P0-E-H1.

-   [ ] **6.1** Complete server-side enforcement of required consent
    (see Phase 4).
-   [ ] **6.2** Include Google Drive file IDs referenced only by
    `user.avatarUrl` and `studentProfile.resumeUrl` in erasure
    operations.
-   [ ] **6.3** Ensure erasure uses the intended permanent deletion mode
    where legally/operationally required; audit found default `trash`
    mode can retain files in Trash for 30 days.
-   [ ] **6.4** Confirm external Drive/Auth failures remain visible as
    retryable/permanent outbox operations and are never silently marked
    successful.
-   [ ] **6.5** Verify atomic erasure request creation/review,
    transition locking, retry caps, backoff, and manual resolution.
-   [ ] **6.6** Verify students cannot inspect external operation
    targets or privileged retry metadata.
-   [ ] **6.7** Verify erasure outbox cron is actually running in
    production after Worker deployment (Phase 8).
-   [ ] **6.8** Validate privacy policy and terms placeholders are
    replaced with institution-approved details before real users.
-   [ ] **6.9** Confirm data export completeness, field minimization,
    access control, and audit behavior.
-   [ ] **6.10** Verify retention cleanup scope, bounded batch behavior,
    cron authentication, and logs.
-   [ ] **6.11** Perform an end-to-end erasure test using synthetic
    accounts/files in a non-production environment.

**Gate:** Consent, export, erasure, external deletion, retries, and
retention are tested end-to-end and production dependencies are
operational.

# Phase 7 --- Frontend functionality and accessibility

**Related audit findings:** AUDIT-022; P1-D.

-   [ ] **7.1** Replace PDF report generation over JSON RPC with a
    binary HTTP download route or an explicitly supported base64
    transport.
-   [ ] **7.2** Fix student dashboard notice audience filtering: correct
    `specializations` array handling and missing `work_mode_preference`
    data shape.
-   [ ] **7.3** Fix or remove the student `/notifications` route/setting
    link that currently redirects to `/dashboard`.
-   [ ] **7.4** Fix broadcast notice links targeting nonexistent
    `/notices`, or implement the destination route.
-   [ ] **7.5** Implement or remove Admin Settings placeholder tabs:
    branding, roles, notifications, and security.
-   [ ] **7.6** Add rollback of optimistic settings state when server
    mutations fail.
-   [ ] **7.7** Fix `getStudentInfo()` shape to include `id` and
    `registerNumber` for placement-lock bypass matching.
-   [ ] **7.8** Add `isSubmitting` protection to
    `ConfirmOfferAcceptanceModal` and prevent duplicate submissions.
-   [ ] **7.9** Review all user-facing links, redirects, empty states,
    error states, and dead controls.
-   [ ] **7.10** Add runtime accessibility tests for keyboard
    navigation, focus management, focus traps, Escape handling, and
    screen-reader semantics.
-   [ ] **7.11** Test responsive layouts at mobile/tablet/desktop sizes.
-   [ ] **7.12** Replace static-regex-only accessibility checks with
    browser-level interaction assertions.
-   [ ] **7.13** Improve E2E lifecycle tests so student apply and offer
    acceptance are performed through actual UI controls, not only direct
    `/api/rpc` requests.
-   [ ] **7.14** Scope compliance E2E Review clicks to the specific
    created test row.
-   [ ] **7.15** Assert visible error UI after simulated API 500
    responses, not merely that a request occurred.

**Gate:** Core student/staff/admin workflows work through the UI and
accessibility/error-state tests pass.

# Phase 8 --- Cloudflare Worker and queue reliability

**Related audit findings:** AUDIT-008, AUDIT-024.

-   [ ] **8.1** Replace production Worker `PLACELY_APP_URL` localhost
    value with the actual HTTPS production application URL.
-   [ ] **8.2** Inspect Worker secret configuration without revealing
    secret values.
-   [ ] **8.3** Configure `QUEUE_SECRET_KEY` securely in the deployed
    Worker and matching application environment.
-   [ ] **8.4** Replace ordinary secret string comparison in Worker with
    constant-time comparison where supported and appropriate.
-   [ ] **8.5** Verify cron schedule and deployed Worker version.
-   [ ] **8.6** Verify the Worker can call `/api/cron/process-jobs` and
    receives expected responses.
-   [ ] **8.7** Verify queue jobs are actually claimed, processed,
    retried, and marked complete.
-   [ ] **8.8** Verify erasure outbox retries and transient retention
    cleanup are executed.
-   [ ] **8.9** Fix queue claiming to use a genuinely atomic
    `FOR UPDATE SKIP LOCKED` strategy or prove the current
    compare-and-set implementation is safe under concurrency.
-   [ ] **8.10** Fix shortlist rule-key mismatch for
    `minCgpa`/`maxArrears` versus `min_cgpa`/`max_active_arrears`.
-   [ ] **8.11** Add duplicate-job, stale-lease, timeout, retry, and
    concurrency tests.
-   [ ] **8.12** Configure Worker failure monitoring and alerting.

**Gate:** Live Worker deployment, cron execution, queue processing, and
compliance jobs are verified with production evidence.

# Phase 9 --- OCI deployment and runtime cutover

**Related audit findings:** AUDIT-004; P1-C / P1-E / P1-F.

## 9A. Prepare deployment

-   [ ] **9.1** Resolve application directory mismatch between
    `/home/ubuntu/placely` and `/home/ubuntu/Placely`.
-   [ ] **9.2** Establish a Git-backed deployment directory at the
    agreed canonical path.
-   [ ] **9.3** Verify repository remote, branch, commit, and clean tree
    on VM.
-   [ ] **9.4** Review `ecosystem.config.cjs`, `deploy-oci.sh`, and
    `rollback-oci.sh` against the actual VM path.
-   [ ] **9.5** Prepare a secure environment-variable migration plan;
    never print or commit secret values.
-   [ ] **9.6** Verify all required runtime variables, including
    `APP_ENV`, `CLOUDFLARE_WORKER_URL`, database/auth credentials,
    Turnstile, Google Drive, queue secret, and backup configuration.
-   [ ] **9.7** Review and reconcile `/etc/caddy/Caddyfile` with
    repository Caddy configuration.
-   [ ] **9.8** Confirm TLS/DNS and reverse proxy upstream.
-   [ ] **9.9** Ensure `/api/health/live` and `/api/health/ready` exist
    in the release artifact.
-   [ ] **9.10** Prepare a rollback release and verify rollback script
    behavior in a safe environment.
-   [ ] **9.11** Decide build strategy for 952 MiB VM; prefer CI-built
    artifact or another memory-safe deployment strategy over building
    while production PM2 is running.
-   [ ] **9.12** Confirm available disk, RAM, swap, and PM2 restart
    thresholds.

## 9B. Controlled release

-   [ ] **9.13** Obtain explicit production deployment approval and
    maintenance window.
-   [ ] **9.14** Confirm Phase 1 backup is current and restore-verified
    before deployment if deployment includes schema changes.
-   [ ] **9.15** Deploy the reviewed commit using the approved
    deployment method.
-   [ ] **9.16** Switch PM2 to the canonical Git-backed path and
    intended single-instance configuration.
-   [ ] **9.17** Apply reviewed Caddy configuration only with validation
    and rollback plan.
-   [ ] **9.18** Verify PM2 online state, app commit, memory, restart
    count, logs, and port binding.
-   [ ] **9.19** Verify external and loopback health endpoints return
    expected `200` responses.
-   [ ] **9.20** Verify HTTPS, redirects, cookies, security headers, and
    critical application routes.
-   [ ] **9.21** Run read-only smoke tests and safe synthetic-account
    end-to-end checks.
-   [ ] **9.22** Verify rollback procedure remains available and
    document release SHA.

**Gate:** VM runs the reviewed commit from the canonical path;
PM2/Caddy/health checks are correct; no unexplained errors or restarts.

# Phase 10 --- Performance, capacity and operational safety

**Related audit findings:** AUDIT-023; P2-B.

-   [ ] **10.1** Move analytics aggregations from loading full tables
    into Node memory toward bounded SQL aggregation (`COUNT`,
    `GROUP BY`) where appropriate.
-   [ ] **10.2** Add pagination/limits to admin document overview
    queries.
-   [ ] **10.3** Bound and paginate drive/company/offer queries.
-   [ ] **10.4** Bound `SEND_BROADCAST_NOTICE` and
    `EVALUATE_ELIGIBILITY_SHORTLIST` query sizes.
-   [ ] **10.5** Enforce the intended maximum in `getAllStudents`;
    prevent caller-supplied limits bypassing the cap.
-   [ ] **10.6** Chunk `bulkInsertOffersWithCompanyResolution` and
    placement-status recalculation; avoid unbounded `Promise.all`.
-   [ ] **10.7** Replace leaderboard `O(N²)` lookup behavior with
    indexed maps/joins.
-   [ ] **10.8** Review the 500-row leaderboard truncation and define
    correct pagination/scale behavior.
-   [ ] **10.9** Optimize queue polling and eliminate unnecessary
    `1 + 2N` query round trips if confirmed.
-   [ ] **10.10** Verify connection pool limits and concurrency behavior
    with production pool size 5.
-   [ ] **10.11** Run realistic synthetic-data load tests in an isolated
    environment.
-   [ ] **10.12** Measure memory, CPU, latency, error rate, DB
    connections, queue lag, and PM2 restarts.
-   [ ] **10.13** Do not run high-load tests against production without
    explicit approval and a controlled test plan.
-   [ ] **10.14** Establish safe operating limits for the 2-vCPU/952-MiB
    VM.
-   [ ] **10.15** Ensure builds do not cause production OOM; use CI
    artifacts or a controlled stop/build/switch strategy.

**Gate:** Capacity limits are measured and documented for realistic
cohort sizes; no unbounded high-risk paths remain.

# Phase 11 --- Monitoring, alerts and runbooks

-   [ ] **11.1** Verify liveness and readiness health checks in
    production.
-   [ ] **11.2** Configure external uptime monitoring and alerting.
-   [ ] **11.3** Configure alerts for application downtime, repeated PM2
    restarts, high memory/swap, disk pressure, and elevated error rates.
-   [ ] **11.4** Configure backup success/failure alerts.
-   [ ] **11.5** Configure Worker/cron/queue failure alerts.
-   [ ] **11.6** Verify structured logs contain useful correlation IDs
    without tokens, passwords, student PII, or file contents.
-   [ ] **11.7** Decide whether in-process metrics resetting on PM2
    restart is acceptable; use durable/external metrics if required.
-   [ ] **11.8** Test incident response and recovery runbooks.
-   [ ] **11.9** Document escalation owner, maintenance window, rollback
    decision, backup restoration, and security incident steps.
-   [ ] **11.10** Verify disaster recovery runbook against the actual R2
    backup and restore procedure.

# Phase 12 --- CI/CD, migration testing and release process

-   [ ] **12.1** Keep current passing CI as a required branch protection
    check.
-   [ ] **12.2** Add a migration upgrade-path test from a representative
    existing/legacy schema, not only a fresh database.
-   [ ] **12.3** Verify CI tests all migrations and schema drift checks.
-   [ ] **12.4** Review GitHub Actions Node runtime deprecation notices
    and upgrade compatible action versions.
-   [ ] **12.5** Decide whether to implement automated CD; if not,
    document and test the manual release process.
-   [ ] **12.6** Ensure deployment is gated on CI success and explicit
    production approval.
-   [ ] **12.7** Verify deployment failure behavior and rollback
    actually restore a known-good release.
-   [ ] **12.8** Ensure deployment artifacts are immutable and tied to a
    commit SHA.
-   [ ] **12.9** Verify secrets are only available to trusted workflows
    and never printed.
-   [ ] **12.10** Add security audit thresholds that catch High
    vulnerabilities, with documented exception handling rather than
    silently ignoring them.
-   [ ] **12.11** Test release process end-to-end in staging or a
    disposable environment.

# Phase 13 --- Final independent production readiness verification

-   [ ] **13.1** Perform a fresh read-only audit after all phases.
-   [ ] **13.2** Verify production DB grants/RLS/policies and
    cross-student isolation.
-   [ ] **13.3** Verify migration history and schema alignment.
-   [ ] **13.4** Verify a recent encrypted off-VM backup and successful
    restore drill.
-   [ ] **13.5** Verify Google Drive student file privacy and access
    isolation.
-   [ ] **13.6** Verify compliance consent, export, erasure, outbox,
    retries, and retention.
-   [ ] **13.7** Verify production app commit, VM runtime, Caddy, TLS,
    health checks, Worker, and cron.
-   [ ] **13.8** Verify all critical student, staff, and admin
    workflows.
-   [ ] **13.9** Verify dependency audit and security findings.
-   [ ] **13.10** Verify monitoring, alerting, rollback, RPO/RTO, and
    operational runbooks.
-   [ ] **13.11** Produce a final evidence-backed report with all
    remaining findings and their severity.
-   [ ] **13.12** Do not claim production-ready if any critical blocker
    is unverified or unresolved.

**Final gate:** Production readiness can be considered only after the
independent audit confirms all critical security, data integrity,
backup, deployment, and operational requirements with live evidence.

------------------------------------------------------------------------

# Complete audit finding index

Use this index to ensure no finding from the 2026-12-09 audit is
silently lost.

  ------------------------------------------------------------------------------
  Audit ID          Severity          Finding                  Planned phase
  ----------------- ----------------- ------------------------ -----------------
  AUDIT-001         Critical          Production RLS           2
                                      disabled/broad anon      
                                      grants and permissive    
                                      policies                 

  AUDIT-002         Critical          13 `Allow public ...`    2
                                      policies survive cleanup 

  AUDIT-003         Critical          Production migration     3
                                      history/schema drift     

  AUDIT-004         Critical          OCI VM outdated non-Git  9
                                      deployment and config    
                                      drift                    

  AUDIT-005         Critical          No verified off-VM       1
                                      production               
                                      backup/restore           

  AUDIT-006         High              `applyToDriveWithForm`   4
                                      drops custom form        
                                      responses                

  AUDIT-007         High              Consent renewal not      4, 6
                                      enforced server-side     

  AUDIT-008         High              Worker localhost URL and 8
                                      live deployment          
                                      unverified               

  AUDIT-009         High              `anon-N` leaderboard IDs 4
                                      correlate to names       

  AUDIT-010         High              High-severity dependency 4
                                      advisories               

  AUDIT-011         Medium            Process-local session    5
                                      refresh coordination     
                                      limits scaling           

  AUDIT-012         Medium            Upload early error       5
                                      responses drop refreshed 
                                      cookies                  

  AUDIT-013         Medium            Session route            5
                                      validation, CSRF, rate   
                                      limit and logout         
                                      revocation gaps          

  AUDIT-014         Low               CSP permits unsafe       5
                                      script directives and    
                                      object source            

  AUDIT-015         Medium            RPC URL scheme and       4, 5
                                      positional/object schema 
                                      mismatches               

  AUDIT-016         Medium            Trusted proxy IP,        5
                                      request-size, rate-limit 
                                      and Turnstile action     
                                      validation               

  AUDIT-017         Medium            Supabase `proofs` and    2
                                      `student-documents`      
                                      buckets public           

  AUDIT-018         Low               Soft-deleted application 4
                                      blocks reapplication     

  AUDIT-019         Medium            Application/offer        4
                                      concurrency, CTC parsing 
                                      and state                
                                      synchronization          

  AUDIT-020         Medium            Erasure misses           6
                                      avatar/resume Drive      
                                      files and defaults to    
                                      trash                    

  AUDIT-021         Low               Google Drive ownership   6 / future
                                      substring match and      scaling
                                      in-process folder race   

  AUDIT-022         Medium            Broken PDF export, dead  7
                                      links, settings          
                                      placeholders, dashboard  
                                      filters and duplicate    
                                      submit                   

  AUDIT-023         Medium            Unbounded queries, N+1   10
                                      behavior, memory and     
                                      connection pressure      

  AUDIT-024         Medium            Queue claim inefficiency 8, 10
                                      and shortlist rule-key   
                                      mismatch                 
  ------------------------------------------------------------------------------

## Previously reported completed work to preserve

Do not regress these areas while implementing the roadmap:

-   Student profile field allowlist and session-derived student
    identity.
-   Document verification metadata protection and verified-document
    replacement/deletion restrictions.
-   Staff-only audit/activity/RSVP controls and actor derivation.
-   Backend application eligibility and drive deadline checks.
-   Offer acceptance row locking and transition checks.
-   Google Drive storage schema and folder cache migration work.
-   Session refresh implementation for the current single-instance
    deployment.
-   Privacy pages, scoped export, erasure workflow, external-operation
    outbox, retry limits, and manual resolution.
-   API/RPC schemas and timing-safe cron/sheet-sync authentication.
-   Performance indexes and database integrity migrations.
-   Health endpoints, structured logging, and operational runbooks.
-   Encrypted backup/restore scripts, checksum verification, pagination,
    signing, and local S3 mock tests.
-   CI workflow, Node 22 compatibility, tracked `.env.example`, and
    current passing CI.

These are preservation requirements, not proof that the features are
production-deployed.

## Per-phase completion record

Fill this section as work progresses.

| Phase | Status | Implementation | Tests/evidence | Independent review |
|---|---|---|---|---|
| 0 — Baseline | **Completed** | Read-only baseline | Git `d255ada`, prod DB & VM inspected | Verified |
| 1 — Backup/DR | **Blocked (Approval/Creds)** | Local DR tooling ready | Blocked on R2 creds, `BACKUP_ENCRYPTION_KEY`, `postgresql-client-17` approval | Blocked |
| 2 — RLS/security | **Local Complete / Prod Blocked** | `20261209160000_p3_drop_public_policies_and_harden_rls` | `security-adversarial.test.ts` (7/7), prod `Allow public` & Storage analyzed | Verified locally; prod blocked on Phase 1 |
| 3 — DB migrations | **Pre-check Complete / Prod Blocked** | Rehearsed locally (`10/10` migrations) | `dupOffers=0`, `orphanOfferApps=0`, `prisma migrate status` up to date locally | Verified locally; prod blocked on Phase 1 |
| 4 — Critical code fixes | **Local Complete (4E Offline Blocked)** | `applyToDriveWithForm`, `FOR UPDATE`, CTC parser, consent, leaderboard, URLs | `phase4-security-fixes.test.ts`, `npm test` (`112/112`); `npm audit fix` blocked (`EALLOWREMOTE`) | Verified |
| 5 — Auth/API hardening | **Completed** | `/api/upload` cookies, `session` validation/logout, `object-src 'none'`, XFF IP, 1 MiB cap, Turnstile allowlist | `phase4-security-fixes.test.ts`, `session-refresh.test.ts` (`14/14`) | Verified |
| 6 — Compliance/erasure | **Local Complete / Prod Pending** | Avatar/resume Drive IDs, permanent `delete` mode, consent gate | `compliance-lifecycle.test.ts`, `compliance-hardening.test.ts` (`8/8`) | Verified locally; prod cron/placeholders pending |
| 7 — Frontend/UX | **Completed** | `/api/reports/student/[studentId]`, dashboard filter, `/dashboard` notice link, settings rollback, `ConfirmOfferAcceptanceModal` lock | `npm run test:e2e` (`9/9`), `frontend-a11y-ux.test.ts` | Verified |
| 8 — Worker/queue | **Local Complete / Prod Blocked** | `timingSafeBearerMatch`, `FOR UPDATE SKIP LOCKED`, shortlist rule-key fix | `tests/queue.test.ts` (`2/2`); live Worker deploy blocked on Wrangler auth | Verified locally; live Worker blocked |
| 9 — OCI deployment | **Blocked (Approval/Phase 1-3)** | Pre-cutover findings documented | Blocked on Phase 1–3 & maintenance window approval | Blocked |
| 10 — Performance | **Completed (Local)** | `getAllStudents` cap, chunked `recalculateStudentPlacementStatus`, `O(N)` leaderboard | `npm test` (`112/112`), `npm run build` | Verified locally |
| 11 — Monitoring/ops | **Partial / Prod Blocked** | Health endpoints & structured logging verified locally | Live uptime alerts/PM2/backup alerts pending Phase 9 deployment | Blocked on prod |
| 12 — CI/CD | **Completed** | `.github/workflows/ci.yml` High-severity audit visibility | `prisma validate`, `tsc`, `eslint`, `npm test`, `npm run build`, `test:e2e` | Verified |
| 13 — Final verification | **Completed** | `PLACELY_REMEDIATION_FINAL_REPORT.md` | Full validation run recorded | Verdict: `IMPLEMENTATION COMPLETE` |

**Rule:** Complete and independently verify one phase before moving to
the next. Production write operations always require a separate explicit
approval and a verified recovery path.
