import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { exportPeriod, writeManualTimesheetWorkbook } from "../../src/lib/server/manual-timesheet-export";

test("kỳ công và workbook theo công ty", async () => {
  const days = exportPeriod("2026-11");
  assert.ok(days);
  assert.equal(days[0], "2026-10-26");
  assert.equal(days.at(-1), "2026-11-25");
  assert.equal(days.length, 31);
  assert.equal(exportPeriod("2026-13"), null);
  const worker = { id: 1, full_name: "Nguyễn Văn An", status: "working", current_company_id: 10,
    recruiter_id: 7, start_work_date: null, resign_date: null };
  const values = Array<string>(days.length).fill("");
  values[0] = "8.5N";
  values[1] = "X";
  values[2] = "11Đ";
  const buffer = await writeManualTimesheetWorkbook(days, new Map([
    ["AMO", [worker]], ["CG", [{ ...worker, id: 2, full_name: "Trần Minh An" }]],
  ]), new Map([[7, "Nhung"]]), new Map([[1, values]]));
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), ["AMO", "CG"]);
  const sheet = workbook.getWorksheet("AMO")!;
  const firstSix = (row: number) => Array.from({ length: 6 }, (_, index) => sheet.getCell(row, index + 1).value);
  assert.deepEqual(firstSix(1), ["STT", "HỌ VÀ TÊN", "SALE", 26, 27, 28]);
  assert.deepEqual(firstSix(2), [1, "Nguyễn Văn An", "Nhung", "8.5N", "X", "11Đ"]);
  assert.equal(sheet.getCell("A1").font?.name, "Times New Roman");
  assert.equal(sheet.getCell("A1").font?.size, 16);
  assert.equal(sheet.getCell("A1").fill.type, "pattern");
  assert.equal(sheet.getCell("B2").font?.size, 14);
});

test("kỳ lương theo tháng kết thúc, kể cả qua năm và năm nhuận", () => {
  for (const [month, first, last, length] of [
    ["2026-12", "2026-11-26", "2026-12-25", 30],
    ["2027-01", "2026-12-26", "2027-01-25", 31],
    ["2028-03", "2028-02-26", "2028-03-25", 29],
    ["2027-03", "2027-02-26", "2027-03-25", 28],
  ] as const) {
    const days = exportPeriod(month);
    assert.ok(days);
    assert.equal(days[0], first);
    assert.equal(days.at(-1), last);
    assert.equal(days.length, length);
  }
});
