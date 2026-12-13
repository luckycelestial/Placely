import 'server-only';
import crypto from 'node:crypto';
import { getBatchRangeFromYear } from '@/shared/utils';
import {
  findApplicationStatuses,
  findCrossAnalyticsOffers,
  findDashboardCountsAndOffers,
  findLeaderboardDataset,
  findOfferTrendRows,
  findOfferWithCompanyRows,
  findReportFunnelAndOffers,
  findStudentDashboardAppsAndOffers,
  findStudentDeptStatusRows,
  findStudentReportRecord,
  findStudentYearStatusRows,
} from '../repositories/analytics-repo';

export async function getDashboardStats() {
  const { students, companies, drives, offersCount, placedStudents, offersData } =
    await findDashboardCountsAndOffers();

  const validOffers = (offersData.data || [])
    .map((o) =>
      typeof o.package_ctc === 'number' ? o.package_ctc : parseFloat(String(o.package_ctc || 0).replace(/[^0-9.]/g, ''))
    )
    .filter((val) => !isNaN(val) && val > 0);

  const avgCTC = validOffers.length > 0 ? validOffers.reduce((a, b) => a + b, 0) / validOffers.length : 0;

  return {
    totalStudents: students.count || 0,
    totalCompanies: companies.count || 0,
    totalDrives: drives.count || 0,
    totalOffers: offersCount.count || 0,
    placedStudents: placedStudents.count || 0,
    averagePackage: parseFloat(avgCTC.toFixed(1)),
  };
}

export async function getStudentDashboardStats(studentId: string) {
  try {
    const [apps, offers] = await findStudentDashboardAppsAndOffers(studentId);
    const appsData = apps.data || [];
    const interviewsCount = appsData.filter((a) => {
      const st = (a.status || '').toLowerCase();
      return st === 'interviewing' || st === 'in_progress' || st === 'in review';
    }).length;

    return {
      applicationsCount: apps.count || 0,
      offersCount: offers.count || 0,
      interviewsCount,
      tasksCount: 0,
    };
  } catch {
    return { applicationsCount: 0, offersCount: 0, interviewsCount: 0, tasksCount: 0 };
  }
}

export async function getApplicationStats(driveId?: string) {
  try {
    const rows = await findApplicationStatuses(driveId);

    const stats = {
      pending: 0,
      shortlisted: 0,
      interviews: 0,
      offers: 0,
    };

    rows.forEach((row: { status: string }) => {
      const st = (row.status || '').toLowerCase();
      if (st === 'applied') stats.pending++;
      else if (st === 'shortlisted') stats.shortlisted++;
      else if (st === 'interviewing' || st === 'in_progress' || st === 'in review') stats.interviews++;
      else if (st === 'offered' || st === 'selected' || st === 'accepted' || st === 'joined') stats.offers++;
    });

    return stats;
  } catch {
    return { pending: 0, shortlisted: 0, interviews: 0, offers: 0 };
  }
}

