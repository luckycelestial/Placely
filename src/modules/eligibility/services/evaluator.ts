import type {
  Drive,
  DriveEligibilityRules,
  EligibilityEvaluationResult,
  ResolvedState,
  StudentEligibilitySubject,
  StudentInfo,
} from '../types';

/**
 * Pure, canonical eligibility evaluator supporting both camelCase and legacy snake_case rule schemas.
 */
export function evaluateStudentEligibility(
  student: StudentEligibilitySubject,
  criteria: DriveEligibilityRules
): EligibilityEvaluationResult {
  const reasons: string[] = [];

  // 1. Placement Lock check (unless explicitly bypassed)
  const bypassList = criteria.bypass_placement_lock_students || [];
  const isBypassed =
    (student.register_number && bypassList.includes(student.register_number)) ||
    (student.id && bypassList.includes(student.id));

  if (student.isPlacementLocked && !isBypassed) {
    reasons.push('Placement Lock is Active — already offered a position');
  }

  // 2. Minimum CGPA
  const minCgpa = criteria.minCgpa ?? criteria.min_cgpa;
  const studentCgpa =
    student.cgpa !== null && student.cgpa !== undefined ? Number(student.cgpa) : 0;
  if (minCgpa !== undefined && minCgpa > 0 && (Number.isNaN(studentCgpa) || studentCgpa < minCgpa)) {
    reasons.push(`CGPA ${Number.isNaN(studentCgpa) ? 'N/A' : studentCgpa} is below minimum requirement of ${minCgpa}`);
  }

  // 3. Allowed Departments
  const allowedDepts = criteria.allowedDepartments ?? criteria.branches;
  if (allowedDepts && allowedDepts.length > 0) {
    const dept = (student.department ?? student.branch)?.toUpperCase();
    const allowed = allowedDepts.map((d) => d.toUpperCase());
    if (!dept || !allowed.includes(dept)) {
      reasons.push(`Department ${student.department ?? student.branch ?? 'Unknown'} is not eligible (${allowed.join(', ')})`);
    }
  }

  // 4. Max Active Arrears
  const maxArrears = criteria.maxActiveArrears ?? criteria.backlogs_allowed;
  const arrears = student.active_arrears ?? student.backlogs ?? 0;
  if (maxArrears !== undefined && arrears > maxArrears) {
    reasons.push(`Active arrears (${arrears}) exceeds maximum allowed (${maxArrears})`);
  }

  // 5. History of Backlogs / Arrears
  const allowHistory = criteria.allowHistoryOfBacklogs ?? criteria.history_of_arrears;
  const hasHistory = student.history_of_backlogs ?? student.history_of_arrears ?? false;
  if (allowHistory === false && hasHistory) {
    reasons.push('History of backlogs is not permitted for this drive');
  }

  // 6. Graduation Year
  if (criteria.targetGraduationYear && student.year && student.year !== criteria.targetGraduationYear) {
    reasons.push(`Graduation year (${student.year}) does not match target (${criteria.targetGraduationYear})`);
  }

  return {
    isEligible: reasons.length === 0,
    reasons,
  };
}

/**
 * Resolves UI card/button state and eligibility for a drive from student context.
 */
