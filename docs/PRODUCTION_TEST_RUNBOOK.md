# Placely — Production Smoke Test Runbook

Use this runbook after every production deployment to `https://career-bridge-seven.vercel.app` (or custom domain).

---

## 1. Prerequisites & Safe Test Accounts
- **Dedicated Test Accounts (do not use real student/staff accounts):**
  - One dedicated synthetic **student** account (`role = 'student'`)
  - One dedicated synthetic **staff** account (`role = 'staff'`)
  - One dedicated **admin** account (`role = 'admin'`)
- **Required Environment Variable Names (never commit or print values):**
  - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
  - `DATABASE_URL` (pooler `:6543/postgres?pgbouncer=true`), `DIRECT_URL` (`:5432/postgres`)
  - `AUTH_SECRET`, `QUEUE_SECRET_KEY`, `SHEET_SYNC_API_KEY`
  - `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET`, `TURNSTILE_HOSTNAMES`
  - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `GOOGLE_DRIVE_ROOT_FOLDER_ID`

---

## 2. Automated HTTP & Security Verification
```bash
BASE="https://career-bridge-seven.vercel.app"
curl -fsS "$BASE/api/health/live"
curl -fsS "$BASE/api/health/ready"
curl -sS -o /dev/null -w "404_check=%{http_code}\n" "$BASE/nonexistent-smoke-check"
curl -sS -o /dev/null -w "rpc_unauth=%{http_code}\n" -X POST "$BASE/api/rpc" -H "Content-Type: application/json" -d '{"action":"getDashboardStats","args":[]}'
curl -sS -o /dev/null -w "cron_unauth=%{http_code}\n" -X POST "$BASE/api/cron/process-jobs"
curl -sS -o /dev/null -w "upload_unauth=%{http_code}\n" "$BASE/api/upload"
curl -sSI "$BASE/" | grep -iE "^(content-security-policy|strict-transport-security|x-frame-options|x-content-type-options):"
```
Expected: `/live` `200`, `/ready` `200` (`database: ok`), `404_check=404`, `rpc_unauth=401`, `cron_unauth=401`, `upload_unauth=401`, and all security headers present.

---

## 3. Interactive Browser & Workflow Verification
1. Open `https://career-bridge-seven.vercel.app` in Chrome DevTools (Network + Console open):
   - Confirm zero console errors, zero hydration warnings, and Cloudflare Turnstile widget renders.
   - Open `/privacy` and `/terms` and confirm both load with `200`.
2. Sign in with **Student** test account via Google OAuth:
   - Confirm redirect lands on `/auth/callback` then `/dashboard` (not `127.0.0.1`).
   - Hard-refresh `/dashboard` to verify HttpOnly session cookie persistence.
   - Attempt direct navigation to `/admin/dashboard` -> verify rejection/redirect.
   - Upload a small (`< 4 MB`) dummy PDF resume -> verify upload succeeds, download streams back, and delete/cleanup removes the dummy test file.
   - Sign out -> verify `/api/auth/session` clears cookies and `/dashboard` no longer loads student data.
3. Sign in with **Admin** test account:
   - Confirm `/admin/dashboard`, `/admin/students`, `/admin/drives`, `/admin/documents`, and `/admin/reports` load real data without errors.

---

## 4. Vercel Runtime Logs & Local Regression Suite
```bash
vercel logs --deployment career-bridge-seven.vercel.app
npx tsc --noEmit
npm run lint -- --quiet
npm test
```

---

## 5. Cleanup Procedure
- Delete any synthetic test drive applications, dummy uploaded Drive files, or test notices created during smoke testing via the Admin UI or test-only cleanup script.
- Never trigger `/api/cron/process-jobs` retention/erasure against real user records during routine smoke tests.
