# Placely — Mobile UI/UX Overhaul Audit Report

## 1. Scope & Strict Mobile-Only Rule

All layout and component changes were scoped strictly to mobile viewports (`< 768px` / default classes paired with `sm:` and `md:` desktop overrides, or `md:hidden` mobile cards paired with `hidden md:block` desktop tables). Desktop (`1440px`) and tablet (`>= 768px`) layouts, typography, navigation, and business logic remain unchanged.

---

## 2. Pages & Components Inspected

### Public & Auth
- `/` (`src/app/page.tsx`)
- `/privacy` (`src/app/privacy/page.tsx`)
- `/terms` (`src/app/terms/page.tsx`)
- `/auth/callback` (`src/app/auth/callback/page.tsx`)

### Student Portal
- `/dashboard` (`src/app/(student)/dashboard/page.tsx`)
- `/profile` (`src/app/(student)/profile/page.tsx` + `ProfileHeaderCard.tsx`, `AcademicScoresCard.tsx`, `CareerPreferencesCard.tsx`, `ProfessionalLinksCard.tsx`, `ProfileUiPrimitives.tsx`)
- `/drives` (`src/app/(student)/drives/page.tsx`)
- `/applications`, `/progress`, `/offers` (`src/app/(student)/progress/page.tsx`, `PipelineCard.tsx`, `CodingProfileTab.tsx`, `ProjectsPortfolioTab.tsx`)
- `/leaderboard` (`src/modules/analytics/components/LeaderboardView.tsx`)
- `/documents` (`src/app/(student)/documents/page.tsx`)
- `/forms`, `/forms/[id]`, `/student/forms`, `/student/forms/[id]`
- `/notifications` (`src/app/(student)/notifications/page.tsx`)
- `/settings` (`src/app/(student)/settings/page.tsx`)

### Admin / Staff Portal
- `/admin/dashboard` (`src/app/admin/dashboard/page.tsx`)
- `/admin/students` (`src/app/admin/students/page.tsx` + `StudentTable.tsx`)
- `/admin/drives` (`src/app/admin/drives/page.tsx`)
- `/admin/ats` (`src/app/admin/ats/page.tsx`)
- `/admin/groups` (`src/app/admin/groups/page.tsx` + `GroupTable.tsx`)
- `/admin/notices` (`src/app/admin/notices/page.tsx`)
- `/admin/documents` (`src/app/admin/documents/page.tsx`)
- `/admin/forms`, `/admin/forms/new`, `/admin/forms/[id]/edit`, `/admin/forms/[id]/responses`
- `/admin/leaderboard` (`src/modules/analytics/components/LeaderboardView.tsx`)
- `/admin/reports` (`src/app/admin/reports/page.tsx`)
- `/admin/settings` (`src/app/admin/settings/page.tsx`)

---

## 3. Problems Identified (Before Redesign)

1. **Mobile Scroll Lock**: `globals.css` had `height: 100%; overflow: hidden !important; touch-action: pan-y;` and `app-shell.tsx` used `h-screen overflow-hidden`, locking vertical page scrolling and blocking horizontal touch swipes on mobile.
2. **Header & Account Access**:
   - Notifications dropdown used `right-0 w-[450px]` relative to the bell icon, clipping off the left edge on mobile.
   - Mobile users had no header Account menu to access **Settings** or **Sign Out** when the desktop sidebar was hidden.
3. **Login Page (`/`)**: The dark marketing hero rendered first on mobile, forcing users to scroll past the hero to reach the login card.
4. **Student Pages**:
   - `/progress`, `/applications`, `/offers`: Tab bar (`Placement Streams`, `Coding Profile`, `Projects Portfolio`) overflowed `<main>` (`392px` vs `320px`/`390px`), and header counter card overflowed `320px`.
   - `/drives`, `/documents`, `/settings`: Oversized `text-5xl` headings and `sticky -top-4` bars colliding with mobile header; double horizontal padding (`px-4` inside `AppShell` `p-4`).
   - `/dashboard`, `/profile`, `CodingProfileTab`, `CompletedProblemsView`: Single-column KPI and stat cards created excessive vertical scrolling.
   - `/leaderboard` & `/admin/leaderboard`: `Batch <year>` wrapped and overlapped the right-aligned score badge on narrow screens.
5. **Admin Tables & Kanban**:
   - `/admin/students` (`StudentTable.tsx`): Desktop 7-column table forced horizontal scrolling and 56 clipped targets on mobile.
   - `/admin/groups` (`GroupTable.tsx`): Desktop table forced horizontal scrolling and 32 clipped targets on mobile.
   - `/admin/forms/[id]/responses`: Response table required horizontal scrolling on mobile.
   - `/admin/ats`: Kanban board (`min-w-max`) expanded `<main>` to `497px`–`509px` on mobile.
   - `/admin/drives`: Tab strip (`w-fit`) and header button row overflowed `320px` (`329px`–`371px`).

---

