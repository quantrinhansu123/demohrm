import "server-only";

import { getSupabase } from "@/lib/server/db";
import { pickProfilePeriod, showEmploymentOnTimesheet } from "@/lib/timesheet-period";
import type { ManualBoard, ManualEntry, ManualWorker } from "@/types/manual-timesheet";

const PAGE = 500;
const BATCH = 150;
function boardError(error: { code?: string; message: string }, table: string): never {
  throw Object.assign(new Error(error.message), { code: error.code, table });
}
type Period = { id: number; worker_id: number; company_id: number | null; recruiter_id: number | null;
  employment_type: string | null; start_date: string; end_date: string | null; lock_start: boolean; lock_end: boolean; kpi_excluded: boolean };
type WorkerDateRecord = { id: number; current_company_id: number | null; recruiter_id: number | null; employment_type: string | null; start_work_date: string; resign_date: string | null };

/** Chạy tối đa `size` lượt đọc cùng lúc. */
async function inBatches<T>(items: T[], size: number, run: (item: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(run));
}
function chunks(ids: number[]): number[][] {
  return Array.from({ length: Math.ceil(ids.length / BATCH) }, (_, i) => ids.slice(i * BATCH, (i + 1) * BATCH));
}

async function loadCompanyNames(): Promise<Map<number, string>> {
  const companies = new Map<number, string>();
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await getSupabase().from("companies").select("id,short_name").order("id").range(offset, offset + PAGE - 1);
    if (error) boardError(error, "companies");
    for (const row of data ?? []) companies.set(Number(row.id), String(row.short_name ?? ""));
    if ((data?.length ?? 0) < PAGE) return companies;
  }
}

/** Trang đầu trả về tổng số dòng, các trang sau đọc song song. */
async function loadSavedRows(days: string[]): Promise<ManualEntry[]> {
  const db = getSupabase();
  const readPage = async (offset: number, withCount: boolean) => {
    const { data, error, count } = await db.from("worker_period_timesheets")
      .select("period_id,work_date,hours,shift_type,absent", withCount ? { count: "exact" } : undefined)
      .gte("work_date", days[0]).lte("work_date", days[days.length - 1]).order("period_id").order("work_date").range(offset, offset + PAGE - 1);
    if (error) boardError(error, "worker_period_timesheets");
    return { rows: (data ?? []) as ManualEntry[], count: count ?? 0 };
  };
  const first = await readPage(0, true);
  const pages: ManualEntry[][] = [first.rows];
  const offsets: number[] = [];
  for (let offset = PAGE; offset < first.count; offset += PAGE) offsets.push(offset);
  await inBatches(offsets, 6, async (offset) => { pages[offset / PAGE] = (await readPage(offset, false)).rows; });
  // Dòng được thêm trong lúc đọc: đọc tiếp cho đến khi hết.
  while (pages[pages.length - 1].length === PAGE) pages.push((await readPage(pages.length * PAGE, false)).rows);
  return pages.flat();
}

