import 'server-only';

export type {
  CanonicalApplicationStatus,
  CanonicalStudentPlacementStatus,
  CanonicalOfferStatus,
  CanonicalOfferAcceptance,
  CanonicalOfferJoining,
  Stage,
  TransitionActorRole,
  TransitionSource,
  TransitionRequest,
  TransitionResult,
  BulkTransitionRequest,
  BulkTransitionResult,
} from './types';

export {
  DEFAULT_STAGES,
  GLOBAL_META_STAGES,
  parseDriveStages,
  resolveStagesForDrive,
  getMetaStageId,
  getCandidateMetaStage,
  resolveCanonicalStatus,
  resolveStatusFromStage,
} from './domain/stage-resolver';

export {
  validateTransition,
  canTransition,
  type TransitionValidationOptions,
  type TransitionValidationResult,
} from './domain/transition-rules';

export {
  parseNumericCtc,
  recalculateStudentPlacementStatus,
  transitionApplication,
  bulkTransitionApplications,
  safeRemoveDriveStage,
} from './services/transition-engine';
