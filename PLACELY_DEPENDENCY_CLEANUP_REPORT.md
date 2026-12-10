# Placely — Remaining Dependency Audit & Cleanup Report

**Date:** 2026-12-09  
**Branch:** `all`  
**Scope:** ExcelJS migration verification, redundant dependency removal, Zod & Node.js types upgrades, `dotenv`/`pg`/Prisma investigation, security audit, and full verification.

---

## 1. Before / After Dependency Versions

| Package | Type | Before | After | Action / Reason |
|---|---|---|---|---|
| `xlsx` | `dependencies` | `^0.18.5` | **Removed** | Replaced by `exceljs` (`^4.4.0`); eliminated unfixable Prototype Pollution & ReDoS advisories |
| `pg` | `dependencies` | `^8.22.0` | **Removed** | Zero direct/dynamic imports anywhere in `src/`, `scripts/`, `tests/`, `e2e/`, or `workers/`; Prisma handles all DB queries & raw SQL |
| `@types/pg` | `devDependencies` | `^8.20.0` | **Removed** | Unused alongside `pg` removal |
| `@types/dotenv` | `devDependencies` | `^6.1.1` | **Removed** | Redundant; `dotenv@17.4.2` ships native TypeScript declarations (`lib/main.d.ts`, `config.d.ts`) |
| `zod` | `dependencies` | `^4.4.3` | **`^4.6.7`** | Upgraded above `4.6.6` minimum; resolves `GHSA-mrhx-c7xc-m3w5` memory exhaustion |
| `@types/node` | `devDependencies` | `^20` (`20.19.39`) | **`^22.20.7`** | Aligned with Node.js 22 runtime used locally (`v22.23.2`), in CI (`22`), and on OCI VM (`v22.23.5`) |
| `dotenv` | `devDependencies` | `^17.4.2` | **`^17.4.2` (Kept)** | Actively used by 18 standalone scripts, E2E harness, and integration tests |
| `prisma` / `@prisma/client` | `dev` / `deps` | `^6.3.1` (`6.19.3`) | **`^6.19.3` (Aligned)** | Kept explicitly aligned at `6.19.3` (avoided `prisma@6.12.0` downgrade mismatch) |
| `exceljs` | `dependencies` | `^4.4.0` | **`^4.4.0` (Kept)** | Unified spreadsheet import/export library |

---

## 2. ExcelJS Migration Verification (Read-Only)

