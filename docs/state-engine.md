# Placement State Engine (`src/modules/state-engine`)

The Placement State Engine is the single source of truth for application workflow state, offer lifecycle side effects, and derived student placement status.

## Canonical States

- **Application Status (`CanonicalApplicationStatus`)**:
  `'Applied' | 'Shortlisted' | 'In Review' | 'Selected' | 'Offered' | 'Accepted' | 'Joined' | 'Rejected' | 'Withdrawn'`
- **Student Placement Status (`CanonicalStudentPlacementStatus`)**:
  `'unplaced' | 'applied' | 'placed' | 'opted_out'`
- **Offer Statuses**:
  - `CanonicalOfferStatus`: `'issued' | 'offered' | 'accepted' | 'declined' | 'revoked'`
  - `CanonicalOfferAcceptance`: `'pending' | 'accepted' | 'declined'`
  - `CanonicalOfferJoining`: `'pending' | 'confirmed' | 'joined' | 'deferred'`

## Architecture & Purity Separation

1. **Stage Resolution (`domain/stage-resolver.ts`)**:
   - Maps custom drive `stages` (including explicit `metaStage`) and token-normalized stage identifiers cleanly to canonical statuses without substring false-positives.
2. **Transition Validation (`domain/transition-rules.ts`)**:
   - Pure, deterministic `validateTransition(fromStatus, toStatus, { actorRole, force })`.
   - Students (`actorRole === 'student'`) may only:
     - Withdraw from `'Applied' | 'Shortlisted' | 'In Review'` -> `'Withdrawn'`
     - Accept an `'Offered'` offer -> `'Accepted'`
   - Staff/Admin transitions follow the directed workflow graph; `force: true` (admin/staff only) permits administrative rollbacks while still flagging `requiresOfferRevocation` and `requiresPlacementStatusRecalculation`.
3. **Atomic Persistence & Side Effects (`services/transition-engine.ts`)**:
   - `transitionApplication(req)` executes inside a single `prisma.$transaction`:
     - Reads the current `Application` + `JobDrive` inside the transaction (preventing TOCTOU race conditions).
     - Checks `expectedCurrentStage` (throwing a `Concurrent update conflict` error on stale writes).
     - Short-circuits idempotently when `fromStage === targetStageId && fromStatus === toStatus` (`unchanged: true`, skipping duplicate `ApplicationTimeline` / notification rows).
     - Enforces active `PlacementPolicy` (`maxOffersAllowed`, `upgradePolicyCtcMultiplier`) when transitioning to `'Accepted'` unless `force: true`.
     - Updates `applications`, inserts an immutable `application_timeline` audit row, creates/updates/revokes `offers`, recalculates `students.placement_status`, and creates student notifications when status changes.
   - `recalculateStudentPlacementStatus(studentId, tx?)` derives `placed` solely from accepted non-revoked offers or `'Joined'` applications, `applied` from active in-flight applications, or `unplaced` otherwise.
   - `safeRemoveDriveStage(...)` migrates applications off a removed custom stage via `bulkTransitionApplications` so no candidate is orphaned.

## Bypass Paths Eliminated

- `applyToDrive` and `applyToDriveWithForm` now create the `Application`, initial `ApplicationTimeline` row, and recalculate `placementStatus` atomically in Prisma `$transaction`.
- `acceptOffer` now transitions the application via `transitionApplication(..., { targetStageId: 'accepted', actorRole: 'student' })`, enforcing `PlacementPolicy` and writing audit history.
- `autoShortlistDriveApplicants` routes via `bulkTransitionApplications` (`source: 'automation'`).
- `bulkCreateOffers` and `reviewOfferApproval` recalculate `students.placement_status` via `recalculateStudentPlacementStatus` and use canonical `Offer` statuses (`accepted`/`declined`/`revoked`).
