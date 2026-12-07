import 'server-only';

export type {
  DriveEligibilityRules,
  StudentEligibilitySubject,
  EligibilityEvaluationResult,
} from './types';

export { evaluateStudentEligibility } from './services/evaluator';
export {
  generateDriveEligibilityShortlist,
  autoShortlistDriveApplicants,
} from './services/shortlist-service';
