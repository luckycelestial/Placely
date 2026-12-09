import 'server-only';
import { prisma } from '@/infrastructure/database/prisma';
import { formatRelativeTime } from '@/shared/utils';
import type { EventInput, NoticeInput } from '../types';

function formatTime12Hour(timeStr: string | null | undefined): string {
  if (!timeStr) return '10:00 AM';
  const parts = timeStr.split(':');
  if (parts.length < 2) return timeStr;
  let hours = parseInt(parts[0], 10);
  const minutes = parts[1].padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12;
  return `${hours.toString().padStart(2, '0')}:${minutes} ${ampm}`;
}

function parseTime12To24(time12: string | null | undefined): string | null {
  if (!time12) return null;
  const match = time12.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return null;
  let hours = parseInt(match[1], 10);
  const minutes = match[2];
  const ampm = match[3].toUpperCase();
  if (ampm === 'PM' && hours < 12) hours += 12;
  if (ampm === 'AM' && hours === 12) hours = 0;
  return `${hours.toString().padStart(2, '0')}:${minutes}:00`;
}

export function dbRowToNotice(row: Record<string, unknown>) {
  const priorityMap: Record<string, string> = { high: 'Urgent', normal: 'Informational', low: 'Reminder' };
  const statusMap: Record<string, string> = { published: 'Published', scheduled: 'Scheduled', draft: 'Draft' };

  let date = '';
  let time = '10:00 AM';
  const src = (row.created_at || row.publish_at) as string | undefined;
  if (src) {
    const d = new Date(src);
    if (!isNaN(d.getTime())) {
      date = d.toISOString().split('T')[0];
      time = formatTime12Hour(
        `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}:00`
      );
    }
  }

  const dept = (row.target_department as string) || '';
  const audience = (row.audience as string) || (dept ? `Dept: ${dept}` : 'All Students');
  const summary = (row.content ?? row.body ?? row.summary ?? '') as string;
  const isPinned = Boolean(row.is_pinned ?? row.pinned ?? false);

  return {
    id: row.id as string,
    title: row.title as string,
    summary,
    content: summary,
    audience,
    target_department: row.target_department,
    target_year: row.target_year,
    category: dept || 'General',
    priority: (priorityMap[row.priority as string] ?? row.priority ?? 'Informational') as
      | 'Urgent'
      | 'Informational'
      | 'Reminder',
    status: (statusMap[row.status as string] ?? row.status ?? 'Published') as 'Published' | 'Scheduled' | 'Draft',
    date,
    time,
    pinned: isPinned,
    is_pinned: isPinned,
    created_at: (row.created_at || new Date().toISOString()) as string,
    updated_at: (row.updated_at || new Date().toISOString()) as string,
  };
}

function noticeModelToSnake(n: {
  id: string;
  title: string;
  content: string;
  targetDepartment: string | null;
  targetYear: number | null;
  isPinned: boolean | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: n.id,
    title: n.title,
    content: n.content,
    target_department: n.targetDepartment,
    target_year: n.targetYear,
    is_pinned: n.isPinned,
    created_at: n.createdAt.toISOString(),
    updated_at: n.updatedAt.toISOString(),
  };
}

function noticeToPrismaData(notice: NoticeInput) {
  let targetDept: string | null = null;
  if (notice.audience && notice.audience !== 'All Students') {
    targetDept = notice.audience.replace(/^Dept:\s*/i, '').trim();
  }
  const extra = notice as unknown as {
    content?: string;
    is_pinned?: boolean;
    target_department?: string | null;
    target_year?: number | null;
  };

  return {
    title: notice.title,
    content: notice.summary || extra.content || '',
    isPinned: notice.pinned ?? extra.is_pinned ?? false,
    targetDepartment: targetDept || extra.target_department || null,
    targetYear: extra.target_year ?? null,
    updatedAt: new Date(),
  };
}

export function dbRowToEvent(row: Record<string, unknown>) {
  let date = '';
  let time = '10:00 AM';
  const startSrc = (row.start_at || row.event_date) as string | undefined;
  if (startSrc) {
    const d = new Date(startSrc);
    if (!isNaN(d.getTime())) {
      date = d.toISOString().split('T')[0];
      time = formatTime12Hour(
        `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}:00`
      );
    }
  }

  return {
    id: row.id as string,
    title: row.title as string,
    type: (row.event_type ?? row.type ?? 'Webinar') as 'Webinar' | 'Offline' | 'Hybrid' | 'Online',
    event_type: (row.event_type ?? row.type ?? 'Webinar') as string,
    date,
    event_date: startSrc || date,
    time,
    venue: (row.location ?? row.venue ?? '') as string,
    location: (row.location ?? row.venue ?? '') as string,
    status: 'Upcoming' as 'Upcoming' | 'Scheduled' | 'Completed' | 'Cancelled',
    description: (row.description ?? '') as string,
    maxAttendees: (row.max_attendees as number | undefined) ?? null,
    start_at: (row.start_at ?? startSrc) as string,
    end_at: row.end_at as string | null,
    created_at: (row.created_at || new Date().toISOString()) as string,
    updated_at: (row.updated_at || new Date().toISOString()) as string,
  };
}

function eventModelToSnake(e: {
  id: string;
  title: string;
  description: string | null;
  eventType: string;
  location: string | null;
  startAt: Date;
  endAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: e.id,
    title: e.title,
    description: e.description,
    event_type: e.eventType,
    location: e.location,
    start_at: e.startAt.toISOString(),
    end_at: e.endAt ? e.endAt.toISOString() : null,
    created_at: e.createdAt.toISOString(),
    updated_at: e.updatedAt.toISOString(),
  };
}

