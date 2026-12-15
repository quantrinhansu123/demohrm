import "server-only";

import { getSupabase } from "@/lib/server/db";
import type { ManualBoard, ManualEntry, ManualWorker } from "@/types/manual-timesheet";

const PAGE = 1000;
const WORKER_PAGE = 500;
const ID_BATCH = 200;
const STATUSES = ["working", "resigned", "on_leave", "blacklisted"];
type WorkerRow = { id: number; full_name: string; status: string; current_company_id: number | null; recruiter_id: number | null; resign_date: string | null };

export async function loadManualTimesheetBoard(days: string[], company: string): Promise<ManualBoard> {
  const db = getSupabase();
  const from = days[0], to = days[days.length - 1];
  const companies = new Map<number, string>();
  const readCompanies = async () => {
    for (let offset = 0; ; offset += PAGE) {
      let query = db.from("companies").select("id,short_name").order("id").range(offset, offset + PAGE - 1);
      if (company) query = query.eq("short_name", company);
      const { data, error } = await query;
      if (error) throw error;
      for (const row of data ?? []) companies.set(Number(row.id), String(row.short_name ?? ""));
      if ((data?.length ?? 0) < PAGE) break;
    }
  };
  const companiesReady = readCompanies();
  if (company) await companiesReady;
  if (company && !companies.size) return { workers: [], rows: [] };

  async function loadWorkers(): Promise<WorkerRow[]> {
    const workers: WorkerRow[] = [];
    let lastId = 0;
    for (;;) {
      let query = db.from("workers").select("id,full_name,status,current_company_id,recruiter_id,resign_date")
        .in("status", STATUSES).or(`start_work_date.is.null,start_work_date.lte.${to}`)
        .or(`resign_date.is.null,resign_date.gte.${from}`).gt("id", lastId).order("id").limit(WORKER_PAGE);
      if (company) query = query.in("current_company_id", [...companies.keys()]);
      const { data, error } = await query;
      if (error) throw error;
      const page = (data ?? []) as WorkerRow[];
      for (const row of page) if (row.status !== "resigned" || row.resign_date) workers.push(row);
      if (page.length < WORKER_PAGE) break;
      lastId = Number(page[page.length - 1].id);
    }
    return workers;
  }

  async function loadEntries(ids?: number[]): Promise<ManualEntry[]> {
    const rows: ManualEntry[] = [];
    let cursor: { id: number; date: string } | undefined;
    for (;;) {
      let query = db.from("manual_worker_timesheets").select("worker_id,work_date,hours,shift_type,absent")
        .gte("work_date", from).lte("work_date", to).order("worker_id").order("work_date").limit(PAGE);
      if (ids) query = query.in("worker_id", ids);
      if (cursor) query = query.or(`worker_id.gt.${cursor.id},and(worker_id.eq.${cursor.id},work_date.gt.${cursor.date})`);
      const { data, error } = await query;
      if (error) throw error;
      const page = (data ?? []) as ManualEntry[];
      rows.push(...page);
      if (page.length < PAGE) break;
      const last = page[page.length - 1];
      cursor = { id: Number(last.worker_id), date: last.work_date };
    }
    return rows;
  }

  // Khi chọn tất cả, đọc công song song với danh sách nhân sự.
  const [workers, allEntries] = await Promise.all([
    loadWorkers(), company ? Promise.resolve([]) : loadEntries(), companiesReady,
  ]);
  const workerIds = new Set(workers.map((worker) => Number(worker.id)));
  const staffIds = [...new Set(workers.map((worker) => Number(worker.recruiter_id)).filter((id) => id > 0))];
  const names = new Map<number, string>();
  const staffBatches: number[][] = [];
  for (let i = 0; i < staffIds.length; i += ID_BATCH) staffBatches.push(staffIds.slice(i, i + ID_BATCH));
  const entryBatches: number[][] = [];
  if (company) {
    const ids = [...workerIds];
    for (let i = 0; i < ids.length; i += ID_BATCH) entryBatches.push(ids.slice(i, i + ID_BATCH));
  }
  const rows = allEntries.filter((entry) => workerIds.has(Number(entry.worker_id)));
  // Giới hạn số truy vấn đồng thời để tránh gây tải đột biến lên Supabase.
  const tasks = [
    ...staffBatches.map((ids) => async () => {
      const { data, error } = await db.from("staff").select("id,full_name").in("id", ids);
      if (error) throw error;
      for (const person of data ?? []) names.set(Number(person.id), String(person.full_name ?? ""));
    }),
    ...entryBatches.map((ids) => async () => { rows.push(...await loadEntries(ids)); }),
  ];
  for (let i = 0; i < tasks.length; i += 4) await Promise.all(tasks.slice(i, i + 4).map((task) => task()));
  const result: ManualWorker[] = workers.map((worker) => ({
    id: Number(worker.id), name: worker.full_name,
    company: companies.get(Number(worker.current_company_id)) || "Chưa có công ty",
    recruiter: names.get(Number(worker.recruiter_id)) ?? "",
    status: worker.status === "blacklisted" ? "Blacklist" : worker.status,
  }));
  return { workers: result, rows };
}
