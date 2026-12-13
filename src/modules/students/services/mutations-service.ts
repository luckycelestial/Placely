import 'server-only';
import type { Prisma } from '@prisma/client';
import { AppError } from '@/shared/errors/api-error';
import { prisma } from '@/infrastructure/database/prisma';
import { createStudentAtomic, upsertSheetStudents } from '../repositories/student-repo';
import type { CreateStudentInput } from '../types';

export type { CreateStudentInput };

export async function createStudent(studentData: CreateStudentInput) {
  return createStudentAtomic(studentData);
}

export async function syncStudentsFromSheet(
  students: Array<{
    registerNumber?: string;
    name?: string;
    department?: string;
    year?: string | number;
    section?: string;
    cgpa?: string | number | null;
  }>
) {
  return upsertSheetStudents(students);
}

async function upsertStudentProfileFields(
  studentId: string,
  profileUpdates: Omit<Prisma.StudentProfileUncheckedCreateInput, 'studentId'>,
  tx: Prisma.TransactionClient = prisma
) {
  const existing = await tx.studentProfile.findFirst({
    where: { studentId },
    select: { id: true },
  });

  if (existing) {
    await tx.studentProfile.update({
      where: { id: existing.id },
      data: { ...profileUpdates, updatedAt: new Date() },
    });
  } else {
    await tx.studentProfile.create({
      data: {
        ...profileUpdates,
        studentId,
        updatedAt: new Date(),
      },
    });
  }
}

function parseFiniteFloat(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const parsed = Number.parseFloat(String(val));
  return Number.isFinite(parsed) ? parsed : null;
}

function parseSpecializations(raw: unknown): Prisma.InputJsonValue {
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as Prisma.InputJsonValue;
    } catch {
      return raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean) as Prisma.InputJsonValue;
    }
  }
  return raw as Prisma.InputJsonValue;
}

