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

export type WorkerKpi = {
  /** Phần đóng góp vào cột KPI. Cộng mọi NLĐ của một người phụ trách ra đúng cột KPI. */
  kpiValue: number;
  /** Công của các đợt thời vụ, thử việc, chính thức có dưới 5 công. */
  underThresholdDays: number;
  /** Công của đợt có loại hình không tính KPI. */
  otherTypeDays: number;
  /** Có đợt chính thức và chưa đợt chính thức nào nhập công, nên được tính 1. */
  officialNotEntered: boolean;
};

/** KPI theo từng NLĐ của một người phụ trách, tính bằng chính calculateSalesKpi. */
export function salesKpiByWorker(board: ManualBoard, staffId: number, periodEnd: string): Map<number, WorkerKpi> {
  const periods = new Map<number, ManualWorker[]>();
  for (const period of board.workers) {
    if (period.recruiterId !== staffId || !isPeriodInKpi(period, periodEnd)) continue;
    periods.set(period.workerId, [...(periods.get(period.workerId) ?? []), period]);
  }
  return new Map([...periods].map(([workerId, workers]) => {
    const ids = new Set(workers.map((period) => period.id));
    const rows = board.rows.filter((row) => ids.has(row.period_id));
    const result: WorkerKpi = {
      kpiValue: calculateSalesKpi({ workers, rows }, periodEnd).reduce((sum, sale) => sum + sale.value, 0),
      underThresholdDays: 0, otherTypeDays: 0, officialNotEntered: false,
    };
    for (const period of workers) {
      const days = rows.filter((row) => row.period_id === period.id && !row.absent && Number(row.hours) > 0).length;
      if (!["seasonal", "probation", "official"].includes(period.employmentType)) result.otherTypeDays += days;
      else if (days < 5) result.underThresholdDays += days;
    }
    const official = new Set(workers.filter((period) => period.employmentType === "official").map((period) => period.id));
    result.officialNotEntered = official.size > 0 && !rows.some((row) => official.has(row.period_id));
    return [workerId, result];
  }));
}

/** Chữ ở cột "Công tính KPI", kèm lý do khi khác số ngày làm việc. */
export function workerKpiLabel(kpi: WorkerKpi): string {
  const notes: string[] = [];
  if (kpi.officialNotEntered) notes.push(kpi.kpiValue === 1 ? "chưa nhập công" : "gồm 1 chính thức chưa nhập công");
  if (kpi.underThresholdDays) notes.push(kpi.kpiValue === 0 ? "dưới 5 công, chưa tính" : `${kpi.underThresholdDays} công ở đợt dưới 5 công, chưa tính`);
  if (kpi.otherTypeDays) notes.push(`${kpi.otherTypeDays} công thuộc loại hình không tính KPI`);
  return notes.length ? `${kpi.kpiValue} (${notes.join("; ")})` : String(kpi.kpiValue);
}