export function resolveDriveState(
  drive: Drive,
  appliedIds: Set<string>,
  studentInfo: StudentInfo
): ResolvedState {
  const now = Date.now();
  const hasApplied = appliedIds.has(drive.id);

  const appStart = drive.application_start ? new Date(drive.application_start).getTime() : null;
  const appEnd = drive.application_end ? new Date(drive.application_end).getTime() : null;
  const drEnd = drive.drive_end ? new Date(drive.drive_end).getTime() : null;

  const rules = drive.eligibility_rules || {};
  const evalResult = evaluateStudentEligibility(
    {
      id: studentInfo.id,
      register_number: studentInfo.registerNumber,
      branch: studentInfo.branch,
      cgpa: studentInfo.cgpa,
      backlogs: studentInfo.backlogs,
      history_of_arrears: studentInfo.history_of_arrears,
      isPlacementLocked: studentInfo.isPlacementLocked,
    },
    rules
  );

  const isEligible = evalResult.isEligible;
  const ineligibleReasons = evalResult.reasons;

  let phase: 'pre_open' | 'open' | 'ongoing' | 'completed' = 'open';
  if (drive.status === 'upcoming' || (appStart && now < appStart)) {
    phase = 'pre_open';
  } else if (drive.status === 'completed' || (drEnd && now > drEnd)) {
    phase = 'completed';
  } else if (appEnd && now > appEnd) {
    phase = 'ongoing';
  } else {
    phase = 'open';
  }

  let cardBorder = "border-border-subtle hover:border-primary/40";
  let ctaText = "";
  let ctaClass = "";
  let ctaDisabled = false;
  let opacityClass = "";

  if (phase === 'pre_open') {
    ctaDisabled = true;
    if (isEligible) {
      cardBorder = "border-emerald-100 hover:border-emerald-200";
      ctaText = "Opening Soon • Eligible";
      ctaClass = "bg-emerald-50/40 text-emerald-600 border border-emerald-200/50 cursor-not-allowed";
    } else {
      cardBorder = "border-red-100 hover:border-red-200";
      ctaText = "Opening Soon • Not Eligible";
      ctaClass = "bg-red-50/30 text-red-600 border border-red-200/40 cursor-not-allowed";
    }
  } else if (phase === 'open') {
    if (isEligible) {
      if (hasApplied) {
        cardBorder = "border-emerald-200 hover:border-emerald-300";
        ctaText = "Applied • Open";
        ctaClass = "bg-emerald-50 text-emerald-700 border border-emerald-300 cursor-default";
        ctaDisabled = true;
      } else {
        cardBorder = "border-border-subtle hover:border-emerald-400";
        ctaText = "Eligible • Open";
        ctaClass = "bg-emerald-50 text-emerald-700 border border-emerald-300 hover:bg-emerald-600 hover:text-white hover:border-emerald-600 shadow-soft hover:shadow-hover hover:scale-[1.01]";
      }
    } else {
      cardBorder = "border-red-100 hover:border-red-200";
      ctaText = "Not Eligible • Open";
      ctaClass = "bg-red-50/30 text-red-700/50 border border-red-200/40 cursor-not-allowed";
      ctaDisabled = true;
    }
  } else if (phase === 'ongoing') {
    if (hasApplied) {
      cardBorder = "border-blue-200 hover:border-blue-400 shadow-sm";
      ctaText = "Applied • Ongoing";
      ctaClass = "bg-blue-50 text-blue-700 border border-blue-300 hover:bg-blue-600 hover:text-white hover:border-blue-600 shadow-soft hover:shadow-hover";
      ctaDisabled = false;
    } else if (isEligible) {
      cardBorder = "border-amber-100 hover:border-amber-200";
      opacityClass = "opacity-70";
      ctaText = "Missed • Ongoing";
      ctaClass = "bg-amber-50 text-amber-700 border-amber-200 cursor-not-allowed";
      ctaDisabled = true;
    } else {
      cardBorder = "border-red-100 hover:border-red-200";
      opacityClass = "opacity-70";
      ctaText = "Not Eligible • Ongoing";
      ctaClass = "bg-red-50/30 text-red-700/50 border border-red-200/40 cursor-not-allowed";
      ctaDisabled = true;
    }
  } else if (phase === 'completed') {
    if (hasApplied) {
      cardBorder = "border-emerald-200 hover:border-emerald-400 shadow-sm";
      opacityClass = "opacity-85";
      ctaText = "Attended • Closed";
      ctaClass = "bg-emerald-50 text-emerald-700 border border-emerald-300 hover:bg-emerald-600 hover:text-white hover:border-emerald-600 shadow-soft hover:shadow-hover";
      ctaDisabled = false;
    } else if (isEligible) {
      cardBorder = "border-amber-100 hover:border-amber-200";
      opacityClass = "opacity-50";
      ctaText = "Missed • Closed";
      ctaClass = "bg-amber-50 text-amber-700 border-amber-200 cursor-not-allowed";
      ctaDisabled = true;
    } else {
      cardBorder = "border-red-100 hover:border-red-200";
      opacityClass = "opacity-50";
      ctaText = "Not Eligible • Closed";
      ctaClass = "bg-red-50/30 text-red-700/50 border border-red-200/40 cursor-not-allowed";
      ctaDisabled = true;
    }
  }

  return { phase, isEligible, ineligibleReasons, hasApplied, cardBorder, ctaText, ctaClass, ctaDisabled, opacityClass };
}
