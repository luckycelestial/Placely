import 'server-only';
import { enqueueJob } from '@/infrastructure/queue';
import {
  dbRowToNotice,
  deleteEventRecord,
  deleteNoticeRecord,
  findActiveDrivesClosingWithin,
  findEvents,
  findNoticeRsvps,
  findNotices,
  findNoticesAll,
  findRecentAuditActivity,
  findStudentRecentActivity,
  insertEvent,
  insertNotice,
  toggleNoticePinRecord,
  updateEventRecord,
  updateNoticeRecord,
} from '../repositories/comm-repo';
import type { EventInput, NoticeInput } from '../types';

export async function getNotices() {
  return findNotices(20);
}

export async function getNoticesAll() {
  return findNoticesAll();
}

export async function createNotice(notice: NoticeInput) {
  const data = await insertNotice(notice);

  enqueueJob('SEND_BROADCAST_NOTICE', {
    noticeId: data.id,
    title: data.title,
    content: data.content,
    targetDepartment: data.target_department,
    targetYear: data.target_year,
  }).catch((err) => console.warn('[Queue] Notice broadcast enqueue warning:', err));

  return dbRowToNotice(data);
}

export async function updateNotice(id: string, notice: NoticeInput) {
  return updateNoticeRecord(id, notice);
}

export async function deleteNotice(id: string) {
  return deleteNoticeRecord(id);
}

export async function toggleNoticePin(id: string, currentPinned: boolean) {
  return toggleNoticePinRecord(id, currentPinned);
}

export async function getEvents() {
  return findEvents();
}

export async function getEventsAll() {
  return findEvents();
}

export async function createEvent(event: EventInput) {
  return insertEvent(event);
}

export async function updateEvent(id: string, event: EventInput) {
  return updateEventRecord(id, event);
}

export async function deleteEvent(id: string) {
  return deleteEventRecord(id);
}

export async function getRecentActivity() {
  return findRecentAuditActivity();
}

export async function getStudentActivity(studentId: string) {
  return findStudentRecentActivity(studentId);
}

export async function getNoticeRsvps(noticeId: string) {
  return findNoticeRsvps(noticeId);
}

export async function scanAndQueueDeadlineReminders(windowHours: number = 24) {
  const now = new Date();
  const future = new Date(now.getTime() + windowHours * 60 * 60 * 1000);

  const drives = await findActiveDrivesClosingWithin(now.toISOString(), future.toISOString());
  if (!drives || drives.length === 0) {
    return { checkedCount: 0, remindersQueued: 0 };
  }

  await Promise.all(
    drives.map((drive) => {
      const hoursLeft = Math.round((new Date(drive.application_end).getTime() - now.getTime()) / (1000 * 60 * 60));
      return enqueueJob('SEND_DEADLINE_REMINDER', {
        driveId: drive.id,
        hoursLeft: Math.max(1, hoursLeft),
      });
    })
  );

  return { checkedCount: drives.length, remindersQueued: drives.length };
}
