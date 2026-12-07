import 'server-only';

export type {
  Application,
  ApplicationFilterOptions,
  BulkOfferInput,
  TimelineEvent,
  OfferDetails,
  ApplicationProgress,
  DateModalData,
} from './types';

export {
  resolveCanonicalStatus as resolveStatusFromStage,
  transitionApplication,
  bulkTransitionApplications,
  recalculateStudentPlacementStatus,
  safeRemoveDriveStage,
} from '@/modules/state-engine/server';

export {
  getApplications,
  getStudentApplications,
  getStudentAppliedDriveIds,
  applyToDrive,
  applyToDriveWithForm,
  updateApplicationStage,
  bulkUpdateApplicationStage,
  resetApplicationsStage,
  updateApplicationCtc,
  getStudentApplicationStats,
} from './services/application-service';

export {
  getOffers,
  deleteOffer,
  updateOffer,
  updateOfferStatus,
  updateOfferVerification,
  bulkCreateOffers,
  getStudentOffers,
  acceptOffer,
  setOfferJoiningDate,
  getPendingApprovals,
  reviewOfferApproval,
} from './services/offer-service';