export async function getReportStats() {
  const { students, placed, offers, eligibleCount, appliedCount, shortlistedCount, interviewedCount, offeredCount } =
    await findReportFunnelAndOffers();

  const totalStudents = students.count || 0;
  const placedStudents = placed.count || 0;
  const placementRate = totalStudents ? (placedStudents / totalStudents) * 100 : 0;

  const offersData = offers.data || [];
  const avgCTC =
    offersData.length > 0
      ? offersData.reduce((acc, o) => {
          const val =
            typeof o.package_ctc === 'number'
              ? o.package_ctc
              : parseFloat(String(o.package_ctc || '').replace(/[^0-9.]/g, ''));
          return acc + (isNaN(val) ? 0 : val);
        }, 0) / offersData.length
      : 0;

  return {
    placementRate: placementRate.toFixed(1) + '%',
    avgCTC: avgCTC.toFixed(1) + ' LPA',
    totalOffers: offersData.length,
    atRisk: 0,
    funnel: [
      { stage: 'Eligible', count: eligibleCount.count || 0, pct: '100%' },
      {
        stage: 'Applied',
        count: appliedCount.count || 0,
        pct: eligibleCount.count ? (((appliedCount.count || 0) / eligibleCount.count) * 100).toFixed(1) + '%' : '0%',
      },
      {
        stage: 'Shortlisted',
        count: shortlistedCount.count || 0,
        pct: appliedCount.count ? (((shortlistedCount.count || 0) / appliedCount.count) * 100).toFixed(1) + '%' : '0%',
      },
      {
        stage: 'Interviewed',
        count: interviewedCount.count || 0,
        pct: shortlistedCount.count
          ? (((interviewedCount.count || 0) / shortlistedCount.count) * 100).toFixed(1) + '%'
          : '0%',
      },
      {
        stage: 'Offered',
        count: offeredCount.count || 0,
        pct: interviewedCount.count
          ? (((offeredCount.count || 0) / interviewedCount.count) * 100).toFixed(1) + '%'
          : '0%',
      },
    ],
  };
}

export async function getTrendData() {
  try {
    const offers = await findOfferTrendRows();

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const monthlyMap: Record<string, { sortKey: number; month: string; offers: number; avgCTC: number; ctcSum: number }> = {};

    offers.forEach((o: { created_at?: string | null; package_ctc?: string | number | null }) => {
      const d = new Date(o.created_at || Date.now());
      const year = d.getUTCFullYear();
      const monthIdx = d.getUTCMonth();
      const mKey = `${monthNames[monthIdx]} ${year}`;
      if (!monthlyMap[mKey]) {
        monthlyMap[mKey] = { sortKey: year * 100 + monthIdx, month: mKey, offers: 0, avgCTC: 0, ctcSum: 0 };
      }
      monthlyMap[mKey].offers++;
      const val =
        typeof o.package_ctc === 'number'
          ? o.package_ctc
          : parseFloat(String(o.package_ctc || 0).replace(/[^0-9.]/g, ''));
      if (!isNaN(val) && val > 0) monthlyMap[mKey].ctcSum += val;
    });

    return Object.values(monthlyMap)
      .sort((a, b) => a.sortKey - b.sortKey)
      .map((m) => ({
        month: m.month,
        placements: m.offers,
        offers: m.offers,
        avgCTC: m.offers > 0 ? parseFloat((m.ctcSum / m.offers).toFixed(1)) : 0,
      }));
  } catch (error) {
    console.error('Trend data aggregation failed:', error);
    return [];
  }
}

export async function getDepartmentAnalytics() {
  try {
    const students = await findStudentDeptStatusRows();

    const map: Record<string, { total: number; placed: number }> = {};
    students.forEach((s) => {
      const dept = s.department || 'Unknown';
      if (!map[dept]) map[dept] = { total: 0, placed: 0 };
      map[dept].total++;
      if (s.placement_status === 'placed') map[dept].placed++;
    });

    return Object.entries(map)
      .map(([dept, d]) => ({
        name: dept,
        dept,
        total: d.total,
        placed: d.placed,
        unplaced: d.total - d.placed,
        placementRate: d.total > 0 ? parseFloat(((d.placed / d.total) * 100).toFixed(1)) : 0,
        avgCTC: 0,
        topCTC: 0,
      }))
      .sort((a, b) => b.placed - a.placed);
  } catch (error) {
    console.error('Department analytics failed:', error);
    return [];
  }
}