function eventToPrismaData(event: EventInput) {
  let startAt = new Date();
  if (event.date) {
    if (event.time) {
      const time24 = parseTime12To24(event.time.split(' - ')[0].trim()) || '10:00:00';
      startAt = new Date(`${event.date}T${time24}`);
    } else {
      startAt = new Date(event.date);
    }
  }
  const extra = event as unknown as { event_type?: string; location?: string | null };

  return {
    title: event.title,
    description: event.description ?? null,
    eventType: event.type ?? extra.event_type ?? 'Webinar',
    location: event.venue ?? extra.location ?? null,
    startAt,
    updatedAt: new Date(),
  };
}

export async function findNotices(limit: number = 20) {
  const boundedLimit = Math.min(Math.max(1, limit), 200);
  const rows = await prisma.notice.findMany({
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    take: boundedLimit,
  });
  return rows.map((r) => dbRowToNotice(noticeModelToSnake(r)));
}

export async function findNoticesAll() {
  const rows = await prisma.notice.findMany({
    orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
    take: 200,
  });
  return rows.map((r) => dbRowToNotice(noticeModelToSnake(r)));
}

export async function insertNotice(notice: NoticeInput) {
  const row = await prisma.notice.create({
    data: noticeToPrismaData(notice),
  });
  return noticeModelToSnake(row);
}

export async function updateNoticeRecord(id: string, notice: NoticeInput) {
  const row = await prisma.notice.update({
    where: { id },
    data: noticeToPrismaData(notice),
  });
  return dbRowToNotice(noticeModelToSnake(row));
}

export async function deleteNoticeRecord(id: string) {
  await prisma.notice.delete({ where: { id } });
  return true;
}

export async function toggleNoticePinRecord(id: string, currentPinned: boolean) {
  const row = await prisma.notice.update({
    where: { id },
    data: { isPinned: !currentPinned, updatedAt: new Date() },
  });
  return dbRowToNotice(noticeModelToSnake(row));
}

export async function findEvents() {
  const rows = await prisma.event.findMany({
    orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    take: 200,
  });
  return rows.map((r) => dbRowToEvent(eventModelToSnake(r)));
}

export async function insertEvent(event: EventInput) {
  const row = await prisma.event.create({
    data: eventToPrismaData(event),
  });
  return dbRowToEvent(eventModelToSnake(row));
}

export async function updateEventRecord(id: string, event: EventInput) {
  const row = await prisma.event.update({
    where: { id },
    data: eventToPrismaData(event),
  });
  return dbRowToEvent(eventModelToSnake(row));
}

export async function deleteEventRecord(id: string) {
  await prisma.event.delete({ where: { id } });
  return true;
}

export async function findRecentAuditActivity() {
  try {
    const rows = await prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 4,
    });

    return rows.map((a) => {
      let actionStr = 'Updated';
      if (a.action === 'INSERT') actionStr = 'Created';
      else if (a.action === 'DELETE') actionStr = 'Deleted';

      let entityStr = (a.entityType || 'record').replace('_', ' ');
      entityStr = entityStr.charAt(0).toUpperCase() + entityStr.slice(1);

      const createdIso = a.createdAt.toISOString();
      return {
        id: a.id,
        title: `${actionStr} ${entityStr}`,
        time: formatRelativeTime(createdIso),
        type: a.entityType,
        created_at: createdIso,
      };
    });
  } catch {
    return [];
  }
}

export async function findStudentRecentActivity(studentId: string) {
  const rows = await prisma.application.findMany({
    where: { studentId },
    include: {
      drive: {
        select: {
          roleTitle: true,
          company: { select: { name: true } },
        },
      },
    },
    orderBy: { appliedAt: 'desc' },
    take: 3,
  });

  return rows.map((app) => ({
    id: app.id,
    student_id: app.studentId,
    drive_id: app.driveId,
    status: app.status,
    current_stage: app.currentStage,
    applied_at: app.appliedAt.toISOString(),
    job_drives: app.drive
      ? {
          role_title: app.drive.roleTitle,
          companies: app.drive.company ? { name: app.drive.company.name } : null,
        }
      : null,
  }));
}

export async function findNoticeRsvps(noticeId: string) {
  const rows = await prisma.noticeRsvp.findMany({
    where: { noticeId },
    select: { id: true, studentName: true, rollNumber: true, branch: true, status: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: 500,
  });

  return rows.map((r) => ({
    id: r.id,
    student_name: r.studentName,
    roll_number: r.rollNumber,
    branch: r.branch,
    status: r.status,
  }));
}

export async function findActiveDrivesClosingWithin(nowIso: string, futureIso: string) {
  const rows = await prisma.jobDrive.findMany({
    where: {
      status: 'active',
      applicationEnd: {
        gte: new Date(nowIso),
        lte: new Date(futureIso),
      },
    },
    select: { id: true, roleTitle: true, applicationEnd: true, status: true },
  });

  return rows
    .filter((d): d is typeof d & { applicationEnd: Date } => d.applicationEnd !== null)
    .map((d) => ({
      id: d.id,
      role_title: d.roleTitle,
      application_end: d.applicationEnd.toISOString(),
      status: d.status,
    }));
}
