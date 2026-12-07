import {
  CanonicalApplicationStatus,
  Stage,
} from '../types';

export const DEFAULT_STAGES: Stage[] = [
  { id: "applied", name: "Applied", color: "bg-slate-500", metaStage: "applied" },
  { id: "shortlisted", name: "Shortlisted", color: "bg-blue-500", metaStage: "screening" },
  { id: "interview1", name: "Tech Round 1", color: "bg-purple-500", metaStage: "interview" },
  { id: "interview2", name: "Tech Round 2", color: "bg-indigo-500", metaStage: "interview" },
  { id: "selection", name: "Selection", color: "bg-emerald-500", metaStage: "offered" },
];

export const GLOBAL_META_STAGES: Stage[] = [
  { id: "applied", name: "Applied", color: "bg-slate-500 animate-fade-in" },
  { id: "screening", name: "Screening", color: "bg-blue-500 animate-fade-in" },
  { id: "interview", name: "Interviews", color: "bg-purple-500 animate-fade-in" },
  { id: "offered", name: "Offered", color: "bg-emerald-500 animate-fade-in" },
  { id: "joined", name: "Joined", color: "bg-indigo-500 animate-fade-in" },
];

/**
 * Parses drive eligibility_rules into an array of Stage configurations.
 */
export function parseDriveStages(driveObj: any): Stage[] {
  if (!driveObj) return [];
  let rules = driveObj.eligibility_rules ?? driveObj.eligibilityRules;
  if (typeof rules === "string") {
    try {
      rules = JSON.parse(rules);
    } catch {
      return [];
    }
  }
  const rulesObj = rules as { stages?: Stage[] } | null | undefined;
  return rulesObj?.stages && Array.isArray(rulesObj.stages) && rulesObj.stages.length > 0
    ? rulesObj.stages
    : [];
}

/**
 * Resolves stages for a drive with fallback to default stages.
 */
export function resolveStagesForDrive(driveObj: { eligibility_rules?: unknown } | null | undefined): Stage[] {
  const parsed = parseDriveStages(driveObj);
  return parsed.length > 0 ? parsed : DEFAULT_STAGES;
}

/**
 * Tokenizes a stage ID or name into alphanumeric lowercase tokens.
 */
