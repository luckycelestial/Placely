import * as XLSX from "xlsx";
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

export function exportToExcel(data: Record<string, unknown>[], filename: string, sheetName: string = "Sheet1") {
  const worksheet = XLSX.utils.json_to_sheet(data);

  if (data.length > 0) {
    const headers = Object.keys(data[0]);

    const colWidths = headers.map(key => {
      let maxLen = key.length;
      data.forEach(row => {
        const val = row[key];
        if (val !== undefined && val !== null) {
          const str = String(val);
          if (str.length > maxLen) {
            maxLen = str.length;
          }
        }
      });
      return { wch: Math.max(maxLen + 4, 12) };
    });
    worksheet['!cols'] = colWidths;

    const totalRows = data.length + 1;
    const lastColLetter = getColLetter(headers.length);
    worksheet['!autofilter'] = { ref: `A1:${lastColLetter}${totalRows}` };

    headers.forEach((header, colIndex) => {
      const colLetter = getColLetter(colIndex + 1);
      const headerLower = header.toLowerCase();

      for (let r = 2; r <= totalRows; r++) {
        const cellRef = `${colLetter}${r}`;
        const cell = worksheet[cellRef];
        if (!cell) continue;

        if (headerLower.includes("cgpa") || headerLower.includes("gpa")) {
          const val = Number(cell.v);
          if (!isNaN(val)) {
            cell.v = val;
            cell.t = 'n';
            cell.z = '0.00';
          }
        } else if (headerLower.includes("solved") || headerLower.includes("count") || headerLower.includes("rank") || headerLower.includes("hires")) {
          const val = Number(cell.v);
          if (!isNaN(val)) {
            cell.v = val;
            cell.t = 'n';
            cell.z = '#,##0';
          }
        }
      }
    });
  }

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  const finalFilename = filename.endsWith(".xlsx") ? filename : `${filename}.xlsx`;
  XLSX.writeFile(workbook, finalFilename);

  logExportAction('excel', finalFilename, data.length);
}

function getColLetter(colIndex: number): string {
  let letter = "";
  while (colIndex > 0) {
    const temp = (colIndex - 1) % 26;
    letter = String.fromCharCode(65 + temp) + letter;
    colIndex = Math.floor((colIndex - temp) / 26);
  }
  return letter;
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
