// ---------- Shared types and utilities for the ATS board ----------

export type { Stage } from "@/lib/state-engine/types";
export {
  DEFAULT_STAGES,
  GLOBAL_META_STAGES,
  getMetaStageId,
  getCandidateMetaStage,
  parseDriveStages,
  resolveStagesForDrive,
} from "@/lib/state-engine/stage-resolver";

export interface Application {
  id: string;
  name: string;
  regNo: string;
  rollNo?: string;
  company: string;
  role: string;
  stage: string;
  updated: string;
  avatar: string;
  dept: string;
  batch: string;
  ctc?: string;
}