function tokenizeStage(stage: string): string[] {
  return stage
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Resolves the Global Meta-Stage ID for an ATS column or candidate.
 * Explicitly respects configured metaStage on the drive stage, avoiding false substring matches.
 */
export function getMetaStageId(stageId: string, driveStages?: Stage[] | null): string {
  if (!stageId) return "applied";
  const idLower = stageId.toLowerCase().trim();

  // 1. If drive stages are provided and an explicit metaStage is mapped, use it
  if (driveStages && driveStages.length > 0) {
    const matchedStage = driveStages.find(
      (s) => s.id.toLowerCase() === idLower || s.name.toLowerCase() === idLower
    );
    if (matchedStage?.metaStage) {
      return matchedStage.metaStage.toLowerCase();
    }
  }

  // 2. Canonical exact ID matches
  if (idLower === "applied" || idLower === "registered") return "applied";
  if (idLower === "screening" || idLower === "shortlisted" || idLower === "shortlist") return "screening";
  if (idLower === "interview" || idLower === "interview1" || idLower === "interview2") return "interview";
  if (idLower === "selection" || idLower === "offered" || idLower === "offer") return "offered";
  if (idLower === "joined" || idLower === "placed") return "joined";
  if (idLower === "rejected" || idLower === "rejected_eligibility" || idLower === "withdrawn") return "rejected";

  // 3. Token-based matching (prevent substring collisions like 'upload' or 'broad' matching 'oa')
  const tokens = tokenizeStage(stageId);

  if (tokens.some((t) => ["reject", "rejected", "eliminated", "dropped", "fail", "failed"].includes(t))) {
    return "rejected";
  }
  if (tokens.some((t) => ["withdraw", "withdrawn"].includes(t))) {
    return "withdrawn";
  }
  if (tokens.some((t) => ["join", "joined", "place", "placed"].includes(t))) {
    return "joined";
  }
  if (tokens.some((t) => ["offer", "offered", "selection", "selected", "accept", "accepted"].includes(t))) {
    return "offered";
  }
  if (tokens.some((t) => ["screen", "screening", "shortlist", "shortlisted", "gd", "aptitude"].includes(t))) {
    return "screening";
  }
  if (tokens.some((t) => ["interview", "tech", "technical", "coding", "oa", "assessment", "round", "eval", "managerial", "hr"].includes(t))) {
    return "interview";
  }
  if (tokens.some((t) => ["apply", "applied", "application"].includes(t))) {
    return "applied";
  }

  return "interview";
}

/**
 * Returns candidate's meta stage, checking drive-specific stage configuration first.
 */
export function getCandidateMetaStage(candidateStage: string, driveStages: Stage[] = []): string {
  const stageObj = driveStages.find((s) => s.id === candidateStage);
  if (stageObj?.metaStage) return stageObj.metaStage;
  return getMetaStageId(candidateStage, driveStages);
}

/**
 * Authoritative Canonical Application Status Resolver.
 * Replaces legacy naive substring checks with drive-configured meta-stage enforcement and token evaluation.
 */
export function resolveCanonicalStatus(
  stageId: string,
  driveStages?: Stage[] | null
): CanonicalApplicationStatus {
  if (!stageId) return 'Applied';
  const idLower = stageId.toLowerCase().trim();

  // 1. Direct configured metaStage check
  if (driveStages && driveStages.length > 0) {
    const matched = driveStages.find(
      (s) => s.id.toLowerCase() === idLower || s.name.toLowerCase() === idLower
    );
    if (matched?.metaStage) {
      const meta = matched.metaStage.toLowerCase();
      if (meta === 'applied') return 'Applied';
      if (meta === 'screening') return 'Shortlisted';
      if (meta === 'interview') return 'In Review';
      if (meta === 'offered') return 'Offered';
      if (meta === 'joined') return 'Joined';
      if (meta === 'rejected') return 'Rejected';
      if (meta === 'withdrawn') return 'Withdrawn';
    }
  }

  // 2. Canonical exact ID matches
  if (idLower === 'applied' || idLower === 'registered') return 'Applied';
  if (idLower === 'shortlisted' || idLower === 'screening') return 'Shortlisted';
  if (idLower === 'interview' || idLower === 'interview1' || idLower === 'interview2' || idLower === 'in_review') return 'In Review';
  if (idLower === 'selection' || idLower === 'selected') return 'Selected';
  if (idLower === 'offered' || idLower === 'offer') return 'Offered';
  if (idLower === 'accepted') return 'Accepted';
  if (idLower === 'joined' || idLower === 'placed') return 'Joined';
  if (idLower === 'rejected' || idLower === 'rejected_eligibility' || idLower === 'eliminated') return 'Rejected';
  if (idLower === 'withdrawn') return 'Withdrawn';

  // 3. Token-based matching
  const tokens = tokenizeStage(stageId);

  if (tokens.some((t) => ['reject', 'rejected', 'eliminated', 'fail'].includes(t))) {
    return 'Rejected';
  }
  if (tokens.some((t) => ['withdraw', 'withdrawn'].includes(t))) {
    return 'Withdrawn';
  }
  if (tokens.some((t) => ['join', 'joined', 'placed'].includes(t))) {
    return 'Joined';
  }
  if (tokens.some((t) => ['accept', 'accepted'].includes(t))) {
    return 'Accepted';
  }
  if (tokens.some((t) => ['offer', 'offered'].includes(t))) {
    return 'Offered';
  }
  if (tokens.some((t) => ['selection', 'selected'].includes(t))) {
    return 'Selected';
  }
  if (tokens.some((t) => ['shortlist', 'shortlisted', 'screen', 'screening', 'gd'].includes(t))) {
    return 'Shortlisted';
  }
  if (tokens.some((t) => ['apply', 'applied'].includes(t))) {
    return 'Applied';
  }

  return 'In Review';
}

/**
 * Backward compatibility alias for legacy callers of resolveStatusFromStage.
 */
export function resolveStatusFromStage(stageId: string, driveStages?: Stage[] | null): string {
  return resolveCanonicalStatus(stageId, driveStages);
}