/** Maintain internal attendance references from the dates entered on the worker profile. */
export async function ensureOpenPeriodsFromWorkerDates(days: string[], company: string): Promise<number> {
  const db = getSupabase();
  const companyRows = new Map<number, string>();
  for (let offset = 0; company; offset += PAGE) {
    const { data, error } = await db.from("companies").select("id,short_name").eq("short_name", company).order("id").range(offset, offset + PAGE - 1);
    if (error) boardError(error, "companies");
    for (const row of data ?? []) companyRows.set(Number(row.id), String(row.short_name ?? ""));
    if ((data?.length ?? 0) < PAGE) break;
  }
  const companyIds = company ? [...companyRows].filter(([, name]) => name === company).map(([id]) => id) : [];
  if (company && !companyIds.length) return 0;

  const workers: WorkerDateRecord[] = [];
  for (let offset = 0; ; offset += PAGE) {
    let query = db.from("workers").select("id,current_company_id,recruiter_id,employment_type,start_work_date,resign_date")
      .is("staff_profile_id", null).not("current_company_id", "is", null).not("start_work_date", "is", null)
      .lte("start_work_date", days[days.length - 1]).order("id").range(offset, offset + PAGE - 1);
    if (company) query = query.in("current_company_id", companyIds);
    const { data, error } = await query;
    if (error) boardError(error, "workers");
    workers.push(...(data ?? []) as WorkerDateRecord[]);
    if ((data?.length ?? 0) < PAGE) break;
  }
  if (!workers.length) return 0;

  const periods: Period[] = [];
  const ids = workers.map((worker) => Number(worker.id));
  await inBatches(chunks(ids), 4, async (batch) => {
    const { data, error } = await db.from("worker_employment_periods")
      .select("id,worker_id,company_id,recruiter_id,employment_type,start_date,end_date,lock_start,lock_end,kpi_excluded")
      .in("worker_id", batch).order("start_date", { ascending: false });
    if (error) boardError(error, "worker_employment_periods");
    periods.push(...(data ?? []) as Period[]);
  });
  const byWorker = new Map<number, Period[]>();
  for (const period of periods) byWorker.set(Number(period.worker_id), [...(byWorker.get(Number(period.worker_id)) ?? []), period]);

  let changed = 0;
  for (let offset = 0; offset < workers.length; offset += 4) {
    await Promise.all(workers.slice(offset, offset + 4).map(async (worker) => {
    const companyId = Number(worker.current_company_id);
    const sameCompany = (byWorker.get(Number(worker.id)) ?? []).filter((period) => Number(period.company_id) === companyId);
    // Match the current profile first; retain separate earlier employment history.
    const current = pickProfilePeriod(sameCompany, worker.start_work_date, worker.resign_date);
    if (worker.resign_date && worker.resign_date < worker.start_work_date) return;
    if (current) {
      if (current.start_date === worker.start_work_date && current.end_date === worker.resign_date) return;
      const { error } = await db.from("worker_employment_periods").update({
        start_date: worker.start_work_date,
        end_date: worker.resign_date,
      }).eq("id", current.id);
      // One conflicting profile must not block the whole board.
      if (error?.code === "23505") {
        console.error("employment_period_sync_conflict", { workerId: worker.id, periodId: current.id });
        return;
      }
      if (error) boardError(error, "worker_employment_periods");
      changed += 1;
      return;
    }
    const { data: inserted, error } = await db.from("worker_employment_periods").insert({
      worker_id: worker.id, company_id: companyId, recruiter_id: worker.recruiter_id,
      employment_type: worker.employment_type, start_date: worker.start_work_date, lock_start: false, lock_end: false,
    }).select("id").single();
    if (error && error.code !== "23505") boardError(error, "worker_employment_periods");
    if (inserted && worker.resign_date) {
      const { error: endError } = await db.from("worker_employment_periods")
        .update({ end_date: worker.resign_date }).eq("id", inserted.id);
      if (endError) boardError(endError, "worker_employment_periods");
    }
    if (!error) changed += 1;
    }));
  }
  return changed;
}

