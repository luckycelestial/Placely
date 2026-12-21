import { config } from "dotenv";
config({ path: ".env.local" });
config();

import crypto from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { parseSeceStudentEmail, extractNameFromGoogleDisplayName } from "../src/shared/utils/email-parser";
import { isAllowedInstitutionalEmail } from "../src/modules/auth/utils/domain-policy";
import { provisionSeceStudentAccount } from "../src/modules/auth/repositories/user-repo";
import { prisma } from "../src/infrastructure/database/prisma";

test("parseSeceStudentEmail parses name.initial + 3-letter dept", () => {
  assert.deepEqual(parseSeceStudentEmail("pavithran.r2023cse@sece.ac.in"), {
    email: "pavithran.r2023cse@sece.ac.in",
    name: "Pavithran R",
    joiningYear: 2023,
    graduationYear: 2027,
    department: "CSE",
    isLateralEntry: false,
  });
});

test("parseSeceStudentEmail parses email without initial + 4-letter dept", () => {
  assert.deepEqual(parseSeceStudentEmail("arjun2024aids@sece.ac.in"), {
    email: "arjun2024aids@sece.ac.in",
    name: "Arjun",
    joiningYear: 2024,
    graduationYear: 2028,
    department: "AI&DS",
    isLateralEntry: false,
  });

  assert.deepEqual(parseSeceStudentEmail("priya.k2022mech@sece.ac.in"), {
    email: "priya.k2022mech@sece.ac.in",
    name: "Priya K",
    joiningYear: 2022,
    graduationYear: 2026,
    department: "MECH",
    isLateralEntry: false,
  });
});

test("parseSeceStudentEmail parses lateral entry 'l' prefix emails (+3 graduation year)", () => {
  assert.deepEqual(parseSeceStudentEmail("karthik.s2024lcse@sece.ac.in"), {
    email: "karthik.s2024lcse@sece.ac.in",
    name: "Karthik S",
    joiningYear: 2024,
    graduationYear: 2027,
    department: "CSE",
    isLateralEntry: true,
  });

  assert.deepEqual(parseSeceStudentEmail("divya2024laids@sece.ac.in"), {
    email: "divya2024laids@sece.ac.in",
    name: "Divya",
    joiningYear: 2024,
    graduationYear: 2027,
    department: "AI&DS",
    isLateralEntry: true,
  });

  assert.deepEqual(parseSeceStudentEmail("rahul.m2024lit@sece.ac.in"), {
    email: "rahul.m2024lit@sece.ac.in",
    name: "Rahul M",
    joiningYear: 2024,
    graduationYear: 2027,
    department: "IT",
    isLateralEntry: true,
  });

  assert.deepEqual(parseSeceStudentEmail("pavithran.pn2025aids@sece.ac.in"), {
    email: "pavithran.pn2025aids@sece.ac.in",
    name: "Pavithran P N",
    joiningYear: 2025,
    graduationYear: 2029,
    department: "AI&DS",
    isLateralEntry: false,
  });
});

test("extractNameFromGoogleDisplayName strips trailing dept token and formats name/initials", () => {
  assert.equal(extractNameFromGoogleDisplayName("PAVITHRAN P N AIDS", "AI&DS"), "Pavithran P N");
  assert.equal(extractNameFromGoogleDisplayName("KANISH M B ECE", "ECE"), "Kanish M B");
  assert.equal(extractNameFromGoogleDisplayName("Aarav Sharma CSE"), "Aarav Sharma");
  assert.equal(extractNameFromGoogleDisplayName("Sneha Krishnan"), "Sneha Krishnan");
  assert.equal(extractNameFromGoogleDisplayName(""), null);
});

test("parseSeceStudentEmail handles non-student or non-SECE emails safely", () => {
  assert.equal(parseSeceStudentEmail("cfi@sece.ac.in"), null);
  assert.equal(parseSeceStudentEmail("placements@sece.ac.in"), null);
  assert.equal(parseSeceStudentEmail("pavithran.poona@gmail.com"), null);
});

test("isAllowedInstitutionalEmail accepts only @sece.ac.in in standard mode", () => {
  assert.equal(isAllowedInstitutionalEmail("pavithran.pn2025aids@sece.ac.in"), true);
  assert.equal(isAllowedInstitutionalEmail("  ADMIN@SECE.AC.IN "), true);
  assert.equal(isAllowedInstitutionalEmail("user@gmail.com"), false);
  assert.equal(isAllowedInstitutionalEmail("user@evil-sece.ac.in"), false);
  assert.equal(isAllowedInstitutionalEmail(""), false);
  assert.equal(isAllowedInstitutionalEmail(null), false);
});

test("provisionSeceStudentAccount auto-provisions users, students, and student_profiles for valid SECE student emails", async () => {
  const authUserId = crypto.randomUUID();
  const suffix = authUserId.slice(0, 6);
  const email = `smoke.${suffix}2024aids@sece.ac.in`;

  try {
    const result = await provisionSeceStudentAccount({ authUserId, email });
    assert.ok(result);
    assert.equal(result.user.id, authUserId);
    assert.equal(result.user.role, "student");

    const student = await prisma.student.findUnique({
      where: { id: result.studentId },
      include: { profiles: true },
    });
    assert.ok(student);
    assert.equal(student.department, "AI&DS");
    assert.equal(student.year, 2028);
    assert.equal(student.collegeEmail, email);
    assert.equal(student.profiles.length, 1);

    // Non-student / external emails must return null
    assert.equal(
      await provisionSeceStudentAccount({ authUserId: crypto.randomUUID(), email: "outsider@gmail.com" }),
      null
    );
    assert.equal(
      await provisionSeceStudentAccount({ authUserId: crypto.randomUUID(), email: "staff@sece.ac.in" }),
      null
    );
  } finally {
    await prisma.student.deleteMany({ where: { userId: authUserId } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: authUserId } }).catch(() => {});
  }
});
