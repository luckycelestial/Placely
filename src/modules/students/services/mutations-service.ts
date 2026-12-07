import 'server-only';
import type { Prisma } from '@prisma/client';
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
  profileUpdates: Omit<Prisma.StudentProfileUncheckedCreateInput, 'studentId'>
) {
  const existing = await prisma.studentProfile.findFirst({
    where: { studentId },
    select: { id: true },
  });

  if (existing) {
    await prisma.studentProfile.update({
      where: { id: existing.id },
      data: { ...profileUpdates, updatedAt: new Date() },
    });
  } else {
    await prisma.studentProfile.create({
      data: {
        ...profileUpdates,
        studentId,
        updatedAt: new Date(),
      },
    });
  }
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
  const student = await prisma.student.findUnique({
    where: { id: studentId },
    select: { userId: true },
  });

  if (!student) {
    throw new Error('Student not found');
  }

  const userUpdates: Prisma.UserUpdateInput = {};
  if ('name' in updatedFields) userUpdates.name = updatedFields.name;
  if ('email' in updatedFields) userUpdates.email = updatedFields.email;
  if ('phone' in updatedFields) userUpdates.phone = updatedFields.phone;

  if (Object.keys(userUpdates).length > 0 && student.userId) {
    await prisma.user.update({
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
    await prisma.student.update({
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
    await upsertStudentProfileFields(studentId, profileUpdates);
  }

  return { id: studentId, success: true };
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

export async function updateStudentProfile(studentId: string, profileData: Record<string, any>) {
  const studentRecord = await prisma.student.findUnique({
    where: { id: studentId },
    select: { userId: true },
  });

  const userUpdates: Prisma.UserUpdateInput = {};
  if (profileData.name) userUpdates.name = profileData.name;
  if (profileData.email || profileData.college_email) {
    userUpdates.email = String(profileData.email || profileData.college_email).trim().toLowerCase();
  }
  if (Object.keys(userUpdates).length > 0 && studentRecord?.userId) {
    await prisma.user.update({
      where: { id: studentRecord.userId },
      data: userUpdates,
    });
  }

  const studentUpdates: Prisma.StudentUpdateInput = {};
  if (profileData.name) studentUpdates.name = profileData.name;
  if (profileData.department || profileData.dept) {
    studentUpdates.department = profileData.department || profileData.dept;
  }
  if (profileData.year) studentUpdates.year = parseInt(String(profileData.year), 10);
  if (profileData.gender) studentUpdates.gender = profileData.gender;
  if (profileData.date_of_birth !== undefined || profileData.dob !== undefined) {
    const dobVal = profileData.date_of_birth !== undefined ? profileData.date_of_birth : profileData.dob;
    studentUpdates.dateOfBirth = dobVal ? new Date(String(dobVal)) : null;
  }
  if (profileData.roll_number !== undefined || profileData.rollNo !== undefined) {
    studentUpdates.rollNumber =
      profileData.roll_number !== undefined ? profileData.roll_number : profileData.rollNo;
  }
  if (profileData.register_number || profileData.regNo) {
    studentUpdates.registerNumber = profileData.register_number || profileData.regNo;
  }

  if (profileData.cgpa !== undefined) studentUpdates.cgpa = parseFloat(String(profileData.cgpa));
  if (profileData.tenth_score !== undefined) {
    studentUpdates.tenthScore = parseFloat(String(profileData.tenth_score)) || null;
  }
  if (profileData.twelfth_score !== undefined) {
    studentUpdates.twelfthScore = parseFloat(String(profileData.twelfth_score)) || null;
  }
  if (profileData.diploma_score !== undefined) {
    studentUpdates.diplomaScore = profileData.diploma_score ? parseFloat(String(profileData.diploma_score)) : null;
  }
  if (profileData.active_arrears !== undefined) {
    studentUpdates.activeArrears = parseInt(String(profileData.active_arrears), 10) || 0;
  }
  if (profileData.history_of_arrears !== undefined || profileData.history_of_backlogs !== undefined) {
    studentUpdates.historyOfBacklogs = Boolean(
      profileData.history_of_arrears ?? profileData.history_of_backlogs
    );
  }
  if (profileData.semester_cgpa !== undefined) {
    studentUpdates.semesterCgpa = profileData.semester_cgpa as Prisma.InputJsonValue;
    if (profileData.cgpa === undefined) {
      const vals = Object.values(profileData.semester_cgpa as Record<string, number>)
        .map(Number)
        .filter((v) => !isNaN(v) && v > 0);
      if (vals.length > 0) {
        studentUpdates.cgpa = parseFloat((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2));
      }
    }
  }

  if (profileData.address !== undefined) studentUpdates.address = profileData.address;
  if (profileData.permanent_address !== undefined) studentUpdates.permanentAddress = profileData.permanent_address;
  if (profileData.city !== undefined) studentUpdates.city = profileData.city;
  if (profileData.state !== undefined) studentUpdates.state = profileData.state;
  if (profileData.pincode !== undefined) studentUpdates.pincode = profileData.pincode;
  if (profileData.college_email !== undefined || profileData.email !== undefined) {
    studentUpdates.collegeEmail = profileData.college_email || profileData.email;
  }
  if (profileData.personal_email !== undefined || profileData.personalEmail !== undefined) {
    studentUpdates.personalEmail = profileData.personal_email || profileData.personalEmail;
  }
  if (profileData.phone !== undefined) studentUpdates.phone = profileData.phone;

  if (Object.keys(studentUpdates).length > 0) {
    await prisma.student.update({
      where: { id: studentId },
      data: { ...studentUpdates, updatedAt: new Date() },
    });
  }

  const profileUpdates: Omit<Prisma.StudentProfileUncheckedCreateInput, 'studentId'> = {};
  let hasProfileChanges = false;

  if (profileData.leetcode !== undefined || profileData.leetcode_count !== undefined) {
    profileUpdates.leetcodeCount =
      parseInt(String(profileData.leetcode ?? profileData.leetcode_count), 10) || 0;
    hasProfileChanges = true;
  }
  if (profileData.specializations !== undefined) {
    profileUpdates.specializations = parseSpecializations(profileData.specializations);
    hasProfileChanges = true;
  }
  if (profileData.linkedin_url !== undefined) {
    profileUpdates.linkedinUrl = profileData.linkedin_url;
    hasProfileChanges = true;
  }
  if (profileData.github_url !== undefined) {
    profileUpdates.githubUrl = profileData.github_url;
    hasProfileChanges = true;
  }
  if (profileData.portfolio_url !== undefined) {
    profileUpdates.portfolioUrl = profileData.portfolio_url;
    hasProfileChanges = true;
  }
  if (profileData.resume_url !== undefined) {
    profileUpdates.resumeUrl = profileData.resume_url;
    hasProfileChanges = true;
  }
  if (profileData.notes !== undefined) {
    profileUpdates.notes = profileData.notes;
    hasProfileChanges = true;
  }
  if (profileData.placement_interest !== undefined) {
    profileUpdates.placementInterest = profileData.placement_interest;
    hasProfileChanges = true;
  }
  if (profileData.preferred_roles !== undefined) {
    profileUpdates.preferredRoles = profileData.preferred_roles as Prisma.InputJsonValue;
    hasProfileChanges = true;
  }
  if (profileData.preferred_locations !== undefined) {
    profileUpdates.preferredLocations = profileData.preferred_locations as Prisma.InputJsonValue;
    hasProfileChanges = true;
  }
  if (profileData.placement_group !== undefined || profileData.work_mode_preference !== undefined) {
    profileUpdates.workModePreference = profileData.placement_group ?? profileData.work_mode_preference;
    hasProfileChanges = true;
  }

  if (hasProfileChanges) {
    await upsertStudentProfileFields(studentId, profileUpdates);
  }

  return { success: true };
}

export async function updateProfilePicture(userId: string, avatarUrl: string) {
  await prisma.user.update({
    where: { id: userId },
    data: { avatarUrl },
  });
  return { id: userId, avatar_url: avatarUrl };
}
