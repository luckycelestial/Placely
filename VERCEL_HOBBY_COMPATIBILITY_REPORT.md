# Placely — Vercel Hobby Plan Compatibility Report

**Audit Date:** 2026-12-13  
**Target Platform:** Vercel Hobby Plan (`vercel.json` pinned to `"regions": ["bom1"]`)  
**Repository:** `/home/luckycelestial/Pavithran/Placely`

---

## 1. Executive Compatibility Verdict

**TECHNICALLY COMPATIBLE (with 2 architectural caveats & 1 licensing note)**

Placely's core Next.js 16 App Router architecture, Prisma + Supabase Transaction Pooler setup, two-step direct-to-Google-Drive uploads, and external Cloudflare Worker cron (`*/15 * * * *`) already avoid most classic Vercel Hobby blockers.

However, two technical behaviors require attention on Vercel Hobby:
1. **Fixed — `triggerAsyncWorkerWakeup()`** in [queue-service.ts](file:///home/luckycelestial/Pavithran/Placely/src/infrastructure/queue/queue-service.ts#L130-L161) now uses Next.js `after()` (with a direct-fetch fallback outside request scopes) so Vercel Serverless keeps the function alive until the wakeup request completes, while retaining the 15-minute Cloudflare Worker cron as the durable fallback.
2. **In-memory rate limiting & refresh deduplication** ([rate-limit.ts](file:///home/luckycelestial/Pavithran/Placely/src/shared/security/rate-limit.ts), [session-server.ts](file:///home/luckycelestial/Pavithran/Placely/src/modules/auth/services/session-server.ts)) do not share state across isolated serverless function instances.

**No feature in Placely strictly requires upgrading to Vercel Pro** from a technical standpoint—every constraint can be satisfied on Vercel Hobby + existing/free external services (Cloudflare Worker, Google Drive, Supabase Free Tier, Upstash Redis Free Tier / Cloudflare WAF). The only potential reason to consider Pro is **Vercel's Hobby Fair-Use / Non-Commercial Terms** if deployed for institutional/organizational production rather than personal/demo use.

---

## 2. Vercel Hobby Plan Limits vs. Placely Feature Audit

| Dimension | Vercel Hobby Limit (Dec 2026) | Placely Current Implementation | Status |
| :--- | :--- | :--- | :--- |
| **Function Duration** | **300s** max (with Fluid Compute enabled; default/max 300s) | `maxDuration = 60` on [process-jobs/route.ts](file:///home/luckycelestial/Pavithran/Placely/src/app/api/cron/process-jobs/route.ts#L13); all other routes use default | **Compatible** (ensure Fluid Compute is enabled in Project Settings) |
| **Function Memory & CPU** | **2 GB RAM / 1 vCPU** max per function; **360 GB-hrs** & **4 CPU-hrs/mo** | Standard Next.js + Prisma + ExcelJS/jsPDF export routes | **Compatible** (monitor CPU-hrs if heavy PDF/XLSX exports spike) |
| **Function Invocations** | **1,000,000 invocations / month** | `proxy.ts` runs on page routes (excludes `_next/static`, `_next/image`, images) + `/api/*` | **Compatible** for campus scale (~hundreds–low thousands of users) |
| **Concurrency** | Fluid Compute multiplexes concurrent requests per instance; no Pro-tier scaling guarantees | `DATABASE_URL` configured for `?pgbouncer=true&connection_limit=1` | **Compatible** (note: in-memory rate-limit & refresh Maps are per-instance) |
| **Request / Response Payload** | **4.5 MB** hard cap on Hobby (20 MiB opt-in requires Pro/Enterprise 4 GB memory) | `/api/rpc` capped at **1 MiB**; `uploadFile()` uses **2-step direct-to-Drive** (`/api/upload/init` -> Drive `PUT` -> `/api/upload/complete`) with 4 MB proxy fallback | **Compatible** (direct upload bypasses 4.5 MB cap; `GET /api/upload` streaming proxy counts against Origin Transfer) |
| **Cron Scheduling** | Legacy Cron: **once per day** (UTC, 1-hr window). Vercel Schedules (Beta): up to **every 15 min** (5,000 runs/mo) | **No cron in `vercel.json`**; offloaded to **Cloudflare Worker** (`workers/placely-worker`) running `*/15 * * * *` | **Compatible** (already offloaded to Cloudflare Workers Free Tier) |
| **Bandwidth / Data Transfer** | **100 GB/mo** Fast Data Transfer; **10 GB/mo** Fast Origin Transfer | Static assets cached; `/api/upload` `GET` streams Drive files through origin | **Watch Origin Transfer** (10 GB/mo limit if many large PDFs/resumes are downloaded via `/api/upload`) |
| **Build Limits** | **45 min** max build; Basic machine (2 vCPU, 8 GB RAM, 64 GB disk); **250 MB** uncompressed function bundle | `npm run build` completes in ~13–34s locally; `.next` total 1.9 GB (includes build cache); `regions: ["bom1"]` (1 region, allowed on Hobby) | **Compatible** |
| **Deployment Limits** | **100 deployments / day**; **1 concurrent build**; **200 projects** | Standard Git-triggered deployments | **Compatible** |
| **Runtime Compatibility** | Node.js runtime (`nodejs`) & Edge runtime; Next.js `proxy.ts` supported | All API routes explicitly export `runtime = "nodejs"` (compatible with `prisma`, `googleapis`, `node:crypto`) | **Compatible** |
| **Background Execution** | Unawaited promises freeze after response; `after()` / `waitUntil()` supported up to function `maxDuration` | `triggerAsyncWorkerWakeup()` in [queue-service.ts](file:///home/luckycelestial/Pavithran/Placely/src/infrastructure/queue/queue-service.ts#L130) uses Next.js `after()` with direct-fetch fallback + 15-min Worker cron | **Compatible** (Fixed) |
| **Environment Variables** | **64 KB total** per deployment across all env vars | ~20 env vars including `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` (~1.7 KB) — well under 64 KB | **Compatible** |
| **Custom Domains** | Up to **50 custom domains** per project (bring your own domain via DNS A/CNAME) | Supported natively via Vercel DNS | **Compatible** |

---

## 3. Features Requiring Attention & Free-Tier Alternatives

### 1. Background Queue Wakeup (`triggerAsyncWorkerWakeup`) — **[FIXED]**
- **Resolution:** [queue-service.ts](file:///home/luckycelestial/Pavithran/Placely/src/infrastructure/queue/queue-service.ts#L130-L161) now schedules the wakeup `fetch` with Next.js `after()` (supported in Next.js 16.4.6 and Vercel Fluid Compute / Serverless runtimes), with a `try/catch` direct-fetch fallback when called outside a request scope (e.g., CLI/tests). The 15-minute Cloudflare Worker cron (`workers/placely-worker`) remains the durable fallback.

### 2. Distributed Rate Limiting ([rate-limit.ts](file:///home/luckycelestial/Pavithran/Placely/src/shared/security/rate-limit.ts))
- **Issue:** In-memory `Map` buckets reset on cold starts and are not shared across concurrent Vercel function instances.
- **Free Alternative (No Pro Required):**
  - **Cloudflare WAF Rate Limiting** (Free Tier) in front of the custom domain, OR
  - **Upstash Redis** (Free Tier: 10,000–500,000 commands/month depending on plan) using `@upstash/ratelimit` via HTTP REST.

### 3. Document Download Origin Transfer (10 GB/month cap)
- **Issue:** `GET /api/upload?fileId=...` streams files from Google Drive through the Vercel Node.js function, consuming **Fast Origin Transfer** (10 GB/month on Hobby).
- **Free Alternative (No Pro Required):** Keep `/api/upload` for authenticated private documents at campus scale, or generate short-lived signed/proxy URLs via a **Cloudflare Worker** if download volume approaches 10 GB/month.

### 4. Hosting Licensing Note (Non-Technical)
- Vercel's Hobby plan is restricted to **personal, non-commercial projects**. If Placely is operated as an official institutional portal for SECE, review Vercel's Fair Use Policy; if commercial/organizational hosting terms apply, either:
  - Self-host on **Oracle Cloud Infrastructure (OCI) Always Free ARM VM** (already configured in [Caddyfile](file:///home/luckycelestial/Pavithran/Placely/Caddyfile) and [ecosystem.config.cjs](file:///home/luckycelestial/Pavithran/Placely/ecosystem.config.cjs)), or
  - Upgrade to **Vercel Pro** only if institutional compliance/SLA requires managed Vercel hosting.

---

## 4. Official Documentation References

- **Vercel Limits & Pricing Overview:** https://vercel.com/docs/limits
- **Vercel Functions Limitations (Duration, Memory, 4.5 MB Payload, Bundle Size):** https://vercel.com/docs/functions/limitations
- **Vercel Fluid Compute:** https://vercel.com/docs/fluid-compute
- **Vercel Cron Jobs (Hobby Daily Limit & Pro Frequency):** https://vercel.com/docs/cron-jobs
- **Vercel Schedules (Beta):** https://vercel.com/docs/cron-jobs#vercel-schedules
- **Vercel Environment Variables Limits (64 KB):** https://vercel.com/docs/environment-variables
- **Vercel Custom Domains:** https://vercel.com/docs/domains
- **Vercel Fair Use Guidelines (Hobby Non-Commercial):** https://vercel.com/docs/limits/fair-use-guidelines
