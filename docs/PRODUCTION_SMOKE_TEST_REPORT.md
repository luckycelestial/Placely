# Placely — Vercel Production Smoke Test Report

- **Production URL:** `https://career-bridge-seven.vercel.app`
- **Deployment URL:** `https://placely-jzhms6fng-luckycelestials-projects.vercel.app` (`dpl_Bex8C7r9bKGDiWQSHEwhjFNpB4Ni`)
- **Test Date & Time:** 2026-12-10 10:59–11:05 IST (`05:29–05:35 UTC`)
- **Commit SHA:** `7b655bc28d5ab51fca11ccc0112da6fa17e922d2` (branch `all`)
- **Environment Tested:** Vercel Production (`iad1` serverless functions, `bom1` edge), Supabase Cloud PostgreSQL 17.6 (`ap-south-1`), Google Drive (`oauth` mode)

---

## Final Production Readiness Assessment

### **`NOT READY`**

While the Vercel deployment is `Ready`, serves pages/assets with full security headers, connects to production Supabase (`database: ok`), and enforces unauthenticated rejections (`401`/`403`) across protected APIs, **critical Vercel-specific operational gaps and unverified interactive flows remain**:
1. No `vercel.json` exists — `/api/cron/process-jobs` is not scheduled on Vercel, and `workers/placely-worker/wrangler.jsonc:14` still points to `http://127.0.0.1:3000`.
2. `POST /api/upload` allows `5 MB` resumes/documents (`src/infrastructure/storage/storage.types.ts:10,15`), exceeding Vercel's `4.5 MB` serverless request body limit (`413 FUNCTION_PAYLOAD_TOO_LARGE`).
3. Vercel serverless functions are deployed in `iad1` (US East) while Supabase is in `ap-south-1` (Mumbai), causing `1.71s–2.40s` DB readiness latency.
4. Interactive browser rendering, Google OAuth login on `career-bridge-seven.vercel.app`, and authenticated student/staff/admin CRUD workflows are **BLOCKED** in this session (Chrome remote debugging unavailable; Playwright Chromium binary not installed; no non-interactive test credentials; external Supabase/Turnstile/Google OAuth allowlists for `career-bridge-seven.vercel.app` pending human verification).

---

## Complete Smoke Test Matrix

| Phase | Test Case | Status | Evidence |
|---|---|---|---|
| 1. Availability & HTTPS | `GET /` on `https://career-bridge-seven.vercel.app` | **PASS** | HTTP `200`, `0.69s`, `17,926` bytes, `x-vercel-cache: HIT`, `x-vercel-id: bom1::...` |
| 1. Public Pages | `GET /privacy`, `GET /terms` | **PASS** | `/privacy` HTTP `200` (`0.76s`), `/terms` HTTP `200` (`0.69s`) |
| 1. 404 Handling | `GET /nonexistent-smoke-404` | **PASS** | HTTP `404` (`0.53s`) |
| 1. Env Baking | Client JS chunk Supabase URL | **PASS** | `skkxftaqryezezfyrakr.supabase.co` verified in `/_next/static/immutable/chunks/3jwtn46w33v_t.js` |
| 1. Vercel Runtime Logs | `vercel logs career-bridge-seven.vercel.app` | **PASS** | Clean; only expected `[Turnstile] Verification failed: invalid-input-response` from smoke test |
| 1. Browser Hydration/UI | Interactive Chrome / Playwright check | **BLOCKED** | Chrome `DevToolsActivePort` unavailable; Playwright Chromium binary not installed |
| 2. Protected Shell Routes | `GET /dashboard`, `/admin/dashboard`, `/drives`, `/offers` | **PASS (shell)** | HTTP `200` static App Router shells (`0.77s–0.93s`); auth enforced at `/api/auth/session` + `/api/rpc` |
| 3. Auth & OAuth Flows | Google OAuth login, session refresh, logout, RBAC UI | **BLOCKED** | Requires interactive browser + human Supabase/Google OAuth allowlist for `career-bridge-seven.vercel.app` |
| 4. DB Connectivity | `GET /api/health/live`, `GET /api/health/ready` | **PASS** | `/live` `200` (`0.47s`); `/ready` `200` (`1.71s`, `"database":"ok"`, `dbLatencyMs: 2397.02`) |
| 4. Prod DB Write CRUD | Create/update/delete dummy test records on prod | **NOT TESTED** | Avoided mutating live production DB; verified locally via 116-test suite |
| 5. Core Workflows (UI) | Profile, eligibility, apply, offers, ATS, reports | **BLOCKED** | Blocked on authenticated browser session |
| 6. File Upload Auth | `GET /api/upload` (unauthenticated) | **PASS** | HTTP `401` (`0.43s`) |
| 6. File Upload (Auth/Drive) | Dummy PDF upload/download via Drive on Vercel | **BLOCKED** | Blocked on authenticated session; static audit found `5 MB` limit > Vercel `4.5 MB` cap |
| 7. Cron Auth | `POST /api/cron/process-jobs` (unauthenticated) | **PASS** | HTTP `401` |
| 7. Cron Execution (Prod) | Authenticated `POST /api/cron/process-jobs` on Vercel | **BLOCKED** | Prohibited from triggering destructive retention/erasure on prod; no `vercel.json` cron |
| 8. Unauth API Enforcement | `POST /api/rpc`, `/api/sheet-sync`, `/api/leetcode-graphql`, `GET /api/students`, `GET /api/reports/student/...` | **PASS** | `/rpc` `401`, `/sheet-sync` `401`, `/leetcode-graphql` `401`, `/students` `403`, `/reports/student/...` `401` |
| 8. Turnstile Validation | `POST /api/turnstile/verify` with invalid token | **PASS** | HTTP `403`, logged in Vercel runtime logs |
| 8. Security Headers | Response headers on `GET /` | **PASS** | HSTS, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, CSP present |
| 9. Vercel Compatibility | Serverless audit of `src/app/api/**` & singletons | **FAIL** | See `docs/PRODUCTION_ISSUES.md` (missing `vercel.json`, `5 MB` vs `4.5 MB`, `iad1` region, `process-jobs` missing `@/server` import, in-memory singletons) |
| 11. Regression Checks | `tsc --noEmit`, `npm run lint`, `npm test` | **PASS** | `tsc` exit 0, `lint` exit 0, `npm test` **116/116 passed** (`npm audit --omit=dev` exit 1: 7 `exceljs` advisories) |

---

## Key Observations
- **Performance:** Static/edge routes respond in `0.43s–0.93s` via `bom1`. Dynamic DB readiness took `1.71s–2.40s` due to `iad1` -> `ap-south-1` cross-continent RTT.
- **Database & Storage:** Supabase `ap-south-1` has 11/11 Prisma migrations applied and RLS enabled on all `public` tables (`0` anon grants/policies). Google Drive integration uses `oauth` mode (`"trash"` default, `"delete"` on erasure).
- **Phase 12 Local Fix Applied (Not Auto-Deployed):** Added `import "@/server";` to `src/app/api/cron/process-jobs/route.ts:5` so `IMPORT_STUDENT_BATCH` is always registered in isolated serverless invocations.
