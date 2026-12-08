# Placely API Documentation

Placely uses a **modular monolith** architecture with two API surfaces under `src/app/api/`:
1. **Unified RPC Gateway (`POST /api/rpc`)** for application JSON operations.
2. **Specialized HTTP Endpoints (`/api/*`)** for file uploads, session resolution, external webhooks, bot checks, and cron triggers.

---

## 1. Authentication & Standard Error Format

### Authentication
Browser requests authenticate automatically via an **`HttpOnly`, `SameSite=Lax` cookie** (`placely-access-token`) set by `POST /api/auth/session` and cleared by `DELETE /api/auth/session`.
Programmatic or test callers can also pass a Supabase Bearer JWT in the `Authorization` header:
```http
Authorization: Bearer <supabase_access_token>
```
On the client, `src/shared/api-client/index.ts` (`apiCall`, `apiCallProtected`, `authenticatedFetch`) sends `credentials: "same-origin"` automatically without storing JWTs in `localStorage`.

### Standardized Error Responses
All API routes share `handleApiError` (`src/shared/errors/api-error.ts`), returning JSON with an HTTP status code:
```json
{
  "success": false,
  "error": "Human-readable error message",
  "code": "OPTIONAL_ERROR_CODE"
}
```
Common status codes:
- `400` — Invalid input or malformed JSON
- `401` — Missing or invalid Bearer JWT
- `403` — Insufficient role, failed ownership check, unregistered RPC action, or failed Turnstile verification
- `404` — Record or action not found
- `409` — Unique constraint conflict
- `413` / `415` — File upload exceeds size limit or disallowed MIME type
- `500` — Unexpected server error

---

## 2. Standalone HTTP Endpoints

### `GET /api/auth/session` | `POST /api/auth/session` | `DELETE /api/auth/session`
Resolves the caller's verified identity, role, and `studentId`, or manages the `HttpOnly` session cookie.
- **`GET`** (Bearer JWT or `HttpOnly` cookie): Returns `{ "authenticated": true, "userId": "uuid", "email": "user@college.edu", "role": "student", "studentId": "uuid" }` (or `401`).
- **`POST`**: Verifies `{ "access_token": "..." }` and sets the `HttpOnly` `placely-access-token` cookie on the response.
- **`DELETE`**: Clears the `HttpOnly` `placely-access-token` cookie on sign-out.

### `GET /api/students?limit=30`
Lists a lightweight student directory (capped at `100`).
- **Auth**: Bearer JWT (`admin` or `staff` only)
- **200 Response**: `{ "success": true, "data": [...] }`

### `POST /api/upload` | `GET /api/upload?key=...` | `DELETE /api/upload?key=...`
Manages private file uploads/downloads in Cloudflare R2.
- **Auth**: Bearer JWT (students are restricted to their own `avatars/`, `resumes/`, and `documents/` keys)
- **`POST` (`multipart/form-data`)**: Fields `file`, `category` (`"avatar" | "resume" | "document"`), optional `identifier`, `docTitle`. Returns `{ "success": true, "url", "key", "filename", "size", "category" }`.
- **`GET`**: Returns a 15-minute presigned download URL `{ "ok": true, "key", "url", "expiresIn": 900 }`.
- **`DELETE`**: Deletes object by `key` and returns `{ "success": true, "key" }`.

### `POST /api/turnstile/verify`
Verifies a Cloudflare Turnstile bot-protection token.
- **Body**: `{ "token": "string", "action": "string" }`
- **200 Response**: `{ "ok": true, "action": "string" }`

### `POST /api/sheet-sync`
Webhook for external Google Sheets / Apps Script student synchronization.
- **Auth**: `x-api-key: <SHEET_SYNC_API_KEY>`
- **Body**: `{ "students": [...] }`
- **200 Response**: `{ "success": true, "count": 10, "message": "...", "data": [...] }`

### `POST /api/cron/process-jobs` (also supports `GET`)
Executes pending background jobs (`runJobProcessingCycle(25)`) from the `background_jobs` table.
- **Auth**: `Authorization: Bearer <QUEUE_SECRET_KEY>`
- **200 Response**: `{ "ok": true, "processedCount": 2, "results": [...] }`

---

## 3. Unified RPC Gateway (`POST /api/rpc`)

### Request & Response Format
```json
// Request
{
  "action": "getDrives",
  "args": [{ "status": "active" }],
  "turnstileToken": "optional-cf-token"
}

// Success Response (200)
{ "success": true, "data": [...] }
```

