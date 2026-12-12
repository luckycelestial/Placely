import test from "node:test";
import assert from "node:assert/strict";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { prisma } from "../src/infrastructure/database/prisma";
import { serverDb } from "../src/infrastructure/database/server-db";
import { recordMyConsent } from "../src/modules/compliance/server";
import { validateFormAnswers, type FormQuestion } from "../src/modules/forms/schemas/form-schema";
import { GET as listFormsHandler, POST as createFormHandler } from "../src/app/api/forms/route";
import { GET as getFormHandler, PATCH as updateFormHandler } from "../src/app/api/forms/[id]/route";
import { POST as formActionHandler } from "../src/app/api/forms/[id]/action/route";
import {
  GET as listResponsesHandler,
  POST as submitResponseHandler,
} from "../src/app/api/forms/[id]/responses/route";
import { GET as exportResponsesHandler } from "../src/app/api/forms/[id]/export/route";

dotenv.config({ path: ".env.local" });
dotenv.config({ path: ".env" });

interface TestUserHandle {
  userId: string;
  studentId?: string;
  token: string;
  cleanup: () => Promise<void>;
}

async function createFormsTestUser(
  role: "admin" | "student",
  overrides: { department?: string; year?: number; withConsent?: boolean } = {}
): Promise<TestUserHandle> {
  const unique = `forms_${role}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const email = `${unique}@placely.test`;
  const password = `TestPass!_${unique}`;

  const { data: created, error } = await serverDb.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !created.user) {
    throw new Error(`Failed to create auth user: ${error?.message}`);
  }
  const userId = created.user.id;

  await prisma.user.create({
    data: {
      id: userId,
      role,
      name: `Test ${role} ${unique.slice(-4)}`,
      email,
      status: "active",
    },
  });

  let studentId: string | undefined;
  if (role === "student") {
    const student = await prisma.student.create({
      data: {
        userId,
        registerNumber: `FRM_${unique}`.toUpperCase(),
        name: `Student ${unique.slice(-4)}`,
        department: overrides.department ?? "CSE",
        year: overrides.year ?? 2027,
        collegeEmail: email,
      },
    });
    studentId = student.id;

    if (overrides.withConsent !== false) {
      await recordMyConsent({
        userId,
        policyType: "privacy_notice",
        granted: true,
      });
      await recordMyConsent({
        userId,
        policyType: "terms_of_service",
        granted: true,
      });
    }
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  const client = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: signInData, error: signInErr } = await client.auth.signInWithPassword({
    email,
    password,
  });
  if (signInErr || !signInData.session?.access_token) {
    throw new Error(`Failed to sign in test user: ${signInErr?.message}`);
  }

  return {
    userId,
    studentId,
    token: signInData.session.access_token,
    cleanup: async () => {
      await prisma.auditLog.deleteMany({ where: { actorUserId: userId } });
      if (studentId) {
        await prisma.formResponse.deleteMany({ where: { studentId } });
        await prisma.student.deleteMany({ where: { id: studentId } });
      }
      await prisma.placementForm.deleteMany({ where: { createdByUserId: userId } });
      await prisma.userConsent.deleteMany({ where: { userId } });
      await prisma.user.deleteMany({ where: { id: userId } });
      await serverDb.auth.admin.deleteUser(userId);
    },
  };
}

function makeReq(url: string, method: string, token?: string, body?: unknown): Request {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return new Request(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

const SAMPLE_QUESTIONS: FormQuestion[] = [
  {
    id: "q_name",
    type: "SHORT_TEXT",
    title: "Preferred Role",
    description: "",
    placeholder: "e.g. SDE",
    required: true,
    validation: { minLength: 2, maxLength: 50 },
  },
  {
    id: "q_email",
    type: "EMAIL",
    title: "Personal Email",
    description: "",
    placeholder: "",
    required: true,
  },
  {
    id: "q_cgpa",
    type: "NUMBER",
    title: "Expected CTC (LPA)",
    description: "",
    placeholder: "",
    required: true,
    validation: { minValue: 3, maxValue: 60 },
  },
  {
    id: "q_track",
    type: "RADIO",
    title: "Track",
    description: "",
    placeholder: "",
    required: true,
    options: ["Backend", "Frontend", "Data"],
  },
  {
    id: "q_skills",
    type: "CHECKBOX",
    title: "Skills",
    description: "",
    placeholder: "",
    required: false,
    options: ["TypeScript", "Python", "SQL"],
  },
];

test("Forms Validation: enforces required, email, number range, options, unknown IDs, and malformed payloads", () => {
  assert.throws(() => validateFormAnswers(SAMPLE_QUESTIONS, null), /JSON object/i);
  assert.throws(() => validateFormAnswers(SAMPLE_QUESTIONS, []), /JSON object/i);

  assert.throws(
    () =>
      validateFormAnswers(SAMPLE_QUESTIONS, {
        q_name: "SDE",
        q_email: "a@b.com",
        q_cgpa: 10,
        q_track: "Backend",
        q_injected: "hack",
      }),
    /Unknown question ID/i
  );

  assert.throws(
    () =>
      validateFormAnswers(SAMPLE_QUESTIONS, {
        q_name: "SDE",
        q_email: "not-an-email",
        q_cgpa: 10,
        q_track: "Backend",
      }),
    /valid email/i
  );

  assert.throws(
    () =>
      validateFormAnswers(SAMPLE_QUESTIONS, {
        q_name: "SDE",
        q_email: "a@b.com",
        q_cgpa: 100,
        q_track: "Backend",
      }),
    /at most 60/i
  );

  assert.throws(
    () =>
      validateFormAnswers(SAMPLE_QUESTIONS, {
        q_name: "SDE",
        q_email: "a@b.com",
        q_cgpa: 10,
        q_track: "DevOps",
      }),
    /invalid option/i
  );

  const valid = validateFormAnswers(SAMPLE_QUESTIONS, {
    q_name: "  Backend SDE ",
    q_email: "dev@sece.ac.in",
    q_cgpa: "12.5",
    q_track: "Backend",
    q_skills: ["TypeScript", "SQL", "TypeScript"],
  });
  assert.equal(valid.q_name, "Backend SDE");
  assert.equal(valid.q_cgpa, 12.5);
  assert.deepEqual(valid.q_skills, ["TypeScript", "SQL"]);
});

test("Forms Lifecycle, RBAC, Targeting, Concurrent Submission, Deadlines & Exports", async () => {
  const admin = await createFormsTestUser("admin");
  const cseStudent = await createFormsTestUser("student", { department: "CSE", year: 2027 });
  const mechStudent = await createFormsTestUser("student", { department: "MECH", year: 2027 });

  try {
    // 1. Unauthenticated & unauthorized staff actions rejected
    const unauthRes = await listFormsHandler(makeReq("http://localhost/api/forms", "GET"));
    assert.equal(unauthRes.status, 401);

    const studentCreateRes = await createFormHandler(
      makeReq("http://localhost/api/forms", "POST", cseStudent.token, {
        title: "Unauthorized Form",
      })
    );
    assert.equal(studentCreateRes.status, 403);

    // 2. Admin creates draft, updates draft, and publishes targeted form (CSE 2027)
    const createRes = await createFormHandler(
      makeReq("http://localhost/api/forms", "POST", admin.token, {
        title: "CSE 2027 Survey",
        description: "Placement readiness survey",
        questions: [],
        targetType: "TARGETED",
        targetDepartments: ["CSE"],
        targetYears: [2027],
      })
    );
    assert.equal(createRes.status, 201);
    const createdJson = await createRes.json();
    const formId = createdJson.data.id as string;

    const patchRes = await updateFormHandler(
      makeReq(`http://localhost/api/forms/${formId}`, "PATCH", admin.token, {
        questions: SAMPLE_QUESTIONS,
      }),
      { params: Promise.resolve({ id: formId }) }
    );
    assert.equal(patchRes.status, 200);

    // Draft is hidden from students
    const draftStudentRes = await getFormHandler(
      makeReq(`http://localhost/api/forms/${formId}`, "GET", cseStudent.token),
      { params: Promise.resolve({ id: formId }) }
    );
    assert.equal(draftStudentRes.status, 404);

    // Publish form
    const publishRes = await formActionHandler(
      makeReq(`http://localhost/api/forms/${formId}/action`, "POST", admin.token, {
        action: "publish",
      }),
      { params: Promise.resolve({ id: formId }) }
    );
    assert.equal(publishRes.status, 200);

    // Editing questions while PUBLISHED is blocked (409)
    const editPublishedRes = await updateFormHandler(
      makeReq(`http://localhost/api/forms/${formId}`, "PATCH", admin.token, {
        questions: [],
      }),
      { params: Promise.resolve({ id: formId }) }
    );
    assert.equal(editPublishedRes.status, 409);

    // 3. Targeting: CSE student can view; MECH student is rejected (403)
    const cseViewRes = await getFormHandler(
      makeReq(`http://localhost/api/forms/${formId}`, "GET", cseStudent.token),
      { params: Promise.resolve({ id: formId }) }
    );
    assert.equal(cseViewRes.status, 200);

    const mechViewRes = await getFormHandler(
      makeReq(`http://localhost/api/forms/${formId}`, "GET", mechStudent.token),
      { params: Promise.resolve({ id: formId }) }
    );
    assert.equal(mechViewRes.status, 403);

    const mechSubmitRes = await submitResponseHandler(
      makeReq(`http://localhost/api/forms/${formId}/responses`, "POST", mechStudent.token, {
        answers: {
          q_name: "Mech Role",
          q_email: "mech@sece.ac.in",
          q_cgpa: 8,
          q_track: "Backend",
        },
      }),
      { params: Promise.resolve({ id: formId }) }
    );
    assert.equal(mechSubmitRes.status, 403);

    // 4. Concurrent duplicate submissions: only 1 succeeds (201), duplicate gets 409
    const validPayload = {
      answers: {
        q_name: "Full Stack",
        q_email: "cse@sece.ac.in",
        q_cgpa: 14,
        q_track: "Backend",
        q_skills: ["TypeScript"],
      },
    };
    const [r1, r2] = await Promise.all([
      submitResponseHandler(
        makeReq(`http://localhost/api/forms/${formId}/responses`, "POST", cseStudent.token, validPayload),
        { params: Promise.resolve({ id: formId }) }
      ),
      submitResponseHandler(
        makeReq(`http://localhost/api/forms/${formId}/responses`, "POST", cseStudent.token, validPayload),
        { params: Promise.resolve({ id: formId }) }
      ),
    ]);
    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [201, 409]);

    const count = await prisma.formResponse.count({
      where: { formId, studentId: cseStudent.studentId! },
    });
    assert.equal(count, 1);

    // 5. Staff response listing & exports; student export rejected (403)
    const studentListResp = await listResponsesHandler(
      makeReq(`http://localhost/api/forms/${formId}/responses`, "GET", cseStudent.token),
      { params: Promise.resolve({ id: formId }) }
    );
    assert.equal(studentListResp.status, 403);

    const studentExportRes = await exportResponsesHandler(
      makeReq(`http://localhost/api/forms/${formId}/export?format=csv`, "GET", cseStudent.token),
      { params: Promise.resolve({ id: formId }) }
    );
    assert.equal(studentExportRes.status, 403);

    const adminExportCsvRes = await exportResponsesHandler(
      makeReq(`http://localhost/api/forms/${formId}/export?format=csv`, "GET", admin.token),
      { params: Promise.resolve({ id: formId }) }
    );
    assert.equal(adminExportCsvRes.status, 200);
    const csvText = await adminExportCsvRes.text();
    assert.match(csvText, /Full Stack/);
    assert.match(csvText, /cse@sece\.ac\.in/);

    const adminExportXlsxRes = await exportResponsesHandler(
      makeReq(`http://localhost/api/forms/${formId}/export?format=xlsx`, "GET", admin.token),
      { params: Promise.resolve({ id: formId }) }
    );
    assert.equal(adminExportXlsxRes.status, 200);
    assert.match(
      adminExportXlsxRes.headers.get("content-type") || "",
      /spreadsheetml\.sheet/
    );

    // 6. Closed form & expired deadline reject submissions
    const closeRes = await formActionHandler(
      makeReq(`http://localhost/api/forms/${formId}/action`, "POST", admin.token, {
        action: "close",
      }),
      { params: Promise.resolve({ id: formId }) }
    );
    assert.equal(closeRes.status, 200);

    // Make form open to ALL and past deadline, then reopen to verify deadline rejection
    await prisma.placementForm.update({
      where: { id: formId },
      data: {
        targetType: "ALL",
        deadline: new Date(Date.now() - 60_000),
      },
    });

    const closedSubmitRes = await submitResponseHandler(
      makeReq(`http://localhost/api/forms/${formId}/responses`, "POST", mechStudent.token, validPayload),
      { params: Promise.resolve({ id: formId }) }
    );
    assert.equal(closedSubmitRes.status, 409);

    await formActionHandler(
      makeReq(`http://localhost/api/forms/${formId}/action`, "POST", admin.token, {
        action: "reopen",
      }),
      { params: Promise.resolve({ id: formId }) }
    );

    const expiredSubmitRes = await submitResponseHandler(
      makeReq(`http://localhost/api/forms/${formId}/responses`, "POST", mechStudent.token, validPayload),
      { params: Promise.resolve({ id: formId }) }
    );
    assert.equal(expiredSubmitRes.status, 409);
  } finally {
    await admin.cleanup();
    await cseStudent.cleanup();
    await mechStudent.cleanup();
  }
});