export async function syncStudentRow(studentId: string, updatedFields: Record<string, any>) {
  return prisma.$transaction(async (tx) => {
    const student = await tx.student.findFirst({
      where: { id: studentId, deletedAt: null },
      select: { userId: true },
    });

    if (!student) {
      throw new AppError('Student not found', 404, 'STUDENT_NOT_FOUND');
    }

    const userUpdates: Prisma.UserUpdateInput = {};
    if ('name' in updatedFields) userUpdates.name = updatedFields.name;
    if ('email' in updatedFields) userUpdates.email = updatedFields.email;
    if ('phone' in updatedFields) userUpdates.phone = updatedFields.phone;

    if (Object.keys(userUpdates).length > 0 && student.userId) {
      await tx.user.update({
        where: { id: student.userId },
        data: userUpdates,
      });
    }

  const studentUpdates: Prisma.StudentUpdateInput = {};
  if ('name' in updatedFields) studentUpdates.name = updatedFields.name;
  if ('regNo' in updatedFields || 'register_number' in updatedFields) {
    studentUpdates.registerNumber =
      updatedFields.regNo !== undefined ? updatedFields.regNo : updatedFields.register_number;
  }
  if ('rollNo' in updatedFields || 'roll_number' in updatedFields) {
    studentUpdates.rollNumber =
      updatedFields.rollNo !== undefined ? updatedFields.rollNo : updatedFields.roll_number;
  }
  if ('gender' in updatedFields) studentUpdates.gender = updatedFields.gender;
  if ('dob' in updatedFields || 'date_of_birth' in updatedFields) {
    const dobVal = updatedFields.dob !== undefined ? updatedFields.dob : updatedFields.date_of_birth;
    studentUpdates.dateOfBirth = dobVal ? new Date(String(dobVal)) : null;
  }
  if ('dept' in updatedFields || 'department' in updatedFields) {
    studentUpdates.department =
      updatedFields.dept !== undefined ? updatedFields.dept : updatedFields.department;
  }
  if ('year' in updatedFields) studentUpdates.year = parseInt(String(updatedFields.year), 10);
  if ('status' in updatedFields) {
    const statusMap: Record<string, string> = {
      Placed: 'placed',
      Unplaced: 'not_placed',
      Applied: 'applied',
      'In-Process': 'applied',
      placed: 'placed',
      unplaced: 'not_placed',
      not_placed: 'not_placed',
      applied: 'applied',
    };
    studentUpdates.placementStatus = statusMap[updatedFields.status] || updatedFields.status;
  }
  if ('backlog_count' in updatedFields) {
    studentUpdates.activeArrears = parseInt(String(updatedFields.backlog_count), 10) || 0;
  }
  if ('active_arrears' in updatedFields) {
    studentUpdates.activeArrears = parseInt(String(updatedFields.active_arrears), 10) || 0;
  }
  if ('history_of_arrears' in updatedFields || 'history_of_backlogs' in updatedFields) {
    studentUpdates.historyOfBacklogs = Boolean(
      updatedFields.history_of_arrears ?? updatedFields.history_of_backlogs
    );
  }
  if ('cgpa' in updatedFields) studentUpdates.cgpa = parseFloat(String(updatedFields.cgpa));
  if ('tenth_score' in updatedFields) studentUpdates.tenthScore = parseFloat(String(updatedFields.tenth_score));
  if ('twelfth_score' in updatedFields) studentUpdates.twelfthScore = parseFloat(String(updatedFields.twelfth_score));
  if ('diploma_score' in updatedFields) {
    studentUpdates.diplomaScore =
      updatedFields.diploma_score !== '' ? parseFloat(String(updatedFields.diploma_score)) : null;
  }
  if ('address' in updatedFields) studentUpdates.address = updatedFields.address;
  if ('permanent_address' in updatedFields) studentUpdates.permanentAddress = updatedFields.permanent_address;
  if ('city' in updatedFields) studentUpdates.city = updatedFields.city;
  if ('state' in updatedFields) studentUpdates.state = updatedFields.state;
  if ('pincode' in updatedFields) studentUpdates.pincode = updatedFields.pincode;
  if ('college_email' in updatedFields || 'email' in updatedFields) {
    studentUpdates.collegeEmail = updatedFields.college_email || updatedFields.email;
  }
  if ('personal_email' in updatedFields || 'personalEmail' in updatedFields) {
    studentUpdates.personalEmail = updatedFields.personal_email || updatedFields.personalEmail;
  }
  if ('phone' in updatedFields) studentUpdates.phone = updatedFields.phone;

    if (Object.keys(studentUpdates).length > 0) {
      await tx.student.update({
        where: { id: studentId },
        data: { ...studentUpdates, updatedAt: new Date() },
      });
    }

  const profileUpdates: Omit<Prisma.StudentProfileUncheckedCreateInput, 'studentId'> = {};
  let hasProfileChanges = false;

  if ('completeness' in updatedFields) {
    profileUpdates.profileCompletion = parseInt(String(updatedFields.completeness), 10) || 0;
    hasProfileChanges = true;
  }
  if ('verification' in updatedFields) {
    const verMap: Record<string, string> = {
      Verified: 'verified',
      Pending: 'pending',
      Rejected: 'rejected',
      verified: 'verified',
      pending: 'pending',
      rejected: 'rejected',
    };
    profileUpdates.verificationStatus = verMap[updatedFields.verification] || updatedFields.verification;
    hasProfileChanges = true;
  }
  if ('leetcode' in updatedFields) {
    profileUpdates.leetcodeCount = parseInt(String(updatedFields.leetcode), 10) || 0;
    hasProfileChanges = true;
  }
  if ('specializations' in updatedFields) {
    profileUpdates.specializations = parseSpecializations(updatedFields.specializations);
    hasProfileChanges = true;
  }

    if (hasProfileChanges) {
      await upsertStudentProfileFields(studentId, profileUpdates, tx);
    }

    return { id: studentId, success: true };
  });
}

export async function updateStudentVerification(studentId: string, status: 'verified' | 'pending' | 'rejected') {
  await upsertStudentProfileFields(studentId, { verificationStatus: status });
  return { id: studentId, verification_status: status };
}

export async function flagStudent(studentId: string, reason: string) {
  void reason;
  await upsertStudentProfileFields(studentId, { verificationStatus: 'rejected' });
  return { id: studentId, verification_status: 'rejected' };
}

function sanitizeProfileUrl(val: unknown): string | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val !== 'string') {
    throw new AppError('Invalid URL format.', 400, 'VALIDATION_ERROR');
  }
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) return trimmed;
  const normalized = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new AppError('URL must use http or https protocol.', 400, 'VALIDATION_ERROR');
    }
    return normalized;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError('Invalid URL format.', 400, 'VALIDATION_ERROR');
  }
}

