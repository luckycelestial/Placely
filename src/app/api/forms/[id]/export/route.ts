import { NextResponse } from "next/server";
import { prisma } from "@/infrastructure/database/prisma";
import { getFormResponsesForExport } from "@/modules/forms/services/form-service";
import { handleApiError } from "@/shared/errors/api-error";
import { assertUuid, enforceFormsRateLimit, requireStaffFormsAuth } from "../../_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

function sanitizeCell(value: unknown): string {
  const raw = Array.isArray(value)
    ? value.join(", ")
    : value === null || value === undefined
      ? ""
      : String(value);
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
  return /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
}

function escapeCsv(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export async function GET(req: Request, context: RouteContext) {
  const limited = enforceFormsRateLimit(req, "export", 20);
  if (limited) return limited;

  let withCookies = (res: NextResponse) => res;
  try {
    const { id } = await context.params;
    const formId = assertUuid(id, "form ID");

    const { authUser, withAuthCookies } = await requireStaffFormsAuth(req);
    withCookies = withAuthCookies;

    const url = new URL(req.url);
    const format = url.searchParams.get("format") === "csv" ? "csv" : "xlsx";
    const search = url.searchParams.get("search") ?? undefined;
    const department = url.searchParams.get("department") ?? undefined;
    const yearRaw = url.searchParams.get("year");
    const year = yearRaw ? Number(yearRaw) : undefined;

    const { form, questions, rows } = await getFormResponsesForExport(formId, {
      search,
      department,
      year: year && Number.isFinite(year) ? year : undefined,
    });

    const headers = [
      "Submitted At",
      "Register Number",
      "Roll Number",
      "Student Name",
      "Department",
      "Graduation Year",
      "College Email",
      ...questions.map((q) => q.title),
    ];

    const dataRows = rows.map((r) => {
      const ans = (r.answers as Record<string, unknown>) || {};
      return [
        r.submittedAt.toISOString(),
        sanitizeCell(r.student.registerNumber),
        sanitizeCell(r.student.rollNumber ?? ""),
        sanitizeCell(r.student.name ?? ""),
        sanitizeCell(r.student.department),
        String(r.student.year),
        sanitizeCell(r.student.collegeEmail ?? ""),
        ...questions.map((q) => sanitizeCell(ans[q.id])),
      ];
    });

    await prisma.auditLog.create({
      data: {
        actorUserId: authUser.id,
        entityType: "placement_form",
        entityId: formId,
        action: "FORM_RESPONSES_EXPORTED",
        newDataJson: { format, rowCount: rows.length },
      },
    });

    const safeSlug =
      form.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 48) || "form";

    if (format === "csv") {
      const csvLines = [
        headers.map((h) => escapeCsv(sanitizeCell(h))).join(","),
        ...dataRows.map((row) => row.map((cell) => escapeCsv(cell)).join(",")),
      ];
      const csvRes = new NextResponse(csvLines.join("\r\n"), {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${safeSlug}-responses.csv"`,
          "Cache-Control": "no-store",
        },
      });
      return withAuthCookies(csvRes);
    }

    const ExcelJS = (await import("exceljs")).default;
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Placely";
    workbook.created = new Date();

    const worksheet = workbook.addWorksheet("Responses", {
      views: [{ state: "frozen", ySplit: 1 }],
    });

    worksheet.addRow(headers);
    const headerRow = worksheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
    headerRow.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF1E293B" },
    };

    for (const row of dataRows) {
      worksheet.addRow(row);
    }

    worksheet.columns.forEach((col) => {
      col.width = 22;
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const xlsxRes = new NextResponse(Buffer.from(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${safeSlug}-responses.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
    return withAuthCookies(xlsxRes);
  } catch (err) {
    return withCookies(handleApiError(err, "Export Form Responses"));
  }
}
