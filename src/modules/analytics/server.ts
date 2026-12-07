import 'server-only';

export {
  getDashboardStats,
  getStudentDashboardStats,
  getApplicationStats,
  getReportStats,
  getTrendData,
  getDepartmentAnalytics,
  getCompanyAnalytics,
  getYearAnalytics,
  getCrossAnalytics,
  generateStudentProfilePDF,
  generateStudentReport,
  generateSystemReport,
  getLeaderboardData,
} from './services/analytics-service';
