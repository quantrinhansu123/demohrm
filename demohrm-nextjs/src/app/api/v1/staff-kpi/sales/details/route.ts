import { getAuth } from "@/lib/server/authctx";
import { apiError, json, searchParams } from "@/lib/server/http";
import { loadManualTimesheetBoard } from "@/lib/server/manual-timesheet-board";
import { timesheetPeriod } from "@/lib/timesheet-period";
import { canPeriodCountInKpi, kpiPeriodsByWorker } from "@/lib/sales-kpi";

export async function GET(req: Request): Promise<Response> {
  try {
    getAuth(req);
    const params = searchParams(req);
    const month = params.get("month") ?? "";
    const staffId = Number(params.get("staffId"));
    const days = timesheetPeriod(month);
    if (!days || !Number.isInteger(staffId) || staffId <= 0) return json({ error: "invalid", message: "Tháng hoặc nhân sự không hợp lệ." }, 400);
    const board = await loadManualTimesheetBoard(days, "");
    const people = new Map<number, { workerId: number; name: string; company: string; houseGrade: string; workDays: number; offDays: number }>();
    const periodToWorker = new Map<number, number>();
    for (const worker of board.workers) {
      if (worker.recruiterId !== staffId || !canPeriodCountInKpi(worker, days[days.length - 1])) continue;
      periodToWorker.set(worker.id, worker.workerId);
      const current = people.get(worker.workerId);
      if (!current) people.set(worker.workerId, { workerId: worker.workerId, name: worker.name, company: worker.company, houseGrade: worker.houseGrade ?? "", workDays: 0, offDays: 0 });
      else { current.company = worker.company; current.houseGrade = worker.houseGrade ?? ""; }
    }
    for (const row of board.rows) {
      const workerId = periodToWorker.get(row.period_id);
      if (workerId == null) continue;
      const person = people.get(workerId);
      if (!person) continue;
      if (row.absent) person.offDays += 1;
      else if (Number(row.hours) > 0) person.workDays += 1;
    }
    const periods = kpiPeriodsByWorker(board, staffId, days[days.length - 1]);
    return json({ workers: [...people.values()].map((person) => ({ ...person, periods: periods.get(person.workerId) ?? [] })).sort((a, b) => a.name.localeCompare(b.name, "vi")) });
  } catch (error) { return apiError(error); }
}
