# Placely API & RPC Documentation

Placely exposes two API surfaces under `src/app/api/`:
1. **Unified RPC Gateway (`POST /api/rpc`)** for typed application actions.
2. **Specialized HTTP Endpoints (`/api/*`)** for session cookies, health probes, Google Drive uploads, LeetCode stats sync, webhooks, and cron job execution.

---

## 1. Authentication & Standardized Errors

### Authentication
Browser requests authenticate via `HttpOnly`, `SameSite=lax` cookies (`placely-access-token` and `placely-refresh-token`) managed by `/api/auth/session` and refreshed automatically in `src/proxy.ts` and API routes. Programmatic/test callers may also send:
```http
Authorization: Bearer <supabase_access_token>
```

### Error Format (`src/shared/errors/api-error.ts`)
```json
{
  "success": false,
  "error": "Human-readable message",
  "code": "MACHINE_ERROR_CODE"
}
```
- `400`: Validation failure or malformed JSON (`INVALID_JSON`)
- `401`: Unauthenticated or expired/revoked session (`UNAUTHENTICATED`)
- `403`: Insufficient role, ownership violation, unregistered RPC action, or Turnstile failure (`FORBIDDEN`)
- `404`: Missing resource (`NOT_FOUND`)
- `409`: Unique constraint or concurrent state conflict (`CONFLICT`, `ALREADY_APPLIED`)
- `429`: Rate limit exceeded (includes `Retry-After` header)
- `500`: Unexpected server error (returns generic `"Internal server error."` without internal details)

---

## 2. HTTP Endpoints

| Route | Methods | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `/api/health/live` | `GET` | Public | Lightweight process liveness (`200 OK`, no DB check) |
| `/api/health/ready` | `GET` | Public | Readiness check (`SELECT 1` with 2.5s timeout -> `200` or `503`) |
| `/api/health` | `GET` | Public | Alias for `/api/health/ready` |
| `/api/auth/session` | `GET`, `POST`, `DELETE` | Public / Session | Resolves session profile, sets `HttpOnly` access+refresh cookies, or revokes session |
| `/api/rpc` | `POST` | Per-action policy | Central allowlisted RPC dispatcher |
| `/api/leetcode-graphql` | `POST` | Authenticated | Rate-limited, fixed-query proxy to `https://leetcode.com/graphql` |
| `/api/upload` | `GET`, `POST`, `DELETE` | Authenticated + Ownership | Google Drive file upload, authenticated download stream, and deletion |
| `/api/students` | `GET` | `staff` / `admin` | Bounded student directory listing (`limit <= 100`) |
| `/api/turnstile/verify` | `POST` | Public (rate-limited) | Cloudflare Turnstile token verification |
| `/api/sheet-sync` | `POST` | `x-api-key` | Constant-time authenticated Google Sheet batch sync (`1..500` records) |
| `/api/cron/process-jobs` | `GET`, `POST` | `Bearer <QUEUE_SECRET_KEY>` | Constant-time authenticated background job cycle trigger |

---

## 3. Unified RPC Gateway (`POST /api/rpc`)

### Request Envelope
```json
{
  "action": "getDrives",
  "args": [{ "status": "active" }],
  "turnstileToken": "optional-turnstile-token"
}
```

### Authoritative Action & Schema Sources
To avoid documentation drift, all RPC authorization policies and runtime Zod input schemas are defined directly in:
- **Authorization & Ownership Policies**: [src/modules/auth/policies/rpc-policies.ts](file:///home/luckycelestial/Pavithran/Placely/src/modules/auth/policies/rpc-policies.ts) (`buildActionPolicies`)
- **Input Validation Schemas**: [src/modules/auth/policies/rpc-schemas.ts](file:///home/luckycelestial/Pavithran/Placely/src/modules/auth/policies/rpc-schemas.ts) (`RPC_ARG_SCHEMAS`)
- **Service Surface**: [src/server/index.ts](file:///home/luckycelestial/Pavithran/Placely/src/server/index.ts) (`serverServices`)

Every registered action in `ACTION_POLICIES` is required to have a matching Zod schema in `RPC_ARG_SCHEMAS` (enforced both at runtime by failing closed and by `tests/api-rpc-hardening.test.ts`).
