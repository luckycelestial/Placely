# Placely — Google Forms-Like Student Form Builder Implementation

## 1. Reference Repository & License
- **Reference Repository:** `https://github.com/pedroestevaodev/form-builder-nextjs` (Author: Pedro Estevão)
- **License:** MIT License (preserved in code comments on adapted registry patterns in `src/modules/forms/components/question-registry.ts`).

### Reuse Assessment
| Reference Component | Decision | Rationale |
| :--- | :--- | :--- |
| `FormElements` registry pattern (`components/FormElements/index.tsx`, `types/components.ts`) | **Adapt** | Adapted into `src/modules/forms/components/question-registry.ts` and `FormRenderer.tsx` for Placely's 9 question types and Tailwind tokens. |
| Drag-and-drop (`@dnd-kit/core`) | **Reimplement** | Reimplemented with native HTML5 Drag-and-Drop + accessible Up/Down reorder buttons in `FormBuilderClient.tsx` to avoid adding new dependencies. |
| Auth & Middleware (`@clerk/nextjs`) | **Do Not Reuse** | Placely uses Supabase Auth (`resolveRequestAuth`, `isPrivilegedStaffRole`) and layout-level RBAC. |
| Database Schema (`Form` / `FormSubmissions` `String` content) | **Reimplement** | Reimplemented with Prisma `PlacementForm` & `FormResponse`, JSONB columns, `UNIQUE(form_id, student_id)`, and PostgreSQL RLS. |
| UI Primitives (`shadcn/ui` Radix wrappers, `react-confetti`) | **Do Not Reuse** | Built directly on Placely's `globals.css` design tokens (`.app-card`, `.btn-primary`, `sonner` toasts, custom modals). |

---

## 2. Architecture & Database Changes

### Database Models (`prisma/schema.prisma`)
- **`PlacementForm` (`placement_forms`):**
  - `id`, `title`, `description`, `status` (`DRAFT | PUBLISHED | CLOSED`, DB `CHECK` constraint)
  - `schema_version`, `questions` (`JSONB`), `published_questions` (`JSONB` frozen snapshot)
  - `target_type` (`ALL | TARGETED`, DB `CHECK` constraint), `target_departments` (`JSONB`), `target_years` (`JSONB`), `target_student_ids` (`JSONB`)
  - `allow_view_own_response`, `deadline`, `created_by_user_id`, `published_at`, `closed_at`, `created_at`, `updated_at`, `deleted_at`
- **`FormResponse` (`form_responses`):**
  - `id`, `form_id`, `student_id`, `schema_version`, `answers` (`JSONB`), `submitted_at`, `created_at`, `updated_at`
  - **Database-level uniqueness:** `UNIQUE ("form_id", "student_id")` prevents duplicate submissions even under concurrent requests.
- **Migration & RLS:** `prisma/migrations/20261211200000_student_forms_builder/migration.sql` enables RLS on both tables, revokes `anon` access, and grants `admin_*_all`, `student_read_published_forms`, `student_select_own_form_responses`, and `student_insert_own_form_responses`.

### Publishing & Versioning Behaviour
- **`DRAFT`:** Questions, title, description, targeting, and deadline can be edited freely. Hidden from students.
- **`PUBLISHED`:** `publishForm()` snapshots `questions` into `published_questions` and increments `schema_version` on re-publish. Students only see and submit against `published_questions`, and structural `questions` edits are blocked (`409 Conflict`) while `PUBLISHED` or `CLOSED`. Staff must explicitly **Unpublish** or **Duplicate** to edit questions, protecting existing submissions from silent invalidation.
- **`CLOSED`:** Blocks new student submissions (`409 Conflict`); staff can explicitly **Reopen** back to `PUBLISHED`.

---

## 3. Form Schema & Supported Question Types

Defined in `src/modules/forms/schemas/form-schema.ts`:
- **Supported Types:** `SHORT_TEXT`, `LONG_TEXT`, `RADIO`, `CHECKBOX`, `DROPDOWN`, `NUMBER`, `EMAIL`, `PHONE`, `DATE`.
- **Per-Question Configuration:** `id`, `type`, `title`, `description`, `placeholder`, `required`, `options` (required for choice types), and `validation` (`minLength`, `maxLength`, `minValue`, `maxValue`).
- **Server-Side Validation (`validateFormAnswers`):** Rejects non-object payloads, unknown question IDs, missing required answers, invalid email/phone/date/number formats, out-of-range numbers/lengths, and invalid choice options.

---

## 4. Authorization & Security Rules
- **Staff/Admin Endpoints:** All form creation, updates, lifecycle actions (`publish`, `unpublish`, `close`, `reopen`, `duplicate`), deletion, response listing, and exports require `isPrivilegedStaffRole(authUser.role)` (`admin` / `staff`).
- **Student Endpoints:** `studentId` is derived strictly from `authUser.studentId` in the verified session (never client-supplied). Student submissions also enforce `assertRequiredStudentConsent(authUser.id)` and `isStudentEligibleForForm()`.
- **Rate Limiting & Audit Logging:** All endpoints enforce IP rate limits (`src/app/api/forms/_auth.ts`) and record `FORM_CREATED`, `FORM_UPDATED`, `FORM_PUBLISHED`, `FORM_UNPUBLISHED`, `FORM_CLOSED`, `FORM_REOPENED`, `FORM_DUPLICATED`, `FORM_DELETED`, `FORM_RESPONSE_SUBMITTED`, and `FORM_RESPONSES_EXPORTED` in `public.audit_logs`.
- **Spreadsheet Export Safety:** `/api/forms/[id]/export` neutralizes formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`) and streams DB rows in 500-row cursor batches.

---

## 5. API Endpoints & UI Routes

### API Routes
- `GET /api/forms` — List forms (staff: all with counts; student: eligible published/closed forms + submission status)
- `POST /api/forms` — Create draft form (staff)
- `GET /api/forms/[id]` — Get form detail (staff: full draft/published; student: published schema + own response if permitted)
- `PATCH /api/forms/[id]` — Update form (staff; questions locked when non-draft)
- `DELETE /api/forms/[id]` — Soft-delete form (staff)
- `POST /api/forms/[id]/action` — `publish | unpublish | close | reopen | duplicate` (staff)
- `GET /api/forms/[id]/responses` — Paginated, filterable responses (staff)
- `POST /api/forms/[id]/responses` — Submit student response (student, transactional + `P2002` guard)
- `GET /api/forms/[id]/responses/[responseId]` — Single response detail (staff)
- `GET /api/forms/[id]/export?format=xlsx|csv` — Filtered Excel/CSV export (staff)

### UI Routes
- **Staff:** `/admin/forms`, `/admin/forms/new`, `/admin/forms/[id]/edit`, `/admin/forms/[id]/responses`
- **Student:** `/forms`, `/forms/[id]` (with redirects from `/student/forms` and `/student/forms/[id]`)

---

## 6. Known Limitations & Future Enhancements
- **File Upload Question Type (Deferred):** Placely's `/api/upload` and `verifyFileAccessAndOwnership` strictly limit Drive file access to `student_documents`, `users.avatar_url`, and `student_profiles.resume_url`. File upload questions were deferred to avoid modifying core document-center ownership rules in this release.
- **Conditional Branching (Deferred):** Not included in MVP; can be added later via optional `visibilityRule` predicates on `FormQuestion`.
- **Multi-Response Mode:** Currently enforced as one response per student per form (`UNIQUE(form_id, student_id)`).