export async function getCompanyAnalytics() {
  try {
    const offers = await findOfferWithCompanyRows();

    const map: Record<string, { hires: number; ctcSum: number; maxCtc: number; industry: string }> = {};
    offers.forEach((o: Record<string, unknown>) => {
      const compRaw = o.companies as { name?: string; industry?: string } | { name?: string; industry?: string }[] | null;
      const compObj = Array.isArray(compRaw) ? compRaw[0] : compRaw;
      const companyName = compObj?.name || 'Unknown';
      const ind = compObj?.industry || 'Technology';
      if (!map[companyName]) map[companyName] = { hires: 0, ctcSum: 0, maxCtc: 0, industry: ind };
      map[companyName].hires++;
      const val =
        typeof o.package_ctc === 'number'
          ? o.package_ctc
          : parseFloat(String(o.package_ctc || 0).replace(/[^0-9.]/g, ''));
      if (!isNaN(val) && val > 0) {
        map[companyName].ctcSum += val;
        if (val > map[companyName].maxCtc) map[companyName].maxCtc = val;
      }
    });

    return Object.entries(map)
      .map(([company, d]) => ({
        name: company,
        company,
        hires: d.hires,
        offers: d.hires,
        avgCTC: d.hires > 0 ? parseFloat((d.ctcSum / d.hires).toFixed(1)) : 0,
        topCTC: d.maxCtc || 0,
        industry: d.industry,
        departments: [],
        departmentCount: 0,
      }))
      .sort((a, b) => b.hires - a.hires);
  } catch (error) {
    console.error('Company analytics failed:', error);
    return [];
  }
}

export async function getYearAnalytics() {
  try {
    const students = await findStudentYearStatusRows();

    const map: Record<string, { total: number; placed: number }> = {};
    students.forEach((s) => {
      const yr = String(s.year || '2027');
      if (!map[yr]) map[yr] = { total: 0, placed: 0 };
      map[yr].total++;
      if (s.placement_status === 'placed') map[yr].placed++;
    });

    return Object.entries(map)
      .map(([yr, d]) => ({
        year: yr,
        totalStudents: d.total,
        totalOffers: d.placed,
        placed: d.placed,
        placementRate: d.total > 0 ? parseFloat(((d.placed / d.total) * 100).toFixed(1)) : 0,
        avgCTC: 0,
        drives: 0,
      }))
      .sort((a, b) => parseInt(a.year) - parseInt(b.year));
  } catch (error) {
    console.error('Year analytics failed:', error);
    return [];
  }
}

export async function getCrossAnalytics(filters: { dept?: string; company?: string; year?: string }) {
  try {
    const offers = await findCrossAnalyticsOffers();
    if (!offers || offers.length === 0) return { companies: [], depts: [], years: [] };

    interface CrossOfferRow {
      package_ctc?: string | number | null;
      created_at: string;
      students?: { department?: string | null } | { department?: string | null }[] | null;
      companies?: { name?: string | null; industry?: string | null } | { name?: string | null; industry?: string | null }[] | null;
      job_drives?: { batch?: string | null } | { batch?: string | null }[] | null;
    }

    const allOffers = (offers as unknown as CrossOfferRow[]).map((o) => {
      const studentObj = Array.isArray(o.students) ? o.students[0] : o.students;
      const compObj = Array.isArray(o.companies) ? o.companies[0] : o.companies;
      const driveObj = Array.isArray(o.job_drives) ? o.job_drives[0] : o.job_drives;
      return {
        dept: studentObj?.department || '',
        company: compObj?.name || '',
        industry: compObj?.industry || 'Technology',
        year: driveObj?.batch || String(new Date(o.created_at).getFullYear()),
        ctc:
          typeof o.package_ctc === 'number'
            ? o.package_ctc
            : parseFloat(String(o.package_ctc || '0').replace(/[^0-9.]/g, '')) || 0,
      };
    });

    let filtered = allOffers;
    if (filters.dept) filtered = filtered.filter((o) => o.dept === filters.dept);
    if (filters.company) filtered = filtered.filter((o) => o.company === filters.company);
    if (filters.year) filtered = filtered.filter((o) => o.year === filters.year);

    function aggregate(key: 'company' | 'dept' | 'year') {
      const map: Record<string, { hires: number; ctcSum: number }> = {};
      filtered.forEach((o) => {
        const k = o[key as keyof typeof o] as string;
        if (!k) return;
        if (!map[k]) map[k] = { hires: 0, ctcSum: 0 };
        map[k].hires++;
        if (o.ctc > 0) map[k].ctcSum += o.ctc;
      });
      return Object.entries(map)
        .map(([name, d]) => ({
          name,
          hires: d.hires,
          avgCTC: d.hires > 0 ? parseFloat((d.ctcSum / d.hires).toFixed(1)) : 0,
        }))
        .sort((a, b) => b.hires - a.hires);
    }

    const companies = aggregate('company');
    const depts = aggregate('dept');
    const years = Object.entries(
      filtered.reduce((acc, o) => {
        if (o.year) {
          acc[o.year] = (acc[o.year] || 0) + 1;
        }
        return acc;
      }, {} as Record<string, number>)
    )
      .map(([year, hires]) => ({ year, hires: hires as number, avgCTC: 0 }))
      .sort((a, b) => parseInt(a.year) - parseInt(b.year));

    return { companies, depts, years };
  } catch {
    return { companies: [], depts: [], years: [] };
  }
}

