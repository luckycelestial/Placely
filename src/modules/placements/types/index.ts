export interface DriveInput {
  company_id: string;
  role_title: string;
  drive_type: string;
  package_ctc: string | number;
  location?: string | null;
  application_start?: string | null;
  application_end?: string | null;
  batch?: string | null;
  eligibility_rules?: Record<string, unknown> | null;
  status?: string;
  title: string;
}

export interface FormQuestion {
  id: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'boolean' | 'select' | 'url';
  required?: boolean;
  options?: string[];
  placeholder?: string;
}
