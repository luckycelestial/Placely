import 'server-only';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/infrastructure/database/prisma';
import { getSystemSettings } from '@/modules/administration/server';
import { parseSeceStudentEmail } from '@/shared/utils/email-parser';
import type { RawStudentInput } from '../types';

export type { RawStudentInput };

export async function bulkCreateStudents(studentsData: RawStudentInput[]) {
  if (!studentsData || studentsData.length === 0) return [];

  const settings = await getSystemSettings();
  const isCompleted = settings.isAcademicYearCompleted;
  const cy = new Date().getFullYear();
  const referenceYear = isCompleted ? cy + 1 : cy;

  const processedStudents: RawStudentInput[] = studentsData
    .map((s) => {
      const regNo = String(s.register_number || s.regNo || '').trim();
      const rawEmail = s.email || s.college_email;
      const email = rawEmail ? String(rawEmail).trim().toLowerCase() : '';
      const parsedEmail = email ? parseSeceStudentEmail(email) : null;
      const name = s.name ? String(s.name).trim() : parsedEmail?.name || `Student ${regNo}`;
      const department = String(s.department || s.dept || parsedEmail?.department || 'General');
      const year = s.year || parsedEmail?.graduationYear;
      return {
        ...s,
        register_number: regNo,
        email,
        name,
        department,
        year,
      };
    })
    .filter((s) => Boolean(s.register_number));

  if (processedStudents.length === 0) return [];

  const emails = Array.from(new Set(processedStudents.map((s) => s.email).filter(Boolean) as string[]));
  const userMap = new Map<string, string>();
  if (emails.length > 0) {
    const existingUsers = await prisma.user.findMany({
      where: { email: { in: emails } },
      select: { id: true, email: true },
    });
    existingUsers.forEach((u) => userMap.set(u.email.toLowerCase(), u.id));

    const studentsNeedUser = processedStudents.filter((s) => s.email && !userMap.has(s.email.toLowerCase()));
    const uniqueNewUsers = new Map<string, RawStudentInput>();
    for (const s of studentsNeedUser) {
      if (s.email && !uniqueNewUsers.has(s.email)) {
        uniqueNewUsers.set(s.email, s);
      }
    }

    if (uniqueNewUsers.size > 0) {
      const createdUsers = await prisma.user.createManyAndReturn({
        data: Array.from(uniqueNewUsers.values()).map((s) => ({
          name: s.name || 'Student',
          email: s.email!,
          role: 'student',
          status: 'active',
          phone: s.phone ? String(s.phone) : null,
        })),
        select: { id: true, email: true },
      });

      createdUsers.forEach((u) => userMap.set(u.email.toLowerCase(), u.id));
    }
  }

  const studentsPayload = processedStudents
    .map((s) => {
      const userId = s.email ? (userMap.get(s.email.toLowerCase()) ?? null) : null;

      let dbYear = parseInt(String(s.year || '0'), 10);
      if (!isNaN(dbYear) && dbYear >= 1 && dbYear <= 4) {
        dbYear = referenceYear + 4 - dbYear;
      }

      const semObj = s.semester_cgpa || {};
      const semVals = Object.values(semObj).map(Number).filter((v: number) => !isNaN(v) && v > 0);
      const aggregateCgpa =
        semVals.length > 0
          ? parseFloat((semVals.reduce((a: number, b: number) => a + b, 0) / semVals.length).toFixed(2))
          : s.cgpa
            ? parseFloat(String(s.cgpa))
            : null;

      const historyRaw = String(s.history_of_arrears || s.history_of_backlogs || s.historyOfBacklogs || '').toLowerCase();
      const historyVal = ['true', '1', 'yes'].includes(historyRaw);
      const activeArrears =
        s.active_arrears !== undefined
          ? parseInt(String(s.active_arrears), 10)
          : s.backlog_count
            ? parseInt(String(s.backlog_count), 10)
            : 0;
      const dobRaw = s.date_of_birth || s.dob;

      return {
        userId,
        name: s.name || null,
        registerNumber: String(s.register_number || s.regNo),
        rollNumber: s.roll_number || s.rollNo ? String(s.roll_number || s.rollNo) : null,
        gender: s.gender ? String(s.gender) : null,
        dateOfBirth: dobRaw ? new Date(String(dobRaw)) : null,
        department: String(s.department || s.dept || 'General'),
        year: isNaN(dbYear) || dbYear === 0 ? referenceYear + 3 : dbYear,
        section: s.section ? String(s.section) : null,
        placementStatus: 'not_placed',
        collegeEmail: s.email || null,
        personalEmail: s.personal_email || s.personalEmail || null,
        phone: s.phone ? String(s.phone) : null,
        address: s.address ? String(s.address) : null,
        permanentAddress: s.permanent_address ? String(s.permanent_address) : null,
        city: s.city ? String(s.city) : null,
        state: s.state ? String(s.state) : null,
        pincode: s.pincode ? String(s.pincode) : null,
        cgpa: aggregateCgpa,
        tenthScore: s.tenth_score ? parseFloat(String(s.tenth_score)) : null,
        twelfthScore: s.twelfth_score ? parseFloat(String(s.twelfth_score)) : null,
        diplomaScore: s.diploma_score ? parseFloat(String(s.diploma_score)) : null,
        activeArrears: isNaN(activeArrears) ? 0 : activeArrears,
        historyOfBacklogs: historyVal || activeArrears > 0,
        semesterCgpa: semObj && Object.keys(semObj).length > 0 ? (semObj as Prisma.InputJsonValue) : undefined,
      };
    })
    .filter((s): s is NonNullable<typeof s> => Boolean(s));

  if (studentsPayload.length === 0) return [];

  const userIds = Array.from(new Set(studentsPayload.map((s) => s.userId).filter(Boolean) as string[]));
  const regNos = Array.from(new Set(studentsPayload.map((s) => s.registerNumber)));
  const rollNos = Array.from(new Set(studentsPayload.map((s) => s.rollNumber).filter(Boolean) as string[]));
  const collegeEmails = Array.from(
    new Set(studentsPayload.map((s) => s.collegeEmail?.toLowerCase()).filter(Boolean) as string[])
  );

  const existingStudents = await prisma.student.findMany({
    where: {
      deletedAt: null,
      OR: [
        { registerNumber: { in: regNos } },
        ...(rollNos.length > 0 ? [{ rollNumber: { in: rollNos } }] : []),
        ...(userIds.length > 0 ? [{ userId: { in: userIds } }] : []),
        ...(collegeEmails.length > 0 ? [{ collegeEmail: { in: collegeEmails } }] : []),
      ],
    },
    select: { id: true, userId: true, registerNumber: true, rollNumber: true, collegeEmail: true },
  });

  const existingByUserId = new Map<string, (typeof existingStudents)[number]>();
  const existingByRegNo = new Map<string, (typeof existingStudents)[number]>();
  const existingByRollNo = new Map<string, (typeof existingStudents)[number]>();
  const existingByEmail = new Map<string, (typeof existingStudents)[number]>();
  for (const st of existingStudents) {
    if (st.userId) existingByUserId.set(st.userId, st);
    existingByRegNo.set(st.registerNumber, st);
    if (st.rollNumber) existingByRollNo.set(st.rollNumber, st);
    if (st.collegeEmail) existingByEmail.set(st.collegeEmail.toLowerCase(), st);
  }

  const toCreate: typeof studentsPayload = [];
  const upsertedStudents: Array<{
    id: string;
    userId: string | null;
    name: string | null;
    registerNumber: string;
    rollNumber: string | null;
    department: string;
    year: number;
    section: string | null;
    placementStatus: string;
    collegeEmail: string | null;
    cgpa: Prisma.Decimal | null;
    createdAt: Date;
    updatedAt: Date;
  }> = [];

  for (const payload of studentsPayload) {
    const match =
      existingByRegNo.get(payload.registerNumber) ??
      (payload.rollNumber ? existingByRollNo.get(payload.rollNumber) : undefined) ??
      (payload.userId ? existingByUserId.get(payload.userId) : undefined) ??
      (payload.collegeEmail ? existingByEmail.get(payload.collegeEmail.toLowerCase()) : undefined);

    if (match) {
      const resolvedUserId = payload.userId ?? match.userId ?? null;
      const updated = await prisma.student.update({
        where: { id: match.id },
        data: {
          userId: resolvedUserId ?? undefined,
          registerNumber: payload.registerNumber,
          rollNumber: payload.rollNumber ?? undefined,
          name: payload.name ?? undefined,
          department: payload.department,
          year: payload.year,
          section: payload.section ?? undefined,
          collegeEmail: payload.collegeEmail ?? undefined,
          personalEmail: payload.personalEmail ?? undefined,
          phone: payload.phone ?? undefined,
          gender: payload.gender ?? undefined,
          dateOfBirth: payload.dateOfBirth ?? undefined,
          address: payload.address ?? undefined,
          permanentAddress: payload.permanentAddress ?? undefined,
          city: payload.city ?? undefined,
          state: payload.state ?? undefined,
          pincode: payload.pincode ?? undefined,
          cgpa: payload.cgpa ?? undefined,
          tenthScore: payload.tenthScore ?? undefined,
          twelfthScore: payload.twelfthScore ?? undefined,
          diplomaScore: payload.diplomaScore ?? undefined,
          activeArrears: payload.activeArrears,
          historyOfBacklogs: payload.historyOfBacklogs,
          ...(payload.semesterCgpa !== undefined ? { semesterCgpa: payload.semesterCgpa } : {}),
        },
        select: {
          id: true,
          userId: true,
          name: true,
          registerNumber: true,
          rollNumber: true,
          department: true,
          year: true,
          section: true,
          placementStatus: true,
          collegeEmail: true,
          cgpa: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      if (payload.name && resolvedUserId) {
        await prisma.user.update({
          where: { id: resolvedUserId },
          data: { name: payload.name },
        });
      }
      upsertedStudents.push(updated);
    } else {
      toCreate.push(payload);
    }
  }

  const createdStudents =
    toCreate.length > 0
      ? await prisma.student.createManyAndReturn({
          data: toCreate,
        })
      : [];

  const allStudents = [...upsertedStudents, ...createdStudents];
  const studentMap = new Map<string, string>();
  allStudents.forEach((s) => studentMap.set(s.registerNumber, s.id));

  const profilesPayload = processedStudents
    .map((s) => {
      const regNo = String(s.register_number || s.regNo || '');
      const studentId = studentMap.get(regNo);
      if (!studentId) return null;

      const hasProfile =
        s.linkedin_url ||
        s.github_url ||
        s.portfolio_url ||
        s.resume_url ||
        s.placement_interest ||
        s.work_mode_preference;
      if (!hasProfile) return null;

      return {
        studentId,
        linkedinUrl: s.linkedin_url ? String(s.linkedin_url) : null,
        githubUrl: s.github_url ? String(s.github_url) : null,
        portfolioUrl: s.portfolio_url ? String(s.portfolio_url) : null,
        resumeUrl: s.resume_url ? String(s.resume_url) : null,
        placementInterest: s.placement_interest ? String(s.placement_interest) : null,
        workModePreference: s.work_mode_preference ? String(s.work_mode_preference) : null,
        preferredRoles: (s.preferred_roles ?? undefined) as Prisma.InputJsonValue | undefined,
        preferredLocations: (s.preferred_locations ?? undefined) as Prisma.InputJsonValue | undefined,
        specializations: (s.specializations ?? undefined) as Prisma.InputJsonValue | undefined,
      };
    })
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  if (profilesPayload.length > 0) {
    try {
      const existingProfiles = await prisma.studentProfile.findMany({
        where: { studentId: { in: profilesPayload.map((p) => p.studentId) } },
        select: { id: true, studentId: true },
      });
      const profileByStudentId = new Map(existingProfiles.map((p) => [p.studentId, p.id]));
      const profilesToCreate = profilesPayload.filter((p) => !profileByStudentId.has(p.studentId));
      const profilesToUpdate = profilesPayload.filter((p) => profileByStudentId.has(p.studentId));

      if (profilesToCreate.length > 0) {
        await prisma.studentProfile.createMany({ data: profilesToCreate });
      }
      for (const prof of profilesToUpdate) {
        const profileId = profileByStudentId.get(prof.studentId)!;
        await prisma.studentProfile.update({
          where: { id: profileId },
          data: {
            linkedinUrl: prof.linkedinUrl ?? undefined,
            githubUrl: prof.githubUrl ?? undefined,
            portfolioUrl: prof.portfolioUrl ?? undefined,
            resumeUrl: prof.resumeUrl ?? undefined,
            placementInterest: prof.placementInterest ?? undefined,
            workModePreference: prof.workModePreference ?? undefined,
            ...(prof.preferredRoles !== undefined ? { preferredRoles: prof.preferredRoles } : {}),
            ...(prof.preferredLocations !== undefined ? { preferredLocations: prof.preferredLocations } : {}),
            ...(prof.specializations !== undefined ? { specializations: prof.specializations } : {}),
          },
        });
      }
    } catch (profilesError) {
      console.error('Error upserting student profiles in bulkCreateStudents:', profilesError);
    }
  }

  return allStudents.map((s) => ({
    id: s.id,
    user_id: s.userId,
    name: s.name,
    register_number: s.registerNumber,
    roll_number: s.rollNumber,
    department: s.department,
    year: s.year,
    section: s.section,
    placement_status: s.placementStatus,
    cgpa: s.cgpa !== null ? Number(s.cgpa) : null,
    created_at: s.createdAt.toISOString(),
    updated_at: s.updatedAt.toISOString(),
  }));
}

export async function bulkUploadResults(resultsData: Record<string, any>[]) {
  if (!resultsData || resultsData.length === 0) return [];

  const regNos = resultsData.map((r) => r.regNo || r.register_number).filter(Boolean) as string[];
  const students = await prisma.student.findMany({
    where: { registerNumber: { in: regNos } },
    select: { id: true, registerNumber: true },
  });

  const studentMap = new Map<string, string>();
  students.forEach((s) => studentMap.set(s.registerNumber, s.id));

  const updatePromises = resultsData.map(async (res) => {
    const regNo = (res.regNo || res.register_number) as string;
    const studentId = studentMap.get(regNo);
    if (!studentId) return null;

    const backlogs = parseInt(String(res.backlog_count ?? res.active_arrears ?? 0), 10);
    const updateData: Prisma.StudentUpdateInput = {
      updatedAt: new Date(),
    };
    if (res.cgpa !== undefined && res.cgpa !== '') updateData.cgpa = parseFloat(String(res.cgpa));
    if (res.tenth_score !== undefined && res.tenth_score !== '') {
      updateData.tenthScore = parseFloat(String(res.tenth_score));
    }
    if (res.twelfth_score !== undefined && res.twelfth_score !== '') {
      updateData.twelfthScore = parseFloat(String(res.twelfth_score));
    }
    if (res.diploma_score !== undefined && res.diploma_score !== '') {
      updateData.diplomaScore = parseFloat(String(res.diploma_score));
    }
    if (!isNaN(backlogs)) {
      updateData.activeArrears = backlogs;
      if (backlogs > 0) updateData.historyOfBacklogs = true;
    }

    try {
      const updated = await prisma.student.update({
        where: { id: studentId },
        data: updateData,
      });
      return {
        id: updated.id,
        register_number: updated.registerNumber,
        cgpa: updated.cgpa !== null ? Number(updated.cgpa) : null,
        active_arrears: updated.activeArrears,
      };
    } catch (error) {
      console.error("Error updating student:", regNo, error);
      return null;
    }
  });

  const results = await Promise.all(updatePromises);
  return results.filter(Boolean);
}