## 4. Components & Pages Redesigned

- **PWA & Local Assets**:
  - `src/app/manifest.ts`, `public/sw.js` (HMR-safe, never caches `/_next/`, `/api/`, `/auth/`), `src/shared/components/pwa-register.tsx`, `next.config.ts`, `public/icons/*`.
  - Self-hosted `Inter` and `Bricolage Grotesque` `.woff2` fonts in `src/app/fonts/` via `next/font/local` in `src/app/layout.tsx`.
- **Shared Navigation & Shell**:
  - `src/app/globals.css`: Replaced `overflow: hidden !important` and `touch-action: pan-y` with `overflow-x: clip` and `min-height: 100dvh`.
  - `src/shared/components/layout/app-shell.tsx`: Natural mobile document scroll (`min-h-dvh`), `overflow-x-clip` + safe-area bottom padding on `<main>`, `w-full min-w-0` inner wrapper, desktop `md:h-dvh md:overflow-hidden` preserved.
  - `src/shared/components/navigation/app-header.tsx`: Compact `h-14 md:h-16` mobile header, fixed full-width mobile notifications popover (`inset-x-3 top-16`), and clickable mobile Account menu (Profile, Settings, Sign Out).
  - `src/shared/components/navigation/mobile-nav.tsx`: Horizontally scrollable bottom bar with `min-h-[48px]` touch targets and `env(safe-area-inset-bottom)` padding.
  - `src/shared/components/ui/ExportDropdown.tsx` & `src/shared/components/ui/stat-card.tsx`: Responsive mobile sizing and `h-full` 2-column alignment.
- **Public & Student**:
  - `src/app/page.tsx`: Login card ordered first on mobile (`order-1 lg:order-2`), compact mobile spacing and `text-3xl sm:text-5xl lg:text-7xl` hero heading.
  - `src/app/(student)/dashboard/page.tsx`, `AcademicScoresCard.tsx`, `CareerPreferencesCard.tsx`, `ProfessionalLinksCard.tsx`, `ProfileUiPrimitives.tsx`, `CodingProfileTab.tsx`, `CompletedProblemsView.tsx`: 2-column mobile stat/score/link/preference grids.
  - `src/app/(student)/progress/page.tsx`, `drives/page.tsx`, `documents/page.tsx`, `settings/page.tsx`: Scrollable tab bars, responsive headings, `md:sticky` filter bars, and `px-0 sm:px-4` containers.
  - `src/modules/analytics/components/LeaderboardView.tsx`: Stacked mobile row layout with non-wrapping `Batch <year>` and scrollable tabs.
  - `src/modules/students/client.ts` & `src/app/(student)/profile/page.tsx`: Client-side avatar resizing/compression (`<= 2MB` JPEG) for mobile camera photos.
- **Admin Tables & Views**:
  - `src/modules/students/components/admin/StudentTable.tsx`: Added `md:hidden` tappable mobile student cards with 40px action buttons; preserved `hidden md:block` desktop table.
  - `src/modules/administration/components/groups/GroupTable.tsx`: Added `md:hidden` mobile group-assignment cards; preserved `hidden md:block` desktop table.
  - `src/app/admin/forms/[id]/responses/page.tsx`: Added `md:hidden` mobile response cards; preserved `hidden md:block` desktop table.
  - `src/app/admin/ats/page.tsx`: Added `w-full max-w-full min-w-0 overflow-x-hidden` container constraints and full-width mobile search/drive dropdowns.
  - `src/app/admin/students/page.tsx` & `src/app/admin/drives/page.tsx`: Added `flex-wrap` on action bars, scrollable tabs, and responsive drive card headers.

---

## 5. Verification Results

- **Playwright Multi-Viewport Audit**:
  - Audited 26 routes across `320px`, `360px`, `375px`, `390px`, `412px`, `430px` (mobile) and `1440px` (desktop).
  - Baseline had **10** overflow failures across `320px`/`390px` (`/applications`, `/progress`, `/offers`, `/admin/students`, `/admin/drives`, `/admin/ats`).
  - Post-fix re-verification confirmed **0** document or `<main>` horizontal overflows across all audited student and admin routes at `320px` and `390px`, and **0** desktop (`1440px`) overflows.
- **Build & Static Checks**:
  - `npx tsc --noEmit` — passed.
  - `npm run lint -- --quiet` — passed.
  - `npm run build` — passed.

---

## 6. Remaining / Environmental Notes

- **Standalone PWA on USB `http://localhost:3000`**: Android Chrome's WebAPK minting server requires a publicly reachable HTTPS origin to install a full standalone WebAPK without the browser URL bar; testing on the Vercel HTTPS deployment (`https://placely-prod.vercel.app`) installs with zero URL bar.
- **Production DB Document Requests**: Clearing `[Document Request]` rows in production Supabase requires running `DELETE FROM notices WHERE title LIKE '[Document Request]%';` in Supabase SQL Editor (or after restarting the session so Supabase MCP attaches).