### Security Pipeline (`src/app/api/rpc/route.ts`)
Every RPC request passes through:
1. **Allowlist Gate** (`src/modules/auth/policies/rpc-policies.ts`) — rejects unregistered actions with `403`.
2. **JWT Authentication** — required unless `role: "public"`.
3. **Role Enforcement** — `public` < `authenticated` < `staff` < `admin`.
4. **Ownership Check** — ensures students only read/modify their own records.
5. **Argument Sanitization** — overrides client-supplied IDs with the verified user's `studentId` / `id`.
6. **Turnstile Verification** — enforced on `applyToDrive`, `applyToDriveWithForm`, and `createStudent`.

### Registered RPC Actions by Role

#### Public (`role: "public"`)
- `getSystemSettings`
- `getSettingByKey` *(key allowlisted for public vs student vs staff)*

#### Authenticated (`role: "authenticated"`)
- **Drives, Companies & Meta**: `getDrives`, `getCompanies`, `getDistinctBatches`, `getDistinctDepartments`, `getTemplates`
- **Communications & Leaderboard**: `getNotices`, `getNoticesAll`, `getEvents`, `getEventsAll`, `getNoticeRsvps`, `getLeaderboardData`, `getRecentActivity`, `logAudit`
- **Eligibility & Applications**: `validatePlacementFormResponses`, `evaluateStudentEligibility`, `applyToDrive` *(Turnstile)*, `applyToDriveWithForm` *(Turnstile)*, `getStudentAppliedDriveIds`, `getStudentApplications`, `getStudentOffers`, `getStudentApplicationStats`, `acceptOffer`, `setOfferJoiningDate` *(all student-scoped via ownership/sanitization)*
- **Student Profile, Projects & Documents**: `getStudentProfile`, `updateStudentProfile`, `uploadAvatar`, `updateProfilePicture`, `getStudentDashboardStats`, `getStudentActivity`, `generateStudentProfilePDF`, `generateStudentReport`, `getStudentProjects`, `createStudentProject`, `updateStudentProject`, `deleteStudentProject`, `getStudentDocuments`, `getStudentDocumentsOverview`, `seedStudentDefaultDocuments`, `createStudentDocumentEntry`, `updateStudentDocumentEntry`, `upsertStudentDocument`, `deleteStudentDocument` *(all owner-scoped)*

#### Staff (`role: "staff"` — includes `admin`)
- **Students**: `getStudents`, `getAllStudents`, `createStudent` *(Turnstile)*, `syncStudentRow`, `updateStudentVerification`, `flagStudent`, `bulkCreateStudents`, `bulkUploadResults`, `getFilteredStudentCount`
- **Drives, Companies & Templates**: `createDrive`, `updateDrive`, `updateDriveStages`, `createCompany`, `updateCompany`, `createTemplate`, `updateTemplate`, `deleteTemplate`, `reviewDriveApproval`
- **Applications & Offers**: `getApplications`, `updateApplicationStage`, `bulkUpdateApplicationStage`, `resetApplicationsStage`, `transitionApplication`, `bulkTransitionApplications`, `recalculateStudentPlacementStatus`, `safeRemoveDriveStage`, `updateApplicationCtc`, `getOffers`, `updateOffer`, `updateOfferStatus`, `updateOfferVerification`, `bulkCreateOffers`, `reviewOfferApproval`
- **Communications**: `createNotice`, `updateNotice`, `deleteNotice`, `toggleNoticePin`, `createEvent`, `updateEvent`, `deleteEvent`
- **Analytics & Documents**: `getDashboardStats`, `getApplicationStats`, `getReportStats`, `getTrendData`, `getDepartmentAnalytics`, `getCompanyAnalytics`, `getYearAnalytics`, `getCrossAnalytics`, `generateSystemReport`, `getPendingApprovals`, `getAdminTasks`, `getAllStudentDocuments`, `updateStudentDocumentVerification`, `getAdminDocumentsOverview`, `adminDeleteDocumentGroup`, `adminBroadcastDocumentRequest`, `adminUpdateDocumentRequest`, `reviewStudentDocument`
- **Eligibility & Reminders**: `generateDriveEligibilityShortlist`, `autoShortlistDriveApplicants`, `scanAndQueueDeadlineReminders`

#### Admin Only (`role: "admin"`)
- `enqueueJob`, `updateSystemSettings`, `updateSettingByKey`, `getInfrastructureMetrics`, `deleteStudent`, `deleteDrive`, `updateAllDriveStages`, `deleteCompany`, `deleteOffer`
