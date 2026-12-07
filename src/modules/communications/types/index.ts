export interface NoticeInput {
  title: string;
  summary: string;
  audience?: string;
  priority?: 'Urgent' | 'Informational' | 'Reminder';
  status?: 'Published' | 'Scheduled' | 'Draft';
  date?: string;
  time?: string;
  pinned?: boolean;
}

export interface EventInput {
  title: string;
  description?: string | null;
  date: string;
  time?: string;
  venue?: string | null;
  status?: 'Upcoming' | 'Scheduled' | 'Completed' | 'Cancelled';
  type?: 'Webinar' | 'Offline' | 'Hybrid' | 'Online';
  maxAttendees?: number | null;
  audience?: string;
}

export interface MatchStudentInfo {
  department?: string;
  batch?: string;
  specializations?: string[];
  placementGroup?: string;
}