export async function loadManualTimesheetBoard(days: string[], company: string): Promise<ManualBoard> {
  const db = getSupabase();
  // Đợt làm việc phải đọc sau khi đồng bộ xong; tên công ty và công đã nhập thì đọc cùng lúc.
  const [companies, savedRows] = await Promise.all([loadCompanyNames(), loadSavedRows(days), ensureOpenPeriodsFromWorkerDates(days, company)]);
  const companyIds = [...companies].filter(([, name]) => name === company).map(([id]) => id);
  if (company && !companyIds.length) return { workers: [], rows: [] };
  const periods: Period[] = [];
  let cursor = 0;
  for (;;) {
    let query = db.from("worker_employment_periods")
      .select("id,worker_id,company_id,recruiter_id,employment_type,start_date,end_date,lock_start,lock_end,kpi_excluded")
      .lte("start_date", days[days.length - 1]).or(`end_date.is.null,end_date.gte.${days[0]}`)
      .gt("id", cursor).order("id").limit(PAGE);
    if (company) query = query.in("company_id", companyIds);
    const { data, error } = await query;
    if (error) boardError(error, "worker_employment_periods");
    const page = (data ?? []) as Period[];
    periods.push(...page);
    if (page.length < PAGE) break;
    cursor = Number(page[page.length - 1].id);
  }
  const savedIds = new Set(savedRows.map((row) => Number(row.period_id)));
  const known = new Set(periods.map((p) => Number(p.id)));
  const missing = [...savedIds].filter((id) => !known.has(id));
  for (let i = 0; i < missing.length; i += BATCH) {
    let query = db.from("worker_employment_periods")
      .select("id,worker_id,company_id,recruiter_id,employment_type,start_date,end_date,lock_start,lock_end,kpi_excluded").in("id", missing.slice(i, i + BATCH));
    if (company) query = query.in("company_id", companyIds);
    const { data, error } = await query;
    if (error) boardError(error, "worker_employment_periods");
    periods.push(...(data ?? []) as Period[]);
  }
  const people = new Map<number, { full_name: string; status: string; staff_profile_id: number | null; house_grade_id: number | null }>();
  const houseGrades = new Map<number, string>();
  const names = new Map<number, string>();
  const periodIds = new Set(periods.map((period) => Number(period.id)));
  const rows = savedRows.filter((row) => periodIds.has(Number(row.period_id)));
  const tasks: Array<() => Promise<void>> = [
    ...chunks([...new Set(periods.map((p) => Number(p.worker_id)))]).map((ids) => async () => {
      const { data, error } = await db.from("workers").select("id,full_name,status,staff_profile_id,house_grade_id").in("id", ids);
      if (error) boardError(error, "workers");
      for (const w of data ?? []) people.set(Number(w.id), { full_name: String(w.full_name), status: String(w.status), staff_profile_id: w.staff_profile_id, house_grade_id: w.house_grade_id == null ? null : Number(w.house_grade_id) });
    }),
    ...chunks([...new Set(periods.map((p) => Number(p.recruiter_id)).filter((id) => id > 0))]).map((ids) => async () => {
      const { data, error } = await db.from("staff").select("id,full_name").in("id", ids);
      if (error) boardError(error, "staff");
      for (const s of data ?? []) names.set(Number(s.id), String(s.full_name ?? ""));
    }),
  ];
  await inBatches(tasks, 4, (task) => task());
  const gradeIds = [...new Set([...people.values()].map((p) => p.house_grade_id).filter((id): id is number => id != null))];
  for (let i = 0; i < gradeIds.length; i += BATCH) {
    const { data, error } = await db.from("house_grades").select("id,code").in("id", gradeIds.slice(i, i + BATCH));
    if (error) boardError(error, "house_grades");
    for (const grade of data ?? []) houseGrades.set(Number(grade.id), String(grade.code));
  }
  const worked = new Set(rows.filter((r) => !r.absent && Number(r.hours) > 0).map((r) => Number(r.period_id)));
  const workers: ManualWorker[] = periods.filter((p) => people.has(Number(p.worker_id)) && !people.get(Number(p.worker_id))?.staff_profile_id &&
    showEmploymentOnTimesheet(p.start_date, p.end_date, days[0], days[days.length - 1], worked.has(Number(p.id)))).map((p) => ({
    id: Number(p.id), workerId: Number(p.worker_id), name: people.get(Number(p.worker_id))?.full_name ?? "Chưa cập nhật",
    company: companies.get(Number(p.company_id)) || "Chưa có công ty", recruiter: names.get(Number(p.recruiter_id)) ?? "",
    recruiterId: p.recruiter_id == null ? null : Number(p.recruiter_id), employmentType: p.employment_type ?? "",
    status: p.end_date ? "resigned" : people.get(Number(p.worker_id))?.status ?? "working",
    houseGrade: people.get(Number(p.worker_id))?.house_grade_id ? houseGrades.get(people.get(Number(p.worker_id))!.house_grade_id!) ?? "" : "",
    startDate: p.start_date, endDate: p.end_date, lockStart: p.lock_start, lockEnd: p.lock_end, kpiExcluded: p.kpi_excluded,
  }));
  return { workers, rows };
}
