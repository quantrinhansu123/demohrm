import type { ManualBoard, ManualWorker } from "@/types/manual-timesheet";
import { RESIGNED_STATUS } from "@/lib/worker-status";

/**
 * Đợt chính thức đã nghỉ việc không tính KPI. Nghỉ sau ngày cuối kỳ thì kỳ đó vẫn tính,
 * để KPI các tháng trước không đổi khi NLĐ nghỉ về sau.
 */
export function isPeriodInKpi(period: ManualWorker, periodEnd: string): boolean {
  if (period.kpiExcluded) return false;
  const resigned = period.status === RESIGNED_STATUS && (!period.endDate || period.endDate <= periodEnd);
  return !(period.employmentType === "official" && resigned);
}

/** Số NLĐ chính thức của từng người phụ trách. Mỗi NLĐ đếm một lần, không phụ thuộc số công. */
export function countOfficialWorkers(board: ManualBoard, periodEnd: string): Map<number, number> {
  const workers = new Map<number, Set<number>>();
  for (const period of board.workers) {
    if (period.employmentType !== "official" || !period.recruiterId || !isPeriodInKpi(period, periodEnd)) continue;
    const ids = workers.get(period.recruiterId) ?? new Set<number>();
    workers.set(period.recruiterId, ids.add(period.workerId));
  }
  return new Map([...workers].map(([staffId, ids]) => [staffId, ids.size]));
}

/** Từ 5 ngày công mới tính KPI. Chính thức chưa nhập công tính một người. */
export function calculateSalesKpi(board: ManualBoard, periodEnd: string) {
  const worked = new Map<number, number>();
  const entered = new Set<number>();
  for (const entry of board.rows) {
    entered.add(entry.period_id);
    if (!entry.absent && Number(entry.hours) > 0) worked.set(entry.period_id, (worked.get(entry.period_id) ?? 0) + 1);
  }
  const sales = new Map<number, { workDays: number; officialWorkers: Set<number>; officialEntered: Map<number, number> }>();
  for (const period of board.workers) {
    if (!period.recruiterId || !isPeriodInKpi(period, periodEnd)) continue;
    const sale = sales.get(period.recruiterId) ?? { workDays: 0, officialWorkers: new Set<number>(), officialEntered: new Map<number, number>() };
    const count = worked.get(period.id) ?? 0;
    if ((period.employmentType === "seasonal" || period.employmentType === "probation") && count >= 5) sale.workDays += count;
    if (period.employmentType === "official") {
      sale.officialWorkers.add(period.workerId);
      if (entered.has(period.id)) sale.officialEntered.set(period.workerId, (sale.officialEntered.get(period.workerId) ?? 0) + (count >= 5 ? count : 0));
    }
    sales.set(period.recruiterId, sale);
  }
  return [...sales].map(([staffId, sale]) => ({ staffId, value: sale.workDays + [...sale.officialWorkers].reduce(
    (sum, id) => sum + (sale.officialEntered.get(id) ?? 1), 0) }));
}
