import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

// Fallback student profiles with valid UUIDs matching dev-login personas
const FALLBACK_DEMO_STUDENTS = [
  {
    id: "00235f07-2e4f-420a-ba38-f28d06d81d8f",
    name: "Rajesh Shetty",
    registerNumber: "RA2311003010001",
    regNo: "RA2311003010001",
    department: "ECE",
    dept: "ECE",
    year: 2027,
    avatarUrl: null,
  },
  {
    id: "05e31a1f-842d-45c5-a110-516bb5b5db1b",
    name: "Gautam Mukherjee",
    registerNumber: "RA2311003010002",
    regNo: "RA2311003010002",
    department: "AI&DS",
    dept: "AI&DS",
    year: 2026,
    avatarUrl: null,
  },
  {
    id: "0df5fea0-a782-48b9-ac93-4d9dd32ebdd5",
    name: "Lakshmi Joshi",
    registerNumber: "RA2311003010003",
    regNo: "RA2311003010003",
    department: "IT",
    dept: "IT",
    year: 2026,
    avatarUrl: null,
  },
];

export async function GET() {
  // Demo accounts are strictly disabled in production
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { error: "Demo endpoint is disabled in production." },
      { status: 403 }
    );
  }

  try {
    const students = await prisma.student.findMany({
      take: 6,
      include: {
        user: true,
      },
      orderBy: {
        createdAt: 'asc',
      },
    });

    if (students && students.length > 0) {
      const demoData = students.map((s) => ({
        id: s.id,
        name: s.name || s.user?.name || "Student",
        registerNumber: s.registerNumber,
        regNo: s.registerNumber,
        department: s.department,
        dept: s.department,
        year: s.year,
        avatarUrl: null,
      }));
      return NextResponse.json({
        success: true,
        data: demoData,
      });
    }
  } catch (err) {
    console.warn("[Demo Students] Could not query database, using fallback personas:", err);
  }

  return NextResponse.json({
    success: true,
    data: FALLBACK_DEMO_STUDENTS,
  });
}
