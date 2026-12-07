import {
  CanonicalApplicationStatus,
  TransitionActorRole,
} from '../types';

export interface TransitionValidationOptions {
  actorRole?: TransitionActorRole;
  force?: boolean;
  remarks?: string;
}

export interface TransitionValidationResult {
  allowed: boolean;
  reason?: string;
  isRollback?: boolean;
  requiresOfferRevocation?: boolean;
  requiresPlacementStatusRecalculation?: boolean;
}

/**
 * Validates whether a state transition is permitted under Placely's state engine rules.
 */
export function validateTransition(
  fromStatus: CanonicalApplicationStatus,
  toStatus: CanonicalApplicationStatus,
  options: TransitionValidationOptions = {}
): TransitionValidationResult {
  const { actorRole = 'admin', force = false } = options;

  // Idempotent transition to the same status is always safe
  if (fromStatus === toStatus) {
    return {
      allowed: true,
      isRollback: false,
      requiresOfferRevocation: false,
      requiresPlacementStatusRecalculation: false,
    };
  }

  // Force flag allows administrator corrections (e.g. accidental drag-and-drop fix)
  if (force && (actorRole === 'admin' || actorRole === 'staff')) {
    const isRollback =
      ['Offered', 'Accepted', 'Joined'].includes(fromStatus) &&
      !['Offered', 'Accepted', 'Joined'].includes(toStatus);

    return {
      allowed: true,
      isRollback,
      requiresOfferRevocation: isRollback,
      requiresPlacementStatusRecalculation: isRollback,
    };
  }

  // Standard Role Check
  if (actorRole === 'student') {
    // Students can only Withdraw or Accept/Decline offers
    if (toStatus === 'Withdrawn' && ['Applied', 'Shortlisted', 'In Review'].includes(fromStatus)) {
      return { allowed: true };
    }
    if (toStatus === 'Accepted' && fromStatus === 'Offered') {
      return { allowed: true, requiresPlacementStatusRecalculation: true };
    }
    return {
      allowed: false,
      reason: `Students are not authorized to transition an application from '${fromStatus}' to '${toStatus}'.`,
    };
  }

  // Define Standard Forward Transitions
  const standardTransitions: Record<CanonicalApplicationStatus, CanonicalApplicationStatus[]> = {
    Applied: ['Shortlisted', 'In Review', 'Rejected', 'Withdrawn'],
    Shortlisted: ['In Review', 'Selected', 'Offered', 'Rejected', 'Withdrawn', 'Applied'],
    'In Review': ['In Review', 'Selected', 'Offered', 'Rejected', 'Withdrawn', 'Shortlisted'],
    Selected: ['Offered', 'In Review', 'Rejected', 'Withdrawn'],
    Offered: ['Accepted', 'Joined', 'In Review', 'Rejected', 'Withdrawn'],
    Accepted: ['Joined', 'Offered', 'Rejected', 'Withdrawn'],
    Joined: ['Accepted', 'Rejected'],
    Rejected: ['Applied', 'Shortlisted', 'In Review'], // Reopening permitted for staff
    Withdrawn: ['Applied', 'Shortlisted', 'In Review'], // Reopening permitted for staff
  };

  const allowedNext = standardTransitions[fromStatus] || [];
  if (!allowedNext.includes(toStatus)) {
    return {
      allowed: false,
      reason: `Transition from '${fromStatus}' to '${toStatus}' is invalid. Allowed targets: ${allowedNext.join(', ')}.`,
    };
  }

  // Detect Rollbacks and Side-Effect triggers
  const wasPlacedOrOffered = ['Offered', 'Accepted', 'Joined'].includes(fromStatus);
  const isNoLongerOffered = ['Applied', 'Shortlisted', 'In Review', 'Rejected', 'Withdrawn'].includes(toStatus);
  const requiresOfferRevocation = wasPlacedOrOffered && isNoLongerOffered;

  return {
    allowed: true,
    isRollback: requiresOfferRevocation,
    requiresOfferRevocation,
    requiresPlacementStatusRecalculation: requiresOfferRevocation || toStatus === 'Accepted' || toStatus === 'Joined',
  };
}

/**
 * Pure boolean helper for UI transition guard checks.
 */
export function canTransition(
  fromStatus: CanonicalApplicationStatus,
  toStatus: CanonicalApplicationStatus,
  actorRole: TransitionActorRole = 'admin',
  force: boolean = false
): boolean {
  return validateTransition(fromStatus, toStatus, { actorRole, force }).allowed;
}