- `xlsx` is absent from [package.json](file:///home/luckycelestial/Pavithran/Placely/package.json), [package-lock.json](file:///home/luckycelestial/Pavithran/Placely/package-lock.json), and `npm ls xlsx` returns `(empty)`.
- Zero `xlsx` imports remain in `src/`, `tests/`, or `e2e/`.
- All three import workflows use [spreadsheet-import.ts](file:///home/luckycelestial/Pavithran/Placely/src/shared/utils/spreadsheet-import.ts) (`exceljs`):
  - [StudentImportModal.tsx](file:///home/luckycelestial/Pavithran/Placely/src/modules/students/components/admin/StudentImportModal.tsx)
  - [ats-shortlist-import-modal.tsx](file:///home/luckycelestial/Pavithran/Placely/src/modules/applications/components/ats/ats-shortlist-import-modal.tsx)
  - [drive-dialog.tsx](file:///home/luckycelestial/Pavithran/Placely/src/modules/placements/components/admin/drive-dialog.tsx)
- [export-utils.ts](file:///home/luckycelestial/Pavithran/Placely/src/shared/utils/export-utils.ts) continues to use `exceljs` cleanly.
- [spreadsheet-import.test.ts](file:///home/luckycelestial/Pavithran/Placely/tests/spreadsheet-import.test.ts) (`4/4` passing) verifies `.xlsx`, `.csv`, formula-like string safety, `.xls`/OLE2 rejection, and malformed/oversized file handling.

---

## 3. `dotenv`, `pg`, and Prisma Investigation

- **`dotenv`:** Retained because Next.js runtime env loading does not cover standalone `tsx` scripts (`scripts/restore-drill.ts`, `scripts/load-test.ts`, `scripts/reconcile-drive-storage.ts`), `e2e/helpers/e2e-harness.ts`, or `tests/*.test.ts` (18 files).
- **`pg` / `@types/pg`:** Removed after confirming zero `pg` imports across `src/`, `scripts/`, `tests/`, `e2e/`, and `workers/`. All transactional row locks (`SELECT ... FOR UPDATE`, `FOR UPDATE SKIP LOCKED`) execute through `prisma.$queryRaw` / `prisma.$executeRaw`.
- **Prisma:** `prisma` and `@prisma/client` remain aligned at `6.19.3`. Major upgrade to Prisma 7+ was intentionally avoided to preserve schema/client compatibility.

---

## 4. Security Audit Results

- **Production (`npm audit --omit=dev`):** **`7` vulnerabilities (`0` critical, `2` high, `5` moderate)** — down from `15` (`0` critical, `7` high, `8` moderate) before cleanup.
  - All `7` remaining production advisories are inside `exceljs@4.4.0` (`unzipper <=0.12.3` High `GHSA-2756-j7rr-9464`, `glob <=14.0.5`, `archiver`, `archiver-utils`, `zip-stream`, `uuid`), whose only `npm audit fix --force` path is a breaking downgrade to `exceljs@1.7.0`.
  - **Compensating controls:** `exceljs` is only invoked in-memory (`ArrayBuffer` in browser for imports, `writeBuffer()` for exports) with no filesystem extraction (`unzipper` Zip Slip is unreachable), bounded to `10 MiB` and `20,000` rows.
  - `zod`, `dompurify`, `brace-expansion`, `source-map-js`, `fflate`, and `baseline-browser-mapping` advisories are **resolved**.
- **Full tree (`npm audit`, including devDependencies):** **`11` vulnerabilities (`0` critical, `6` high, `5` moderate)** — down from `28` (`1` critical, `11` high, `15` moderate, `1` low). The `4` additional High advisories are dev-only (`prisma@6.19.3` / `@prisma/config@6.19.3` / `effect` / `deepmerge-ts`).

---

## 5. Verification Results

| Command | Result / Exit Code | Details |
|---|---|---|
| `npm install --legacy-peer-deps` | **PASS** (exit `0`) | `601` packages audited, lockfile synced |
| `npm ls --depth=0` | **PASS** (exit `0`) | All top-level deps valid; `prisma` & `@prisma/client` aligned at `6.19.3` |
| `npm ls xlsx` | **PASS** (exit `0`) | `(empty)` |
| `npm audit --omit=dev` | Exit `1` | `7` vulns (`0` critical, `2` high, `5` moderate — `exceljs` only) |
| `npx prisma validate` | **PASS** (exit `0`) | Schema valid |
| `npx tsc --noEmit` | **PASS** (exit `0`) | Zero TypeScript errors under `@types/node@22.20.7` & `zod@4.6.7` |
| `npm run lint -- --quiet` | **PASS** (exit `0`) | Zero ESLint errors |
| `npm test` | **PASS** (exit `0`) | `116/116` tests passed (`0` fail, `0` skip) |
| `npm run build` | **PASS** (exit `0`) | Production Next.js build succeeded |
| `npm run test:e2e` | **PASS** (exit `0`) | `9/9` Playwright E2E specs passed (`17.5s`) |

---

## 6. Independent Review Summary

- Read-only diff review confirmed `package.json` and `package-lock.json` match cleanly, `xlsx`, `@types/dotenv`, `pg`, and `@types/pg` are removed, `zod` (`^4.6.7`) exceeds `4.6.6`, `@types/node` (`^22.20.7`) matches Node 22, `prisma` & `@prisma/client` are aligned at `6.19.3`, and `git diff --check` is clean.
