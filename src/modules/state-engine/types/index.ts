/**
 * Canonical state definitions and models for Placely's Placement State Engine.
 */

export type CanonicalApplicationStatus =
  | 'Applied'
  | 'Shortlisted'
  | 'In Review'
  | 'Selected'
  | 'Offered'
  | 'Accepted'
  | 'Joined'
  | 'Rejected'
  | 'Withdrawn';

export type CanonicalStudentPlacementStatus =
  | 'unplaced'
  | 'applied'
  | 'placed'
  | 'opted_out';

export type CanonicalOfferStatus =
  | 'issued'
  | 'offered'
  | 'accepted'
  | 'declined'
  | 'revoked';

export type CanonicalOfferAcceptance =
  | 'pending'
  | 'accepted'
  | 'declined';

export type CanonicalOfferJoining =
  | 'pending'
  | 'confirmed'
  | 'joined'
  | 'deferred';

export interface Stage {
  id: string;
  name: string;
  color: string;
  metaStage?: string;
}

export type TransitionActorRole = 'admin' | 'staff' | 'student' | 'system';

export type TransitionSource = 'manual' | 'bulk' | 'automation' | 'api';

export interface TransitionRequest {
  applicationId: string;
  targetStageId: string;
  expectedCurrentStage?: string;
  actorId?: string;
  actorRole?: TransitionActorRole;
  remarks?: string;
  source?: TransitionSource;
  force?: boolean;
}

export interface TransitionResult {
  success: boolean;
  unchanged?: boolean;
  applicationId: string;
  fromStage: string;
  toStage: string;
  fromStatus: CanonicalApplicationStatus;
  toStatus: CanonicalApplicationStatus;
  studentPlacementStatus?: CanonicalStudentPlacementStatus;
  offerCreated?: boolean;
  offerRevoked?: boolean;
  error?: string;
}

export interface BulkTransitionRequest {
  applicationIds: string[];
  targetStageId: string;
  actorId?: string;
  actorRole?: TransitionActorRole;
  remarks?: string;
  source?: TransitionSource;
  force?: boolean;
}

export interface BulkTransitionResult {
  success: boolean;
  totalRequested: number;
  successCount: number;
  failureCount: number;
  results: TransitionResult[];
  errors: Array<{ applicationId: string; error: string }>;
}
