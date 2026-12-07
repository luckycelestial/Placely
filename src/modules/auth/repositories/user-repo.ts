import "server-only";
import { prisma } from "@/infrastructure/database/prisma";
import type { UserRole } from "../types";

export interface DbUserRecord {
  id: string;
  email: string;
  role: string;
  name?: string;
}

export async function findUserById(userId: string): Promise<DbUserRecord | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, role: true, name: true },
  });
  return user ?? null;
}

export async function findUserByEmail(email: string): Promise<DbUserRecord | null> {
  const user = await prisma.user.findUnique({
    where: { email: email.trim().toLowerCase() },
    select: { id: true, email: true, role: true, name: true },
  });
  return user ?? null;
}

export async function findStudentIdByUserId(userId: string): Promise<string | undefined> {
  const student = await prisma.student.findFirst({
    where: { userId },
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