export async function generateStudentProfilePDF(studentId: string) {
  return generateStudentReport(studentId);
}

export async function generateStudentReport(studentId: string) {
  const student = await findStudentReportRecord(studentId);

  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;

  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.width;
  const pageHeight = doc.internal.pageSize.height;

  doc.setFillColor(33, 33, 33);
  doc.rect(0, 0, pageWidth, 40, 'F');

  doc.setFontSize(24);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(255, 255, 255);
  doc.text('Placely', 14, 25);

  doc.setFontSize(12);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(200, 200, 200);
  doc.text('Official Student Record', pageWidth - 14, 25, { align: 'right' });

  doc.setFontSize(18);
  doc.setTextColor(33, 33, 33);
  doc.setFont('helvetica', 'bold');
  doc.text('Comprehensive Performance Report', 14, 55);

  doc.setFontSize(10);
  doc.setTextColor(120, 120, 120);
  doc.setFont('helvetica', 'normal');
  doc.text(`Generated on: ${new Date().toLocaleString()}`, 14, 62);
  doc.text(`Record ID: ${student.id.substring(0, 8).toUpperCase()}`, pageWidth - 14, 62, { align: 'right' });

  doc.setDrawColor(220, 220, 220);
  doc.line(14, 66, pageWidth - 14, 66);

  doc.setFontSize(14);
  doc.setTextColor(50, 50, 50);
  doc.setFont('helvetica', 'bold');
  doc.text('Personal Information', 14, 78);

  autoTable(doc, {
    startY: 82,
    theme: 'grid',
    styles: { fontSize: 11, cellPadding: 4, lineColor: [230, 230, 230] },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [248, 248, 248], cellWidth: 50, textColor: [50, 50, 50] },
      1: { cellWidth: 'auto', textColor: [30, 30, 30] },
    },
    body: [
      ['Full Name', student.users?.name || 'N/A'],
      ['Register Number', student.register_number || 'N/A'],
      ['Email Address', student.users?.email || 'N/A'],
      ['Department', student.department || 'N/A'],
      [
        'Batch Year',
        student.year
          ? (() => {
              const r = getBatchRangeFromYear(student.year);
              return `${r.startYear}-${r.endYear}`;
            })()
          : 'N/A',
      ],
    ],
  });

  const currentY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 15;
  doc.setFontSize(14);
  doc.setTextColor(50, 50, 50);
  doc.setFont('helvetica', 'bold');
  doc.text('Academic & Professional Profile', 14, currentY);

  const cgpaVal =
    student.cgpa ||
    (Array.isArray(student.student_academics) ? student.student_academics[0] : student.student_academics)?.cgpa ||
    'N/A';
  const leetcodeVal =
    (Array.isArray(student.student_profiles) ? student.student_profiles[0] : student.student_profiles)
      ?.leetcode_count || 0;
  const specList =
    (Array.isArray(student.student_profiles) ? student.student_profiles[0] : student.student_profiles)
      ?.specializations || [];

  autoTable(doc, {
    startY: currentY + 4,
    theme: 'grid',
    styles: { fontSize: 11, cellPadding: 4, lineColor: [230, 230, 230] },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [248, 248, 248], cellWidth: 50, textColor: [50, 50, 50] },
      1: { cellWidth: 'auto', textColor: [30, 30, 30] },
    },
    body: [
      ['Current CGPA', String(cgpaVal)],
      ['LeetCode Progress', `${leetcodeVal} Problems Solved`],
      ['Specializations', specList.join(', ') || 'None Listed'],
    ],
  });

  const statusY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 15;
  doc.setFontSize(14);
  doc.setTextColor(50, 50, 50);
  doc.setFont('helvetica', 'bold');
  doc.text('Current Standing', 14, statusY);

  const verStatus = (student.verification_status || 'PENDING').toUpperCase();
  const plcStatus = (student.placement_status || 'NOT_PLACED').replace('_', ' ').toUpperCase();

  autoTable(doc, {
    startY: statusY + 4,
    theme: 'grid',
    styles: { fontSize: 11, cellPadding: 4, lineColor: [230, 230, 230] },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 1) {
        if (data.cell.text[0] === 'VERIFIED' || data.cell.text[0] === 'PLACED') {
          data.cell.styles.textColor = [34, 139, 34];
        } else if (data.cell.text[0] === 'PENDING' || data.cell.text[0] === 'UNPLACED') {
          data.cell.styles.textColor = [255, 140, 0];
        } else if (data.cell.text[0] === 'REJECTED') {
          data.cell.styles.textColor = [220, 20, 60];
        }
      }
    },
    body: [
      ['Verification Status', verStatus],
      ['Placement Status', plcStatus],
    ],
  });

  doc.setFontSize(9);
  doc.setTextColor(150, 150, 150);
  doc.setFont('helvetica', 'italic');
  doc.text('This is a system-generated official document by the Placely Admin Portal.', 14, pageHeight - 15);
  doc.text('© 2026 Placely System', pageWidth - 14, pageHeight - 15, { align: 'right' });

  return new Blob([doc.output('arraybuffer')], { type: 'application/pdf' });
}

