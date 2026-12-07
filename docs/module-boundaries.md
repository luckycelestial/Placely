# Module Boundaries & Ownership

Every business module exposes explicit entry points:
- `@/modules/<domain>` (`index.ts`): Client-safe types, UI components, constants, validation schemas, and browser API helpers. Never imports `server-only`, Prisma, or `serverDb`.
- `@/modules/<domain>/server` (`server.ts`): Marked with `import 'server-only'`. Exports application services and server-side policies/types.

## Domain Catalog & Table Ownership

| Module | Client Entry (`index.ts`) | Server Entry (`server.ts`) | Primary Data Ownership |
| :--- | :--- | :--- | :--- |
| `auth` | Dev helpers, client auth session helpers, `TurnstileWidget`, `DevDock` | `resolveApiUser`, `RPC_ACTION_POLICIES`, `user-repo` | `users` (auth lookups), session validation |
| `administration` | Settings API wrappers, `DEFAULT_CUSTOM_GROUPS`, `CohortSelector`, groups UI | `getSystemSettings`, `updateSettingByKey`, `logAudit`, `getAdminTasks`, `getInfrastructureMetrics` | `settings`, `audit_logs`, infra quota queries |
| `students` | Types, `uploadAvatarClient`, coding mock utils, profile & student admin UI | `fetchStudents`, `createStudent`, `updateStudentProfile`, `bulkCreateStudents`, `getStudentProjects`, sheet sync | `students`, `student_profiles`, `student_academics`, `student_projects` |
| `documents` | `DocumentRecord`, status helpers, admin review modal & filters | `getStudentDocumentsOverview`, `adminBroadcastDocumentRequest`, `reviewStudentDocument` | `student_documents` |
| `eligibility` | `evaluateStudentEligibility`, `resolveDriveState`, filter types | `generateDriveEligibilityShortlist`, `autoShortlistDriveApplicants` | Reads `students`, `job_drives`; delegates stage moves to `state-engine` |
| `placements` | `DriveInput`, `FormQuestion`, `validatePlacementFormResponses`, drive/company/template dialogs & student cards | `getDrives`, `createDrive`, `deleteDrive`, `getCompanies`, `createCompany`, `deleteCompany`, `reviewDriveApproval`, templates | `companies`, `job_drives`, `drive_templates` |
| `state-engine` | `Stage`, canonical types, `resolveCanonicalStatus`, `validateTransition`, `canTransition` | `transitionApplication`, `bulkTransitionApplications`, `recalculateStudentPlacementStatus`, `safeRemoveDriveStage` | Coordinates atomic state updates on `applications`, `application_timeline`, `offers`, `students.placement_status` |
| `applications` | ATS & Student Progress types and UI components (`AtsColumn`, `PlacementStreamsTab`, `PipelineCard`, modals) | `applyToDrive`, `applyToDriveWithForm`, `getApplications`, `getOffers`, `acceptOffer`, `reviewOfferApproval`, `getPendingApprovals` | `applications`, `offers` (state changes delegated through `state-engine`) |
| `communications` | `isStudentInAudience`, `formatAudienceDisplay`, notice/event/RSVP dialogs, `NotificationInbox` | `getNotices`, `createNotice`, `getEvents`, `getNoticeRsvps`, `getRecentActivity`, `scanAndQueueDeadlineReminders` | `notices`, `events`, `notice_rsvps` |
| `analytics` | Analytics types, palettes, `getClientCrossAnalytics`, `LeaderboardView`, report tabs & drilldown UI | `getDashboardStats`, `getReportStats`, `getTrendData`, `getCrossAnalytics`, `getLeaderboardData`, PDF report builders | Read-only aggregations across placement tables |

## Automated Enforcement (`eslint.config.mjs`)

ESLint enforces architectural boundaries at build/lint time via `no-restricted-imports`:

1. **Zero legacy imports (`src/**/*.{ts,tsx}`)**: Blocks `@/services/*`, `@/server/services/*`, `@/lib/*`, and `@/components/*`.
2. **Shared isolation (`src/shared/**/*.{ts,tsx}`)**: Forbids importing `@/modules/*`, `@/infrastructure/*`, `@/server/*`, `@/app/*`.
3. **Infrastructure isolation (`src/infrastructure/**/*.{ts,tsx}`)**: Forbids importing `@/modules/*`, `@/server/*`, `@/app/*`.
4. **Module encapsulation (`src/modules/**/*.{ts,tsx}`)**:
   - Forbids importing `@/app/*`.
   - Forbids deep cross-module imports into `@/modules/*/(repositories|services|policies|schemas|hooks|components|types)/*`; cross-module callers must import from `@/modules/<domain>` or `@/modules/<domain>/server`.
5. **UI/Client server-safety (`src/app/**/*.tsx`, `src/shared/components/**/*.{ts,tsx}`)**: Forbids importing `prisma`, `server-db`, `infrastructure/(storage|queue|integrations)`, `@/modules/*/server`, `@/modules/*/repositories/*`, `@/modules/*/services/*`, or `@/server/*`.
