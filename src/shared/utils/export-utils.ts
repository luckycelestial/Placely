import { apiCall } from "@/shared/api-client";

async function logExportAction(format: 'excel' | 'pdf', filename: string, rowCount: number) {
  try {
    await apiCall("logAudit", {
      action: 'EXPORT_DATA',
      resource: 'reports',
      resource_id: filename,
      details: {
        format,
        filename,
        rowCount,
        timestamp: new Date().toISOString()
      }
    });
  } catch {
    // Non-blocking: export should proceed even if analytics/audit write fails
  }
}

function sanitizeSheetName(name: string): string {
  const cleaned = name.replace(/[\\/*?:[\]]/g, " ").trim() || "Sheet1";
  return cleaned.slice(0, 31);
}

export async function exportToExcel(
  data: Record<string, unknown>[],
  filename: string,
  sheetName: string = "Sheet1"
) {
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Placely";
  workbook.created = new Date();

  const worksheet = workbook.addWorksheet(sanitizeSheetName(sheetName), {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  if (data.length > 0) {
    const headers = Object.keys(data[0]);

    const colWidths = headers.map((key) => {
      let maxLen = key.length;
      for (const row of data) {
        const val = row[key];
        if (val !== undefined && val !== null) {
          const len = String(val).length;
          if (len > maxLen) maxLen = len;
        }
      }
      return Math.min(Math.max(maxLen + 6, 14), 50);
    });

    worksheet.columns = headers.map((header, i) => ({
      header,
      key: header,
      width: colWidths[i],
    }));

    // Style header row
    const headerRow = worksheet.getRow(1);
    headerRow.height = 28;
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF1E293B" },
      };
      cell.alignment = { vertical: "middle", horizontal: "left" };
      cell.border = {
        top: { style: "thin", color: { argb: "FF334155" } },
        bottom: { style: "medium", color: { argb: "FF0F172A" } },
        left: { style: "thin", color: { argb: "FF334155" } },
        right: { style: "thin", color: { argb: "FF334155" } },
      };
    });

    // Add & style data rows
    data.forEach((rowObj, idx) => {
      const normalizedRow: Record<string, unknown> = {};
      headers.forEach((header) => {
        const raw = rowObj[header];
        const headerLower = header.toLowerCase();
        if (
          raw !== undefined &&
          raw !== null &&
          raw !== "" &&
          (headerLower.includes("cgpa") ||
            headerLower.includes("gpa") ||
            headerLower.includes("solved") ||
            headerLower.includes("count") ||
            headerLower.includes("rank") ||
            headerLower.includes("hires"))
        ) {
          const num = Number(raw);
          normalizedRow[header] = Number.isNaN(num) ? raw : num;
        } else {
          normalizedRow[header] = raw ?? "";
        }
      });

      const excelRow = worksheet.addRow(normalizedRow);
      excelRow.height = 22;
      const isEven = idx % 2 === 1;

      excelRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        const headerLower = headers[colNumber - 1].toLowerCase();
        cell.font = { size: 10.5, color: { argb: "FF0F172A" } };
        cell.alignment = { vertical: "middle", horizontal: "left" };
        if (isEven) {
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFF8FAFC" },
          };
        }
        cell.border = {
          top: { style: "thin", color: { argb: "FFE2E8F0" } },
          bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
          left: { style: "thin", color: { argb: "FFE2E8F0" } },
          right: { style: "thin", color: { argb: "FFE2E8F0" } },
        };
        if (typeof cell.value === "number") {
          if (headerLower.includes("cgpa") || headerLower.includes("gpa")) {
            cell.numFmt = "0.00";
            cell.alignment = { vertical: "middle", horizontal: "right" };
          } else if (
            headerLower.includes("solved") ||
            headerLower.includes("count") ||
            headerLower.includes("rank") ||
            headerLower.includes("hires")
          ) {
            cell.numFmt = "#,##0";
            cell.alignment = { vertical: "middle", horizontal: "right" };
          }
        }
      });
    });

    // Enable native Excel/ONLYOFFICE sorting & filtering dropdowns
    worksheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: data.length + 1, column: headers.length },
    };
  }

  const finalFilename = filename.endsWith(".xlsx") ? filename : `${filename}.xlsx`;
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = finalFilename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  logExportAction('excel', finalFilename, data.length);
}

export async function exportToPDF(title: string, headers: string[], rows: (string | number)[][], filename: string) {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;

  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.width;
  const pageHeight = doc.internal.pageSize.height;

  doc.setFillColor(33, 33, 33);
  doc.rect(0, 0, pageWidth, 35, "F");

  doc.setFontSize(18);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(255, 255, 255);
  doc.text(title, 14, 22);

  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(200, 200, 200);
  doc.text(`Generated: ${new Date().toLocaleString()}`, pageWidth - 14, 22, { align: "right" });

  autoTable(doc, {
    startY: 45,
    head: [headers],
    body: rows,
    theme: "striped",
    headStyles: { fillColor: [33, 33, 33], textColor: [255, 255, 255] },
    styles: { fontSize: 8, cellPadding: 3 },
  });

  doc.setFontSize(8);
  doc.setTextColor(150, 150, 150);
  doc.text("Placely Career Portal", 14, pageHeight - 10);
  doc.text(`Page ${doc.internal.pages.length - 1}`, pageWidth - 14, pageHeight - 10, { align: "right" });

  const finalFilename = filename.endsWith(".pdf") ? filename : `${filename}.pdf`;
  doc.save(finalFilename);

  logExportAction('pdf', finalFilename, rows.length);
}
