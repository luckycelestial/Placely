import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/infrastructure/database/prisma";
import { parseSeceStudentEmail, extractNameFromGoogleDisplayName } from "@/shared/utils/email-parser";
import type { UserRole } from "../types";

export interface DbUserRecord {
  id: string;
  email: string;
  role: string;
  name?: string;
  status?: string;
  studentId?: string;
}

const USER_IDENTITY_SELECT = {
  id: true,
  email: true,
  role: true,
  name: true,
  status: true,
  students: {
    where: { deletedAt: null },
    select: { id: true },
    take: 1,
  },
} as const;

function mapDbUserWithStudent(
  user: {
    id: string;
    email: string;
    role: string;
    name: string;
    status: string;
    students: { id: string }[];
  } | null
): DbUserRecord | null {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    name: user.name,
    status: user.status,
    studentId: user.students[0]?.id,
  };
}

export async function findUserById(userId: string): Promise<DbUserRecord | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: USER_IDENTITY_SELECT,
  });
  return mapDbUserWithStudent(user);
}

export async function findUserByEmail(email: string): Promise<DbUserRecord | null> {
  const user = await prisma.user.findUnique({
    where: { email: email.trim().toLowerCase() },
    select: USER_IDENTITY_SELECT,
  });
  return mapDbUserWithStudent(user);
}

export async function findStudentIdByUserId(userId: string): Promise<string | undefined> {
  const student = await prisma.student.findFirst({
    where: { userId, deletedAt: null },
    select: { id: true },
  });
  return student?.id;
}

export function mapDbRoleToUserRole(dbRole: string | null | undefined): UserRole {
  if (dbRole === "admin") return "admin";
  if (dbRole === "staff") return "staff";
  if (dbRole === "student") return "student";
  return "guest";
}

/**
 * Auto-provisions a `users`, `students`, and `student_profiles` record on first
 * Google OAuth login when the email matches `name[.initial]202xdept@sece.ac.in`.
 * Returns `null` for non-matching emails so unauthorized accounts remain `guest`.
 */
export async function provisionSeceStudentAccount(params: {
  authUserId: string;
  email: string;
  displayName?: string | null;
}): Promise<{ user: DbUserRecord; studentId: string } | null> {
  const parsed = parseSeceStudentEmail(params.email);
  if (!parsed) return null;
  const resolvedName =
    extractNameFromGoogleDisplayName(params.displayName, parsed.department) ?? parsed.name;

  try {
    return await prisma.$transaction(async (tx) => {
      let dbUser = await tx.user.findUnique({
        where: { email: parsed.email },
        select: { id: true, email: true, role: true, name: true, status: true },
      });

      if (dbUser && dbUser.status !== "active") {
        return null;
      }

      if (!dbUser) {
        dbUser = await tx.user.create({
          data: {
            id: params.authUserId,
            email: parsed.email,
            name: resolvedName,
            role: "student",
            status: "active",
          },
          select: { id: true, email: true, role: true, name: true, status: true },
        });
      }

      let student = await tx.student.findFirst({
        where: {
          deletedAt: null,
          OR: [{ userId: dbUser.id }, { collegeEmail: parsed.email }],
        },
        select: { id: true, userId: true },
      });

      if (student && !student.userId) {
        await tx.student.update({
          where: { id: student.id },
          data: { userId: dbUser.id },
        });
      }

      if (!student) {
        const placeholderRegNo = `PENDING-${dbUser.id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
        student = await tx.student.create({
          data: {
            userId: dbUser.id,
            registerNumber: placeholderRegNo,
            name: resolvedName,
            department: parsed.department,
            year: parsed.graduationYear,
            collegeEmail: parsed.email,
            placementStatus: "not_placed",
          },
          select: { id: true, userId: true },
        });

        await tx.studentProfile.create({
          data: {
            studentId: student.id,
            profileCompletion: 0,
            verificationStatus: "pending",
          },
        });
      }

      return { user: dbUser, studentId: student.id };
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const existingUser = await findUserByEmail(parsed.email);
      if (existingUser) {
        const existingStudentId = await findStudentIdByUserId(existingUser.id);
        if (existingStudentId) {
          return { user: existingUser, studentId: existingStudentId };
        }
      }
    }
    throw err;
  }
}