export async function generateSystemReport() {
  const stats = await getDashboardStats();
  const studentsData = await findStudentDeptStatusRows();

  const totalPlaced = studentsData.filter((s) => s.placement_status === 'placed').length;
  const totalUnplaced = (stats.totalStudents || 0) - totalPlaced;

  const deptMap: Record<string, { total: number; placed: number; unplaced: number }> = {};
  studentsData.forEach((s) => {
    const dept = s.department || 'Unknown';
    if (!deptMap[dept]) deptMap[dept] = { total: 0, placed: 0, unplaced: 0 };
    deptMap[dept].total++;
    if (s.placement_status === 'placed') deptMap[dept].placed++;
    else deptMap[dept].unplaced++;
  });

  const placementByDept = Object.entries(deptMap).map(([department, counts]) => ({
    department,
    ...counts,
  }));

  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;

  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.width;
  const pageHeight = doc.internal.pageSize.height;

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 45, 'F');

  doc.setFontSize(26);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(255, 255, 255);
  doc.text('Placely Admin', 14, 28);

  doc.setFontSize(12);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(200, 200, 200);
  doc.text('Placement Operations Report', pageWidth - 14, 28, { align: 'right' });

  doc.setFontSize(18);
  doc.setTextColor(33, 33, 33);
  doc.setFont('helvetica', 'bold');
  doc.text('System Dashboard Report', 14, 60);

  doc.setFontSize(10);
  doc.setTextColor(120, 120, 120);
  doc.setFont('helvetica', 'normal');
  doc.text(`Report Period: As of ${new Date().toLocaleDateString()}`, 14, 67);
  doc.text(`Time: ${new Date().toLocaleTimeString()}`, pageWidth - 14, 67, { align: 'right' });

  doc.setDrawColor(220, 220, 220);
  doc.line(14, 72, pageWidth - 14, 72);

  doc.setFontSize(14);
  doc.setTextColor(50, 50, 50);
  doc.setFont('helvetica', 'bold');
  doc.text('Overall Executive Summary', 14, 85);

  autoTable(doc, {
    startY: 90,
    theme: 'grid',
    headStyles: { fillColor: [50, 50, 50], textColor: [255, 255, 255], fontStyle: 'bold' },
    styles: { fontSize: 11, cellPadding: 5 },
    body: [
      ['Metric', 'Recorded Value'],
      ['Total Registered Students', String(stats.totalStudents)],
      ['Total Placed Students', String(totalPlaced)],
      ['Total Unplaced Students', String(totalUnplaced)],
      ['Total Recruitment Drives', String(stats.totalDrives)],
    ],
  });

  const currentY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 15;

  doc.setFontSize(14);
  doc.setTextColor(50, 50, 50);
  doc.setFont('helvetica', 'bold');
  doc.text('Placement Analytics by Department', 14, currentY);

  const placementByDeptBody = placementByDept.map((dept) => {
    const placementRate = dept.total > 0 ? Math.round((dept.placed / dept.total) * 100) : 0;
    return [dept.department, String(dept.total), String(dept.placed), String(dept.unplaced), `${placementRate}%`];
  });

  autoTable(doc, {
    startY: currentY + 5,
    theme: 'striped',
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    styles: { fontSize: 10, cellPadding: 4 },
    head: [['Department', 'Total Students', 'Placed', 'Unplaced', 'Placement Rate']],
    body: placementByDeptBody,
  });

  doc.setFontSize(9);
  doc.setTextColor(150, 150, 150);
  doc.setFont('helvetica', 'italic');
  doc.text('Strictly Confidential • For Administrative Use Only', 14, pageHeight - 15);
  doc.text('© 2026 Placely Systems', pageWidth - 14, pageHeight - 15, { align: 'right' });

  return new Blob([doc.output('arraybuffer')], { type: 'application/pdf' });
}