export const STUDENT_EDITABLE_PROFILE_FIELDS = new Set<string>([
  'address',
  'permanent_address',
  'city',
  'state',
  'pincode',
  'personal_email',
  'phone',
  'placement_interest',
  'preferred_roles',
  'preferred_locations',
  'specializations',
  'github_url',
  'linkedin_url',
  'portfolio_url',
  'resume_url',
  'notes',
  'leetcode_count',
  'leetcode_last_fetched',
]);

const STUDENT_PROFILE_KEY_ALIASES: Record<string, string> = {
  personalEmail: 'personal_email',
  leetcode: 'leetcode_count',
};

export function sanitizeStudentProfilePayload(rawPayload: unknown): Record<string, unknown> {
  if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
    return {};
  }
  const sanitized: Record<string, unknown> = {};
  for (const [rawKey, value] of Object.entries(rawPayload as Record<string, unknown>)) {
    const normalizedKey = STUDENT_PROFILE_KEY_ALIASES[rawKey] ?? rawKey;
    if (STUDENT_EDITABLE_PROFILE_FIELDS.has(normalizedKey)) {
      sanitized[normalizedKey] = value;
    }
  }
  return sanitized;
}

export async function updateStudentProfile(
  studentId: string,
  profileData: Record<string, any>,
  options?: { isPrivilegedStaff?: boolean }
) {
  const effectiveData = options?.isPrivilegedStaff
    ? profileData
    : sanitizeStudentProfilePayload(profileData);

  return prisma.$transaction(async (tx) => {
    const studentRecord = await tx.student.findFirst({
      where: { id: studentId, deletedAt: null },
      select: { userId: true },
    });

    if (!studentRecord) {
      throw new AppError('Student not found.', 404, 'STUDENT_NOT_FOUND');
    }

    const userUpdates: Prisma.UserUpdateInput = {};
    if (effectiveData.name) userUpdates.name = effectiveData.name;
    if (effectiveData.email || effectiveData.college_email) {
      userUpdates.email = String(effectiveData.email || effectiveData.college_email).trim().toLowerCase();
    }
    if (Object.keys(userUpdates).length > 0 && studentRecord.userId) {
      await tx.user.update({
        where: { id: studentRecord.userId },
        data: userUpdates,
      });
    }

  const studentUpdates: Prisma.StudentUpdateInput = {};
  if (effectiveData.name) studentUpdates.name = effectiveData.name;
  if (effectiveData.department || effectiveData.dept) {
    studentUpdates.department = effectiveData.department || effectiveData.dept;
  }
  if (effectiveData.year) studentUpdates.year = parseInt(String(effectiveData.year), 10);
  if (effectiveData.gender) studentUpdates.gender = effectiveData.gender;
  if (effectiveData.date_of_birth !== undefined || effectiveData.dob !== undefined) {
    const dobVal = effectiveData.date_of_birth !== undefined ? effectiveData.date_of_birth : effectiveData.dob;
    studentUpdates.dateOfBirth = dobVal ? new Date(String(dobVal)) : null;
  }
  if (effectiveData.roll_number !== undefined || effectiveData.rollNo !== undefined) {
    studentUpdates.rollNumber =
      effectiveData.roll_number !== undefined ? effectiveData.roll_number : effectiveData.rollNo;
  }
  if (effectiveData.register_number || effectiveData.regNo) {
    studentUpdates.registerNumber = effectiveData.register_number || effectiveData.regNo;
  }

    if (effectiveData.cgpa !== undefined) {
      const parsedCgpa = parseFiniteFloat(effectiveData.cgpa);
      if (parsedCgpa !== null) studentUpdates.cgpa = parsedCgpa;
    }
    if (effectiveData.tenth_score !== undefined) {
      studentUpdates.tenthScore = parseFiniteFloat(effectiveData.tenth_score);
    }
    if (effectiveData.twelfth_score !== undefined) {
      studentUpdates.twelfthScore = parseFiniteFloat(effectiveData.twelfth_score);
    }
    if (effectiveData.diploma_score !== undefined) {
      studentUpdates.diplomaScore = parseFiniteFloat(effectiveData.diploma_score);
    }
  if (effectiveData.active_arrears !== undefined) {
    studentUpdates.activeArrears = parseInt(String(effectiveData.active_arrears), 10) || 0;
  }
  if (effectiveData.history_of_arrears !== undefined || effectiveData.history_of_backlogs !== undefined) {
    studentUpdates.historyOfBacklogs = Boolean(
      effectiveData.history_of_arrears ?? effectiveData.history_of_backlogs
    );
  }
  if (effectiveData.semester_cgpa !== undefined) {
    studentUpdates.semesterCgpa = effectiveData.semester_cgpa as Prisma.InputJsonValue;
    if (effectiveData.cgpa === undefined) {
      const vals = Object.values(effectiveData.semester_cgpa as Record<string, number>)
        .map(Number)
        .filter((v) => !isNaN(v) && v > 0);
      if (vals.length > 0) {
        studentUpdates.cgpa = parseFloat((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2));
      }
    }
  }

  if (effectiveData.address !== undefined) studentUpdates.address = effectiveData.address;
  if (effectiveData.permanent_address !== undefined) studentUpdates.permanentAddress = effectiveData.permanent_address;
  if (effectiveData.city !== undefined) studentUpdates.city = effectiveData.city;
  if (effectiveData.state !== undefined) studentUpdates.state = effectiveData.state;
  if (effectiveData.pincode !== undefined) studentUpdates.pincode = effectiveData.pincode;
  if (effectiveData.college_email !== undefined || effectiveData.email !== undefined) {
    studentUpdates.collegeEmail = effectiveData.college_email || effectiveData.email;
  }
  if (effectiveData.personal_email !== undefined || effectiveData.personalEmail !== undefined) {
    studentUpdates.personalEmail = effectiveData.personal_email || effectiveData.personalEmail;
  }
  if (effectiveData.phone !== undefined) studentUpdates.phone = effectiveData.phone;

    if (Object.keys(studentUpdates).length > 0) {
      await tx.student.update({
        where: { id: studentId },
        data: { ...studentUpdates, updatedAt: new Date() },
      });
    }

  const profileUpdates: Omit<Prisma.StudentProfileUncheckedCreateInput, 'studentId'> = {};
  let hasProfileChanges = false;

  if (effectiveData.leetcode !== undefined || effectiveData.leetcode_count !== undefined) {
    const rawCount = parseInt(String(effectiveData.leetcode ?? effectiveData.leetcode_count), 10) || 0;
    profileUpdates.leetcodeCount = Math.max(0, Math.min(10_000, rawCount));
    hasProfileChanges = true;
  }
  if (effectiveData.specializations !== undefined) {
    profileUpdates.specializations = parseSpecializations(effectiveData.specializations);
    hasProfileChanges = true;
  }
  if (effectiveData.linkedin_url !== undefined) {
    profileUpdates.linkedinUrl = sanitizeProfileUrl(effectiveData.linkedin_url);
    hasProfileChanges = true;
  }
  if (effectiveData.github_url !== undefined) {
    profileUpdates.githubUrl = sanitizeProfileUrl(effectiveData.github_url);
    hasProfileChanges = true;
  }
  if (effectiveData.portfolio_url !== undefined) {
    profileUpdates.portfolioUrl = sanitizeProfileUrl(effectiveData.portfolio_url);
    hasProfileChanges = true;
  }
  if (effectiveData.resume_url !== undefined) {
    profileUpdates.resumeUrl = sanitizeProfileUrl(effectiveData.resume_url);
    hasProfileChanges = true;
  }
  if (effectiveData.notes !== undefined) {
    profileUpdates.notes = effectiveData.notes;
    hasProfileChanges = true;
  }
  if (effectiveData.placement_interest !== undefined) {
    profileUpdates.placementInterest = effectiveData.placement_interest;
    hasProfileChanges = true;
  }
  if (effectiveData.preferred_roles !== undefined) {
    profileUpdates.preferredRoles = effectiveData.preferred_roles as Prisma.InputJsonValue;
    hasProfileChanges = true;
  }
  if (effectiveData.preferred_locations !== undefined) {
    profileUpdates.preferredLocations = effectiveData.preferred_locations as Prisma.InputJsonValue;
    hasProfileChanges = true;
  }
  if (effectiveData.placement_group !== undefined || effectiveData.work_mode_preference !== undefined) {
    profileUpdates.workModePreference = effectiveData.placement_group ?? effectiveData.work_mode_preference;
    hasProfileChanges = true;
  }

    if (hasProfileChanges) {
      await upsertStudentProfileFields(studentId, profileUpdates, tx);
    }

    return { success: true };
  });
}

export async function updateProfilePicture(userId: string, avatarUrl: string) {
  const safeAvatarUrl = sanitizeProfileUrl(avatarUrl);
  await prisma.user.update({
    where: { id: userId },
    data: { avatarUrl: safeAvatarUrl },
  });
  return { id: userId, avatar_url: safeAvatarUrl };
}
