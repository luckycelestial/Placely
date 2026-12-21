import 'server-only';
import { prisma } from '@/infrastructure/database/prisma';
import type { Prisma, StudentProject } from '@prisma/client';
import type { CreateStudentInput } from '../types';

function normalizeProjectSkills(payload: Record<string, unknown>): Prisma.InputJsonValue | undefined {
  if (payload.skills !== undefined) {
    return payload.skills as Prisma.InputJsonValue;
  }
  if (typeof payload.technologies === 'string') {
    const list = payload.technologies
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return list as Prisma.InputJsonValue;
  }
  if (Array.isArray(payload.technologies)) {
    return payload.technologies as Prisma.InputJsonValue;
  }
  return undefined;
}

function mapProjectToSnake(p: StudentProject) {
  const skillsArr = Array.isArray(p.skills)
    ? p.skills.filter((s): s is string => typeof s === 'string')
    : [];
  return {
    id: p.id,
    student_id: p.studentId,
    title: p.title,
    description: p.description,
    github_url: p.githubUrl,
    live_url: p.liveUrl,
    skills: p.skills,
    technologies: skillsArr.join(', '),
    created_at: p.createdAt.toISOString(),
    updated_at: p.updatedAt.toISOString(),
  };
}

export async function findStudentDirectory(limit: number) {
  const students = await prisma.student.findMany({
    where: { deletedAt: null },
    take: limit,
    orderBy: { registerNumber: 'asc' },
    select: {
      id: true,
      name: true,
      registerNumber: true,
      department: true,
      year: true,
      user: {
        select: {
          name: true,
          avatarUrl: true,
        },
      },
    },
  });

  return students.map((s) => ({
    id: s.id,
    name: s.name || s.user?.name || 'Student',
    registerNumber: s.registerNumber,
    regNo: s.registerNumber,
    department: s.department,
    dept: s.department,
    year: s.year,
    avatarUrl: s.user?.avatarUrl || null,
  }));
}

export async function upsertSheetStudents(
  students: Array<{
    registerNumber?: string;
    name?: string;
    department?: string;
    year?: string | number;
    section?: string;
    cgpa?: string | number | null;
  }>
) {
  return prisma.$transaction(
    async (tx) => {
      const results = [];

      for (const studentData of students) {
        const { registerNumber, name, department, year, section, cgpa } = studentData;
        if (!registerNumber) continue;

        const updateData: Prisma.StudentUpdateInput = {
          name: name || undefined,
          department: department || 'AI&DS',
          year: Number(year) || 2027,
          section: section || undefined,
          cgpa: cgpa !== undefined && cgpa !== null ? Number(cgpa) : undefined,
        };

        const createData: Prisma.StudentCreateInput = {
          registerNumber: String(registerNumber),
          name: name || 'Sheet Student',
          department: department || 'AI&DS',
          year: Number(year) || 2027,
          section: section || 'A',
          cgpa: cgpa !== undefined && cgpa !== null ? Number(cgpa) : undefined,
          placementStatus: 'not_placed',
        };

        const student = await tx.student.upsert({
          where: { registerNumber: String(registerNumber) },
          update: updateData,
          create: createData,
        });

        results.push(student);
      }

      return results;
    },
    { timeout: 30_000 }
  );
}

export async function createStudentAtomic(studentData: CreateStudentInput) {
  const gradYear =
    typeof studentData.year === 'number'
      ? studentData.year
      : parseInt(studentData.year, 10);

  return prisma.$transaction(async (tx) => {
    const normalizedEmail = studentData.email?.trim().toLowerCase() || null;
    let userId: string | null = null;
    if (normalizedEmail) {
      const user = await tx.user.upsert({
        where: { email: normalizedEmail },
        update: { name: studentData.name },
        create: {
          name: studentData.name,
          email: normalizedEmail,
          role: 'student',
          status: 'active',
        },
      });
      userId = user.id;
    }

    const student = await tx.student.create({
      data: {
        userId,
        name: studentData.name,
        registerNumber: studentData.regNo,
        department: studentData.dept,
        year: gradYear,
        placementStatus: 'not_placed',
        collegeEmail: normalizedEmail,
        personalEmail: studentData.personalEmail || studentData.personal_email || null,
      },
    });

    await tx.studentProfile.create({
      data: {
        studentId: student.id,
        profileCompletion: 0,
        verificationStatus: 'verified',
      },
    });

    return {
      id: student.id,
      user_id: student.userId,
      name: student.name,
      register_number: student.registerNumber,
      department: student.department,
      year: student.year,
      placement_status: student.placementStatus,
      college_email: student.collegeEmail,
      personal_email: student.personalEmail,
    };
  });
}

export async function findStudentProjectsByStudentId(studentId: string) {
  const rows = await prisma.studentProject.findMany({
    where: { studentId },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map(mapProjectToSnake);
}

export async function insertStudentProject(payload: Record<string, unknown>) {
  const skills = normalizeProjectSkills(payload);
  const created = await prisma.studentProject.create({
    data: {
      studentId: String(payload.student_id ?? payload.studentId ?? ''),
      title: String(payload.title ?? ''),
      description: (payload.description as string | null | undefined) ?? null,
      githubUrl: (payload.github_url as string | null | undefined) ?? (payload.githubUrl as string | null | undefined) ?? null,
      liveUrl: (payload.live_url as string | null | undefined) ?? (payload.liveUrl as string | null | undefined) ?? null,
      skills,
    },
  });
  return mapProjectToSnake(created);
}

export async function updateStudentProjectById(id: string, payload: Record<string, unknown>) {
  const data: Prisma.StudentProjectUpdateInput = { updatedAt: new Date() };
  if (payload.title !== undefined) data.title = String(payload.title);
  if (payload.description !== undefined) data.description = (payload.description as string | null) ?? null;
  if (payload.github_url !== undefined || payload.githubUrl !== undefined) {
    data.githubUrl = ((payload.github_url ?? payload.githubUrl) as string | null) ?? null;
  }
  if (payload.live_url !== undefined || payload.liveUrl !== undefined) {
    data.liveUrl = ((payload.live_url ?? payload.liveUrl) as string | null) ?? null;
  }
  const normalizedSkills = normalizeProjectSkills(payload);
  if (normalizedSkills !== undefined) {
    data.skills = normalizedSkills;
  }

  const updated = await prisma.studentProject.update({
    where: { id },
    data,
  });
  return mapProjectToSnake(updated);
}

export async function deleteStudentProjectById(id: string) {
  await prisma.studentProject.delete({ where: { id } });
  return { success: true };
}
