import "server-only";
import ExcelJS from "exceljs";
import { PassThrough } from "node:stream";
import { timesheetPeriod } from "@/lib/timesheet-period";
import { loadManualTimesheetBoard } from "@/lib/server/manual-timesheet-board";

type ExportWorker = { id: number; full_name: string; recruiter_id: number | null; recruiter_name?: string };
const FONT = { name: "Times New Roman", size: 14 };
const BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FF808080" } }, bottom: { style: "thin", color: { argb: "FF808080" } },
  left: { style: "thin", color: { argb: "FF808080" } }, right: { style: "thin", color: { argb: "FF808080" } },
};
export function exportPeriod(month: string) { return timesheetPeriod(month); }
function sheetName(raw: string, used: Set<string>) {
  const base = raw.replace(/[\[\]:*?/\\]/g, " ").replace(/^'+|'+$/g, "").trim().slice(0, 31) || "Bảng công";
  let name = base, n = 1;
  while (used.has(name.toLocaleLowerCase())) {
    const suffix = ` (${++n})`;
    name = base.slice(0, 31 - suffix.length) + suffix;
  }
  used.add(name.toLocaleLowerCase());
  return name;
}
export async function buildManualTimesheetExcel(days: string[], company: string): Promise<Buffer> {
  const board = await loadManualTimesheetBoard(days, company);
  if (board.workers.length > 20_000) throw new RangeError("Vượt 20.000 đợt làm việc. Hãy chọn từng công ty để xuất.");
  const groups = new Map<string, ExportWorker[]>();
  for (const worker of board.workers) {
    const group = groups.get(worker.company) ?? [];
    group.push({ id: worker.id, full_name: worker.name, recruiter_id: worker.recruiterId, recruiter_name: worker.recruiter });
    groups.set(worker.company, group);
  }
  if (!groups.size) groups.set(company || "Bảng công", []);
  const indices = new Map(days.map((day, i) => [day, i]));
  const matrix = new Map<number, string[]>();
  for (const entry of board.rows) {
    const index = indices.get(entry.work_date);
    if (index === undefined) continue;
    const row = matrix.get(entry.period_id) ?? Array<string>(days.length).fill("");
    row[index] = entry.absent ? "X" : `${entry.hours}${entry.shift_type === "night" ? "Đ" : "N"}`;
    matrix.set(entry.period_id, row);
  }
  return writeManualTimesheetWorkbook(days, groups, new Map(), matrix);
}
export async function writeManualTimesheetWorkbook(
  days: string[], groups: Map<string, ExportWorker[]>, staffNames: Map<number, string>, matrix: Map<number, string[]>,
): Promise<Buffer> {
  const output = new PassThrough();
  const chunks: Buffer[] = [];
  output.on("data", (chunk: Buffer) => chunks.push(chunk));
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: output, useStyles: true, useSharedStrings: false });
  workbook.creator = "Trang Way HRM";
  const used = new Set<string>();
  for (const [name, group] of [...groups].sort(([a], [b]) => a.localeCompare(b, "vi"))) {
    const sheet = workbook.addWorksheet(sheetName(name, used));
    const style: Partial<ExcelJS.Style> = { font: FONT, border: BORDER, alignment: { horizontal: "center", vertical: "middle" } };
    sheet.columns = [9, 32, 16, ...days.map(() => 9)].map((width) => ({ width, style }));
    const header = sheet.addRow(["STT", "HỌ VÀ TÊN", "SALE", ...days.map((day) => Number(day.slice(-2)))]);
    header.height = 22;
    header.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { name: "Times New Roman", size: 16, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0052CC" } };
      cell.border = BORDER;
      cell.alignment = { horizontal: "center", vertical: "middle" };
    });
    header.commit();
    for (let i = 0; i < group.length; i++) {
      const worker = group[i];
      const row = sheet.addRow([i + 1, worker.full_name, worker.recruiter_name ?? staffNames.get(Number(worker.recruiter_id)) ?? "",
        ...(matrix.get(Number(worker.id)) ?? Array<string>(days.length).fill(""))]);
      row.height = 20;
      row.getCell(2).alignment = { horizontal: "left", vertical: "middle" };
      row.commit();
    }
    sheet.commit();
  }
  await workbook.commit();
  return Buffer.concat(chunks);
}
