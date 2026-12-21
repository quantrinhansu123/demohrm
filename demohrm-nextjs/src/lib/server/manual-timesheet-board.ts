import "server-only";

import { getSupabase } from "@/lib/server/db";
import { showEmploymentOnTimesheet } from "@/lib/timesheet-period";
import type { ManualBoard, ManualEntry, ManualWorker } from "@/types/manual-timesheet";

const PAGE = 500;
const BATCH = 150;
function boardError(error: { code?: string; message: string }, table: string): never {
  throw Object.assign(new Error(error.message), { code: error.code, table });
}
type Period = { id: number; worker_id: number; company_id: number | null; recruiter_id: number | null;
  employment_type: string | null; start_date: string; end_date: string | null; lock_start: boolean; lock_end: boolean; kpi_excluded: boolean };
type WorkerDateRecord = { id: number; current_company_id: number | null; recruiter_id: number | null; employment_type: string | null; start_work_date: string };

/** Keep timesheet periods open when a worker has a start date but no resignation date. */
export async function ensureOpenPeriodsFromWorkerDates(days: string[], company: string): Promise<number> {
  const db = getSupabase();
  const companyRows = new Map<number, string>();
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await db.from("companies").select("id,short_name").order("id").range(offset, offset + PAGE - 1);
    if (error) boardError(error, "companies");
    for (const row of data ?? []) companyRows.set(Number(row.id), String(row.short_name ?? ""));
    if ((data?.length ?? 0) < PAGE) break;
  }
  const companyIds = company ? [...companyRows].filter(([, name]) => name === company).map(([id]) => id) : [];
  if (company && !companyIds.length) return 0;

  const workers: WorkerDateRecord[] = [];
  for (let offset = 0; ; offset += PAGE) {
    let query = db.from("workers").select("id,current_company_id,recruiter_id,employment_type,start_work_date")
      .is("staff_profile_id", null).not("current_company_id", "is", null).not("start_work_date", "is", null)
      .is("resign_date", null).lte("start_work_date", days[days.length - 1]).order("id").range(offset, offset + PAGE - 1);
    if (company) query = query.in("current_company_id", companyIds);
    const { data, error } = await query;
    if (error) boardError(error, "workers");
    workers.push(...(data ?? []) as WorkerDateRecord[]);
    if ((data?.length ?? 0) < PAGE) break;
  }
  if (!workers.length) return 0;

  const periods: Period[] = [];
  const ids = workers.map((worker) => Number(worker.id));
  for (let i = 0; i < ids.length; i += BATCH) {
    const { data, error } = await db.from("worker_employment_periods")
      .select("id,worker_id,company_id,recruiter_id,employment_type,start_date,end_date,lock_start,lock_end,kpi_excluded")
      .in("worker_id", ids.slice(i, i + BATCH)).order("start_date", { ascending: false });
    if (error) boardError(error, "worker_employment_periods");
    periods.push(...(data ?? []) as Period[]);
  }
  const byWorker = new Map<number, Period[]>();
  for (const period of periods) byWorker.set(Number(period.worker_id), [...(byWorker.get(Number(period.worker_id)) ?? []), period]);

  let changed = 0;
  for (const worker of workers) {
    const companyId = Number(worker.current_company_id);
    const sameCompany = (byWorker.get(Number(worker.id)) ?? []).filter((period) => Number(period.company_id) === companyId);
    const open = sameCompany.find((period) => period.end_date == null);
    if (open) {
      if (open.start_date > worker.start_work_date) {
        const { error } = await db.from("worker_employment_periods").update({
          start_date: open.start_date > worker.start_work_date ? worker.start_work_date : open.start_date,
        }).eq("id", open.id);
        if (error) boardError(error, "worker_employment_periods");
        changed += 1;
      }
      continue;
    }
    const last = sameCompany[0];
    if (last) {
      const { error } = await db.from("worker_employment_periods").update({
        start_date: last.start_date > worker.start_work_date ? worker.start_work_date : last.start_date,
        end_date: null,
      }).eq("id", last.id);
      if (error) boardError(error, "worker_employment_periods");
      changed += 1;
      continue;
    }
    const { error } = await db.from("worker_employment_periods").insert({
      worker_id: worker.id, company_id: companyId, recruiter_id: worker.recruiter_id,
      employment_type: worker.employment_type, start_date: worker.start_work_date, lock_start: false, lock_end: false,
    });
    if (error && error.code !== "23505") boardError(error, "worker_employment_periods");
    if (!error) changed += 1;
  }
  return changed;
}

export async function loadManualTimesheetBoard(days: string[], company: string): Promise<ManualBoard> {
  const db = getSupabase();
  const companies = new Map<number, string>();
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await db.from("companies").select("id,short_name").order("id").range(offset, offset + PAGE - 1);
    if (error) boardError(error, "companies");
    for (const row of data ?? []) companies.set(Number(row.id), String(row.short_name ?? ""));
    if ((data?.length ?? 0) < PAGE) break;
  }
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
  const savedIds = new Set<number>();
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await db.from("worker_period_timesheets").select("period_id")
      .gte("work_date", days[0]).lte("work_date", days[days.length - 1]).order("period_id").order("work_date").range(offset, offset + PAGE - 1);
    if (error) boardError(error, "worker_period_timesheets");
    for (const row of data ?? []) savedIds.add(Number(row.period_id));
    if ((data?.length ?? 0) < PAGE) break;
  }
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
  const rows: ManualEntry[] = [];
  const chunks = (ids: number[]) => Array.from({ length: Math.ceil(ids.length / BATCH) }, (_, i) => ids.slice(i * BATCH, (i + 1) * BATCH));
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
    ...chunks(periods.map((p) => Number(p.id))).map((ids) => async () => {
      let last: { id: number; date: string } | undefined;
      for (;;) {
        let query = db.from("worker_period_timesheets").select("period_id,work_date,hours,shift_type,absent")
          .in("period_id", ids).gte("work_date", days[0]).lte("work_date", days[days.length - 1])
          .order("period_id").order("work_date").limit(1000);
        if (last) query = query.or(`period_id.gt.${last.id},and(period_id.eq.${last.id},work_date.gt.${last.date})`);
        const { data, error } = await query;
        if (error) boardError(error, "worker_period_timesheets");
        const page = data ?? [];
        rows.push(...page as ManualEntry[]);
        if (page.length < 1000) break;
        const tail = page[page.length - 1];
        last = { id: Number(tail.period_id), date: String(tail.work_date) };
      }
    }),
  ];
  for (let i = 0; i < tasks.length; i += 4) await Promise.all(tasks.slice(i, i + 4).map((task) => task()));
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
