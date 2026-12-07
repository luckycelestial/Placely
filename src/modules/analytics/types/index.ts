export interface ReportStats {
  placementRate: string;
  avgCTC: string;
  totalOffers: string | number;
  atRisk?: string | number;
  funnel?: { stage: string; count: number; pct: string }[];
}

export interface TrendPoint {
  month: string;
  placements: number;
  offers: number;
  drives?: number;
}

export interface DeptData {
  name: string;
  total: number;
  placed: number;
  unplaced: number;
  placementRate: number;
  avgCTC: number;
  maxCTC?: number;
}

export interface CompanyData {
  name: string;
  industry: string;
  hires: number;
  avgCTC: number;
  departments: string[];
  departmentCount: number;
}

export interface YearData {
  year: string;
  totalOffers: number;
  avgCTC: number;
  drives: number;
  placementRate: number;
}

export interface GroupData {
  name: string;
  total: number;
  placed: number;
  unplaced: number;
  placementRate: number;
  avgCTC: number;
  maxCTC?: number;
}

export interface CrossItem {
  name: string;
  hires: number;
  avgCTC: number;
}

export interface CrossData {
  companies: CrossItem[];
  depts: CrossItem[];
  years: (CrossItem & { year: string })[];
}

export type AnalyticsTab =
  | 'overview'
  | 'department'
  | 'company'
  | 'year'
  | 'tech_domain'
  | 'placement_group';

export type Selection = {
  type: 'dept' | 'company' | 'year' | 'tech_domain' | 'placement_group';
  value: string;
} | null;

export const DEPT_PALETTE = [
  '#ff383c',
  '#ffd400',
  '#3b82f6',
  '#4ade80',
  '#a855f7',
  '#f97316',
  '#06b6d4',
  '#ec4899',
  '#84cc16',
  '#f59e0b',
];

export const INDUSTRY_COLOR: Record<string, string> = {
  Technology: '#3b82f6',
  'IT Services': '#6366f1',
  'E-commerce': '#f97316',
  Consulting: '#a855f7',
  Finance: '#4ade80',
  Healthcare: '#06b6d4',
};

export const C = {
  primary: '#ff383c',
  secondary: '#ffd400',
  blue: '#3b82f6',
  purple: '#a855f7',
  muted: '#8e8e93',
};

export const TT = {
  contentStyle: {
    borderRadius: '16px',
    border: '1px solid #e6e6e6',
    boxShadow: '0 10px 25px -5px rgba(0,0,0,0.07)',
    padding: '12px',
  },
  itemStyle: { fontSize: '11px', fontWeight: 800 },
  labelStyle: { fontSize: '12px', fontWeight: 900, marginBottom: '6px', color: '#1f1f1f' },
};

export interface CrossAnalyticsStudent {
  id?: string;
  name?: string;
  email?: string;
  regNo?: string;
  status?: string;
  dept?: string;
  company?: string;
  year?: string;
  specializations?: string[];
  placementGroup?: string;
  package_ctc?: number | string;
}
