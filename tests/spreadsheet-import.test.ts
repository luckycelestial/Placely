import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import {
  extractExcelCellValue,
  parseCsvToGrid,
  parseSpreadsheetToGrid,
  parseSpreadsheetToObjects,
} from "../src/shared/utils/spreadsheet-import";

test("ExcelJS import: parses valid .xlsx workbook, richText, hyperlinks, dates, and formula results", async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Students");
  ws.addRow(["Register Number", "Name", "", "Register Number", "FormulaCell", "FormulaText"]);
  ws.addRow([
    "25AIDS001",
    { richText: [{ text: "Alice " }, { text: "Kumar" }] },
    { text: "CSE", hyperlink: "https://example.com" },
    "DUPLICATE_COL",
    { formula: "1+1", result: 2 },
    "=CMD|' /C calc'!A0",
  ]);

  const buffer = await wb.xlsx.writeBuffer();
  const file = new File([buffer], "students.xlsx", {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });

  const { headers, rows } = await parseSpreadsheetToObjects(file);
  assert.deepEqual(headers, [
    "Register Number",
    "Name",
    "Column C",
    "Register Number (2)",
    "FormulaCell",
    "FormulaText",
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]["Register Number"], "25AIDS001");
  assert.equal(rows[0]["Name"], "Alice Kumar");
  assert.equal(rows[0]["Column C"], "CSE");
  assert.equal(rows[0]["Register Number (2)"], "DUPLICATE_COL");
  assert.equal(rows[0]["FormulaCell"], 2);
  assert.equal(rows[0]["FormulaText"], "=CMD|' /C calc'!A0");
});

test("ExcelJS import: rejects legacy .xls extension and OLE2 magic bytes", async () => {
  const xlsFile = new File(["dummy"], "legacy.xls", { type: "application/vnd.ms-excel" });
  await assert.rejects(() => parseSpreadsheetToGrid(xlsFile), /Legacy \.xls binary format is not supported/);

  const disguisedOle2 = new File(
    [new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00])],
    "disguised.xlsx"
  );
  await assert.rejects(() => parseSpreadsheetToGrid(disguisedOle2), /Legacy \.xls binary format is not supported/);
});

test("ExcelJS import: rejects malformed, empty, and oversized files", async () => {
  const emptyFile = new File([], "empty.xlsx");
  await assert.rejects(() => parseSpreadsheetToGrid(emptyFile), /empty/);

  const corruptFile = new File([new Uint8Array([1, 2, 3, 4, 5])], "corrupt.xlsx");
  await assert.rejects(() => parseSpreadsheetToGrid(corruptFile), /Could not parse spreadsheet/);

  const bigFile = new File([new Uint8Array(2048)], "oversized.xlsx");
  await assert.rejects(() => parseSpreadsheetToGrid(bigFile, { maxBytes: 1024 }), /exceeds the/);
});

test("CSV parser: handles UTF-8 BOM, quoted commas, escaped quotes, and row caps", () => {
  const csv = '\uFEFF"Name","Department","Notes"\r\n"Bob, Jr.","CSE","He said ""hello"""\r\n';
  const grid = parseCsvToGrid(csv);
  assert.deepEqual(grid, [
    ["Name", "Department", "Notes"],
    ["Bob, Jr.", "CSE", 'He said "hello"'],
  ]);

  assert.throws(() => parseCsvToGrid("A\nB\nC\n", 2), /exceeds maximum allowed/);
  assert.equal(extractExcelCellValue(new Date("2026-12-09T00:00:00Z")), "2026-12-09");
});
