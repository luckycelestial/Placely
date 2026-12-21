export {
  DEPARTMENTS,
  STATUSES,
  STUDENT_FIELDS,
  type ColumnMapping,
  type StudentFieldDef,
  type AdminStudent,
  type SortField,
  type CreateStudentInput,
  type RawStudentInput,
  type JdFilterInput,
  type JdFilterResponse,
} from './types';

export { uploadAvatarClient } from './client';

export {
  FAMOUS_PROBLEMS,
  getStoredSolvedMap,
  saveStoredSolvedMap,
  getProblemDetails,
  getStudentSolvedProblemNumbers,
  addStudentSolvedProblemNumbers,
  removeStudentSolvedProblemNumber,
  fetchStudentsFromDB,
  getAllStudentsCompletedProblems,
  type ProblemInfo,
  type StudentInfo,
  type ProblemCompletionRecord,
  type AggregatedProblemData,
} from './services/coding-problems';

export { CompletedProblemsView } from './components/CompletedProblemsView';
export { StudentFilters } from './components/admin/StudentFilters';
export { StudentTable } from './components/admin/StudentTable';
export {
  StudentDetailModal,
  type StudentDetailApplication,
} from './components/admin/StudentDetailModal';
export { AddStudentModal, EditStudentModal } from './components/admin/StudentFormModal';
export { StudentImportModal } from './components/admin/StudentImportModal';
export { JdFilterModal } from './components/admin/JdFilterModal';
export { StudentExportModal, STUDENT_EXPORT_FIELDS } from './components/admin/StudentExportModal';

export { ProfileHeaderCard } from './components/profile/ProfileHeaderCard';
export { AcademicScoresCard } from './components/profile/AcademicScoresCard';
export { CareerPreferencesCard } from './components/profile/CareerPreferencesCard';
export { ProfessionalLinksCard } from './components/profile/ProfessionalLinksCard';
export { ProfileReminder } from './components/profile/ProfileReminder';
export { ProfileSection } from './components/profile/ProfileSection';
export {
  getMissingProfileItems,
  hasProvidedUrl,
  type ProfileMissingItem,
  type ProfileReminderSource,
} from './utils/profile-reminders';
