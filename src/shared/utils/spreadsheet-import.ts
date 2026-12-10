export const MAX_SPREADSHEET_BYTES = 10 * 1024 * 1024; // 10 MiB
export const MAX_SPREADSHEET_ROWS = 20_000;

const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

function isLegacyXlsBytes(bytes: Uint8Array): boolean {
  if (bytes.length < OLE2_MAGIC.length) return false;
  return OLE2_MAGIC.every((b, idx) => bytes[idx] === b);
}

function getColLetter(index: number): string {
  let col = "";
  let temp = index;
  while (temp >= 0) {
    col = String.fromCharCode((temp % 26) + 65) + col;
    temp = Math.floor(temp / 26) - 1;
  }
  return col;
}

/**
 * Normalizes an ExcelJS cell value (primitives, richText, hyperlinks, formula results, dates)
 * into a safe scalar without ever evaluating formula-like strings.
 */
export function extractExcelCellValue(value: unknown): string | number | boolean {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? "" : value.toISOString().split("T")[0];
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (Array.isArray(obj.richText)) {
      return obj.richText
        .map((part) => (part && typeof part === "object" ? String((part as Record<string, unknown>).text ?? "") : ""))
        .join("");
    }
    if ("result" in obj) {
      return extractExcelCellValue(obj.result);
    }
    if ("text" in obj && typeof obj.text === "string") {
      return obj.text;
    }
    if ("error" in obj) {
      return "";
    }
  }
  return String(value);
}

/**
 * RFC-4180 compliant CSV parser handling quoted values, escaped quotes (""),
 * embedded commas/newlines, and UTF-8 BOM.
 */
export function parseCsvToGrid(rawText: string, maxRows = MAX_SPREADSHEET_ROWS): string[][] {
  const text = rawText.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim());
      if (row.some((c) => c !== "")) {
        rows.push(row);
        if (rows.length > maxRows) {
          throw new Error(`Spreadsheet exceeds maximum allowed ${maxRows.toLocaleString()} rows.`);
        }
      }
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c !== "")) {
      rows.push(row);
      if (rows.length > maxRows) {
        throw new Error(`Spreadsheet exceeds maximum allowed ${maxRows.toLocaleString()} rows.`);
      }
    }
  }

  return rows;
}

/**
 * Parses an uploaded .xlsx or .csv file into a 2D array of cell values using ExcelJS.
 * Rejects legacy binary .xls files, oversized files, and malformed workbooks.
 */
export async function parseSpreadsheetToGrid(
  file: File,
  options?: { maxBytes?: number; maxRows?: number }
): Promise<unknown[][]> {
  const maxBytes = options?.maxBytes ?? MAX_SPREADSHEET_BYTES;
  const maxRows = options?.maxRows ?? MAX_SPREADSHEET_ROWS;

  if (file.size === 0) {
    throw new Error("The uploaded file is empty.");
  }
  if (file.size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    throw new Error(`File size exceeds the ${maxMb}MB spreadsheet limit.`);
  }

  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith(".xls")) {
    throw new Error("Legacy .xls binary format is not supported. Please save the file as .xlsx or .csv and re-upload.");
  }

  if (lowerName.endsWith(".csv") || file.type === "text/csv") {
    const text = await file.text();
    return parseCsvToGrid(text, maxRows);
  }

  if (!lowerName.endsWith(".xlsx")) {
    throw new Error("Unsupported file format. Please upload a valid .xlsx or .csv file.");
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (isLegacyXlsBytes(bytes)) {
    throw new Error("Legacy .xls binary format is not supported. Please save the file as .xlsx or .csv and re-upload.");
  }

  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch {
    throw new Error("Could not parse spreadsheet. Please upload a valid, uncorrupted .xlsx or .csv file.");
  }

  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    return [];
  }

  const grid: unknown[][] = [];
  worksheet.eachRow({ includeEmpty: false }, (row) => {
    if (grid.length >= maxRows) {
      throw new Error(`Spreadsheet exceeds maximum allowed ${maxRows.toLocaleString()} rows.`);
    }
    const rawValues = Array.isArray(row.values) ? row.values.slice(1) : [];
    const normalized = rawValues.map((val) => extractExcelCellValue(val));
    if (normalized.some((cell) => cell !== "" && cell !== null && cell !== undefined)) {
      grid.push(normalized);
    }
  });

  return grid;
}

/**
 * Parses an uploaded .xlsx or .csv file into header-keyed row objects,
 * normalizing blank or duplicate headers safely.
 */
export async function parseSpreadsheetToObjects(
  file: File,
  options?: { maxBytes?: number; maxRows?: number }
): Promise<{ headers: string[]; rows: Record<string, unknown>[] }> {
  const grid = await parseSpreadsheetToGrid(file, options);
  if (grid.length === 0) {
    return { headers: [], rows: [] };
  }

  const maxCols = Math.max(...grid.map((r) => r.length), 0);
  const firstRow = grid[0] || [];
  const seen = new Map<string, number>();
  const headers = Array.from({ length: maxCols }, (_, i) => {
    const raw = firstRow[i];
    const base = raw !== undefined && raw !== null && String(raw).trim() !== ""
      ? String(raw).trim()
      : `Column ${getColLetter(i)}`;
    const count = (seen.get(base) || 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base} (${count})`;
  });

  const rows = grid.slice(1).map((r) => {
    const obj: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      const val = r[idx];
      obj[h] = val !== undefined && val !== null ? val : "";
    });
    return obj;
  });

  return { headers, rows };
}