export async function getLeaderboardData(options?: {
  viewerRole?: string;
  viewerStudentId?: string;
  limit?: number;
  offset?: number;
  department?: string;
  year?: number;
}) {
  const dataset = await findLeaderboardDataset({
    limit: options?.limit,
    offset: options?.offset,
    department: options?.department,
    year: options?.year,
  });
  if (options?.viewerRole !== 'student') {
    return dataset;
  }

  // Minimize and anonymize student identifiers & private offer status for student viewers.
  // Use per-request random opaque IDs (never sequential in alphabetical order) and omit peer names.
  const idMap = new Map<string, string>();
  dataset.students.forEach((s) => {
    idMap.set(
      s.id,
      s.id === options.viewerStudentId
        ? s.id
        : `peer-${crypto.randomBytes(6).toString('hex')}`
    );
  });
  const mapStudentId = (id: string | null | undefined) =>
    id ? idMap.get(id) ?? 'peer-unknown' : 'peer-unknown';

  return {
    students: dataset.students.map((s) => ({
      id: mapStudentId(s.id),
      name: s.name,
      department: s.department,
      year: s.year,
      avatar_url: s.avatar_url || null,
    })),
    profiles: dataset.profiles.map((p) => ({
      student_id: mapStudentId(p.student_id),
      leetcode_count: p.leetcode_count,
    })),
    projects: dataset.projects.map((p) => ({
      student_id: mapStudentId(p.student_id),
    })),
    offers: dataset.offers.map((o) => ({
      student_id: mapStudentId(o.student_id),
    })),
    applications: dataset.applications.map((a) => ({
      student_id: mapStudentId(a.student_id),
    })),
  };
}
