# Placely — Production Test Gaps & Interactive Verification Plan

**Target URL:** `https://career-bridge-seven.vercel.app`  
**Audit Date:** 2026-12-10  
**Current Interactive Coverage Status:** `BLOCKED` during smoke test (Chrome remote debugging unavailable; Playwright Chromium binary not installed; production DB writes/cron triggers avoided).

---

## 1. Existing Automated E2E Coverage vs Production Gaps

The repository already contains 4 Playwright specs (`e2e/auth-rbac.spec.ts`, `e2e/student-lifecycle.spec.ts`, `e2e/admin-staff-and-responsive.spec.ts`, `e2e/compliance-privacy.spec.ts`) using `e2e/helpers/e2e-harness.ts` against local Supabase. On live Vercel production, the following gaps remain unverified:

| Gap Area | Why Unverified | Risk |
|---|---|---|
| Google OAuth login & `/auth/callback` on `career-bridge-seven.vercel.app` | Requires interactive browser + human allowlist confirmation | High |
| Browser hydration, Turnstile widget render, font/CSS loading | Chrome DevTools & Playwright Chromium unavailable in audit env | Medium |
| Role-based UI & direct-URL isolation (`student` vs `staff` vs `admin`) | Blocked on authenticated browser sessions | High |
| Real-browser Google Drive upload/download/delete (`< 4 MB` and `4.5–5 MB`) | Blocked on authenticated session; `4.5–5 MB` hits Vercel limit | High |
| Authenticated `POST /api/cron/process-jobs` on Vercel | Avoided triggering retention/erasure on production | High |

---

## 2. Required Allowlist Entries (Before Running OAuth Verification)

1. **Supabase Dashboard (`skkxftaqryezezfyrakr`) → Authentication → URL Configuration:**
   - **Redirect URLs** must include: `https://career-bridge-seven.vercel.app/auth/callback`
   - *(Keep `https://140.245.220.193.sslip.io/auth/callback` / `https://placely.sece.ac.in/auth/callback` as needed.)*
2. **Google Cloud Console → OAuth 2.0 Client (`Placely`, `1015901148174-fn9...`):**
   - **Authorized JavaScript origins:** `https://career-bridge-seven.vercel.app`
   - **Authorized redirect URIs:** `https://skkxftaqryezezfyrakr.supabase.co/auth/v1/callback`
3. **Cloudflare Turnstile Dashboard:**
   - **Allowed Hostnames:** `career-bridge-seven.vercel.app` (matches `TURNSTILE_HOSTNAMES` already updated in Vercel env).

---

## 3. Synthetic Test Accounts (Do Not Use Real Student/Staff Accounts)

Create/verify three dedicated synthetic test accounts in `auth.users` + `public.users`:
- **Student Test Account:** `smoke.student@sece.ac.in` (`role = 'student'`, linked `students` row with `register_number = 'SMOKE001'`, dummy academic profile).
- **Staff Test Account:** `smoke.staff@sece.ac.in` (`role = 'staff'`).
- **Admin Test Account:** `smoke.admin@sece.ac.in` (`role = 'admin'`) — or dedicated admin test account separate from real student data.

---

## 4. Safe CRUD, Drive & Role-Isolation Test Plan

### A. Manual Interactive Checks (Google OAuth + Turnstile)
*(Keep Google OAuth manual rather than automating Google's login form, which triggers anti-bot/CAPTCHA blocks.)*
1. Open `https://career-bridge-seven.vercel.app` in Chrome with DevTools Console/Network open:
   - Verify 0 console errors, 0 hydration warnings, Turnstile widget loads, `/privacy` and `/terms` render.
2. Sign in as **Student** (`smoke.student@sece.ac.in`):
   - Verify redirect lands on `/auth/callback` → `/dashboard` (not `127.0.0.1`).
   - Hard-refresh `/dashboard` (verifies HttpOnly cookie persistence).
   - Attempt direct navigation to `/admin/dashboard` -> verify redirect/denial.
   - Update a benign profile field (e.g., `githubUrl`), refresh, verify persistence, then revert.
   - Upload a dummy `< 1 MB` PDF resume (`smoke-test-resume.pdf`) -> verify Drive upload succeeds, download streams back (`200`), and delete removes it.
   - Test uploading an unsupported `.txt` renamed `.pdf` -> verify magic-byte rejection (`400`).
   - Sign out -> verify `/api/auth/session` clears cookies.
3. Sign in as **Staff** and **Admin**:
   - Verify `/admin/dashboard`, `/admin/students`, `/admin/drives`, `/admin/documents`, `/admin/reports` load real data without errors.
   - Generate 1 student PDF report for `SMOKE001` -> verify `200 application/pdf`.

### B. Playwright Automated Regression Checks
- **Automatable with Playwright** (once `npx playwright install chromium` is run and storageState cookies are captured from a safe test session or staging Supabase):
  - `e2e/auth-rbac.spec.ts`: unauthenticated redirects, cross-role route blocking, `/api/rpc` `401`/`403` enforcement.
  - `e2e/compliance-privacy.spec.ts`: `/privacy`, `/terms`, consent banner, student data export JSON download.
  - `e2e/admin-staff-and-responsive.spec.ts`: mobile/desktop layout checks, zero console/page errors.
- **Not Suitable for Production Playwright Automation:**
  - Google OAuth interactive login flow (anti-bot/CAPTCHA risk).
  - Destructive erasure (`erasure_requests`) and `process-jobs` retention cleanup (run only in disposable CI/local DB).
