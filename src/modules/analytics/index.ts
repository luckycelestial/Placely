export {
  DEPT_PALETTE,
  INDUSTRY_COLOR,
  C,
  TT,
  type ReportStats,
  type TrendPoint,
  type DeptData,
  type CompanyData,
  type YearData,
  type GroupData,
  type CrossItem,
  type CrossData,
  type AnalyticsTab,
  type Selection,
  type CrossAnalyticsStudent,
} from './types';

export { getClientCrossAnalytics } from './utils/cross-analytics';

export { LeaderboardView } from './components/LeaderboardView';
export {
  StatChip,
  TabBtn,
  PlacedStudentsDirectoryTable,
  PredictiveTeaser,
  type PlacedStudentRow,
} from './components/reports/ReportsUiPrimitives';
export { DrillDownPanel } from './components/reports/DrillDownPanel';
export { OverviewTab } from './components/reports/OverviewTab';
export { DepartmentTab } from './components/reports/DepartmentTab';
export { CompanyTab } from './components/reports/CompanyTab';
export { YearTab } from './components/reports/YearTab';
export { GroupTab } from './components/reports/GroupTab';
