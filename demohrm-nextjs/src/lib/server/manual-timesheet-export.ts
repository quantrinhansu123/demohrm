import "server-only";

import ExcelJS from "exceljs";
import { PassThrough } from "node:stream";
import { getSupabase } from "@/lib/server/db";
import { timesheetPeriod } from "@/lib/timesheet-period";

const PAGE = 1000;
const ID_BATCH = 200;
const MAX_WORKERS = 20_000;
const STATUSES = ["working", "resigned", "on_leave", "blacklisted"];
const FONT = { name: "Times New Roman", size: 14 };
const BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FF808080" } },
  bottom: { style: "thin", color: { argb: "FF808080" } },
  left: { style: "thin", color: { argb: "FF808080" } },
  right: { style: "thin", color: { argb: "FF808080" } },
};
type ExportWorker = { id: number; full_name: string; status: string; current_company_id: number | null; recruiter_id: number | null; start_work_date: string | null; resign_date: string | null };

export function exportPeriod(month: string): string[] | null {
  return timesheetPeriod(month);
}

function sheetName(raw: string, used: Set<string>): string {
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
  const db = getSupabase();
  const from = days[0], to = days[days.length - 1];
  const companies = new Map<number, string>();
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await db.from("companies").select("id,short_name").order("id").range(offset, offset + PAGE - 1);
    if (error) throw error;
    for (const row of data ?? []) companies.set(Number(row.id), String(row.short_name ?? ""));
    if ((data?.length ?? 0) < PAGE) break;
  }
  const companyIds = [...companies].filter(([, name]) => name === company).map(([id]) => id);
  if (company && !companyIds.length) throw new Error("Không tìm thấy công ty đã chọn.");
  const workers: ExportWorker[] = [];
  let lastId = 0;
  for (;;) {
    let query = db.from("workers").select("id,full_name,status,current_company_id,recruiter_id,start_work_date,resign_date")
      .in("status", STATUSES).or(`start_work_date.is.null,start_work_date.lte.${to}`)
      .or(`resign_date.is.null,resign_date.gte.${from}`).gt("id", lastId).order("id").limit(500);
    if (company) query = query.in("current_company_id", companyIds);
    const { data, error } = await query;
    if (error) throw error;
    const page = (data ?? []) as ExportWorker[];
    if (!page.length) break;
    for (const worker of page) {
      if (worker.status !== "resigned" || worker.resign_date) workers.push(worker);
    }
    if (workers.length > MAX_WORKERS) throw new RangeError("Vượt 20.000 người lao động. Hãy chọn từng công ty để xuất.");
    lastId = Number(page[page.length - 1].id);
    if (page.length < 500) break;
  }

  const staffNames = new Map<number, string>();
  const staffIds = [...new Set(workers.map((w) => Number(w.recruiter_id)).filter((id) => id > 0))];
  for (let i = 0; i < staffIds.length; i += ID_BATCH) {
    const { data, error } = await db.from("staff").select("id,full_name").in("id", staffIds.slice(i, i + ID_BATCH));
    if (error) throw error;
    for (const row of data ?? []) staffNames.set(Number(row.id), String(row.full_name ?? ""));
  }

  // Ma trận theo người và ngày, tra cứu O(1) khi ghi từng hàng.
  const dayIndex = new Map(days.map((day, index) => [day, index]));
  const matrix = new Map<number, string[]>();
  const workerIds = new Set(workers.map((w) => Number(w.id)));
  const loadEntries = async (ids?: number[]) => {
    let cursor: { worker: number; date: string } | undefined;
    for (;;) {
      let query = db.from("manual_worker_timesheets").select("worker_id,work_date,hours,shift_type,absent")
        .gte("work_date", from).lte("work_date", to).order("worker_id").order("work_date")
        .limit(PAGE);
      if (ids) query = query.in("worker_id", ids);
      if (cursor) query = query.or(`worker_id.gt.${cursor.worker},and(worker_id.eq.${cursor.worker},work_date.gt.${cursor.date})`);
      const { data, error } = await query;
      if (error) throw error;
      for (const entry of data ?? []) {
        const id = Number(entry.worker_id), index = dayIndex.get(String(entry.work_date));
        if (!workerIds.has(id) || index === undefined) continue;
        const row = matrix.get(id) ?? Array<string>(days.length).fill("");
        row[index] = entry.absent ? "X" : `${Number(entry.hours)}${entry.shift_type === "night" ? "Đ" : "N"}`;
        matrix.set(id, row);
      }
      if ((data?.length ?? 0) < PAGE) break;
      const last = data![data!.length - 1];
      cursor = { worker: Number(last.worker_id), date: String(last.work_date) };
    }
  };
  if (workers.length && !company) await loadEntries();
  else if (workers.length) {
    const ids = [...workerIds];
    for (let i = 0; i < ids.length; i += ID_BATCH) await loadEntries(ids.slice(i, i + ID_BATCH));
  }

  const groups = new Map<string, ExportWorker[]>();
  for (const worker of workers) {
    const name = companies.get(Number(worker.current_company_id)) || "Chưa có công ty";
    const group = groups.get(name) ?? [];
    group.push(worker);
    groups.set(name, group);
  }
  if (!groups.size) groups.set(company || "Bảng công", []);
  return writeManualTimesheetWorkbook(days, groups, staffNames, matrix);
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
      const row = sheet.addRow([i + 1, worker.full_name, staffNames.get(Number(worker.recruiter_id)) ?? "",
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
