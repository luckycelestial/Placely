export {
  DEFAULT_STAGES,
  GLOBAL_META_STAGES,
  parseDriveStages,
  resolveStagesForDrive,
  getMetaStageId,
  getCandidateMetaStage,
  type Stage,
  type CanonicalApplicationStatus,
  type CanonicalStudentPlacementStatus,
  type CanonicalOfferStatus,
  type CanonicalOfferAcceptance,
  type CanonicalOfferJoining,
} from '@/modules/state-engine';

export interface Application {
  id: string;
  driveId?: string;
  name: string;
  regNo: string;
  rollNo: string;
  dept: string;
  batch: string;
  company: string;
  role: string;
  stage: string;
  ctc: string;
  updated: string;
  avatar: string;
}

export interface TimelineEvent {
  id: string;
  title: string;
  date: string;
  status: 'Completed' | 'In Progress' | 'Upcoming' | 'Current' | 'Skipped' | 'Rejected';
  description?: string;
}

export interface OfferDetails {
  status: 'Offered' | 'Accepted' | 'Joined';
  type: 'Internship' | 'Full Time' | 'PPO';
  ctc: string;
  offerDate: string;
  joiningDate: string;
  dbJoiningDate?: string;
  description: string;
  actionsRequired: string[];
  companyId?: string;
}

export interface ApplicationProgress {
  id: string;
  company: string;
  role: string;
  overallStatus:
    | 'Active'
    | 'In Progress'
    | 'Shortlisted'
    | 'Offered'
    | 'Placed'
    | 'Not Selected'
    | 'Accepted'
    | 'Joined'
    | 'Applied'
    | 'Withdrawn';
  currentStage: string;
  completion: number;
  location: string;
  ctc: string;
  events: TimelineEvent[];
  offer?: OfferDetails;
  driveId: string;
}

export interface DateModalData {
  appId: string;
  driveId: string;
  companyId: string;
  roleTitle: string;
  packageCtc: string;
  currentDate?: string;
}

export interface ApplicationFilterOptions {
  driveId?: string;
  batch?: string;
  department?: string;
  startDate?: string;
  endDate?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface BulkOfferInput {
  regNo?: string;
  company?: string;
  driveTitle?: string;
  role?: string;
  ctc?: string | number;
  package?: string | number;
  outcome?: string;
  status?: string;
  verification?: string;
  joiningDate?: string;
  mismatchFlag?: boolean;
}
