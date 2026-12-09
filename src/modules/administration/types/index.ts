import { DEFAULT_DEPARTMENTS } from "@/shared/constants/departments";

export interface SystemSettings {
  isAcademicYearCompleted: boolean;
  updated_at?: string;
}

export const DEFAULT_DOMAINS = [
  "Cloud",
  "Frontend",
  "Backend",
  "Fullstack",
  "DevOps",
  "AI/ML",
  "Data Science",
  "Cybersecurity",
  "Python",
  "Java",
];

export const DEFAULT_GROUPS = [
  "Tier 1 (Product)",
  "Tier 2 (Service)",
  "Core Engineering",
  "Dream Offer Group",
  "Mass Recruiter",
];

export interface CustomGroup {
  id: string;
  name: string;
  type: "student_selectable" | "admin_assigned";
  options: string[];
  color?: string;
  rules?: {
    minCgpa?: number;
    maxCgpa?: number;
    minLeetcode?: number;
    specialization?: string;
    dept?: string;
  };
}

export const DEFAULT_CUSTOM_GROUPS: CustomGroup[] = [
  {
    id: "tech_domains",
    name: "Tech Domains",
    type: "student_selectable",
    options: [
      "Cloud",
      "Frontend",
      "Backend",
      "Fullstack",
      "DevOps",
      "AI/ML",
      "Data Science",
      "Cybersecurity",
      "Python",
      "Java",
    ],
  },
  {
    id: "placement_group",
    name: "Placement Group",
    type: "admin_assigned",
    options: ["Group A", "Group B", "Group C"],
  },
  {
    id: "departments",
    name: "Departments",
    type: "admin_assigned",
    options: [...DEFAULT_DEPARTMENTS],
  },
  {
    id: "batches",
    name: "Batches",
    type: "admin_assigned",
    options: (() => {
      const currentYear = new Date().getFullYear();
      const options: string[] = [];
      for (let i = 4; i >= 1; i--) {
        const startYear = currentYear - (i - 1);
        const endYear = startYear + 4;
        options.push(`${startYear}-${endYear}`);
      }
      return options;
    })(),
  },
  {
    id: "placement_lock",
    name: "Placement Lock",
    type: "admin_assigned",
    options: ["Active", "Deactive"],
  },
];

export interface FreeTierQuotas {
  supabase: {
    maxStorageMb: number;
    maxMonthlyActiveUsers: number;
    estimatedStorageMb: number;
    usagePercent: number;
  };
  cloudflareR2: {
    maxStorageGb: number;
    maxClassAOperationsPerMonth: number;
    maxClassBOperationsPerMonth: number;
    costUsd: number;
  };
  cloudflareWorkers: {
    maxRequestsPerDay: number;
    maxCpuTimePerRequestMs: number;
    costUsd: number;
  };
}
