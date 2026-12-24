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

/** Số ngày đi làm của từng đợt. Dòng nghỉ không tính. */
function workedDays(rows: ManualBoard["rows"]): Map<number, number> {
  const worked = new Map<number, number>();
  for (const entry of rows) {
    if (!entry.absent && Number(entry.hours) > 0) worked.set(entry.period_id, (worked.get(entry.period_id) ?? 0) + 1);
  }
  return worked;
}

/** Số NLĐ chính thức có ngày đi làm trong kỳ của từng người phụ trách. Mỗi NLĐ đếm một lần, không phụ thuộc số công. */
export function countOfficialWorkers(board: ManualBoard, periodEnd: string): Map<number, number> {
  const worked = workedDays(board.rows);
  const workers = new Map<number, Set<number>>();
  for (const period of board.workers) {
    if (period.employmentType !== "official" || !period.recruiterId || !worked.has(period.id) || !isPeriodInKpi(period, periodEnd)) continue;
    const ids = workers.get(period.recruiterId) ?? new Set<number>();
    workers.set(period.recruiterId, ids.add(period.workerId));
  }
  return new Map([...workers].map(([staffId, ids]) => [staffId, ids.size]));
}

const KPI_TYPES = ["seasonal", "probation", "official"];

/** Cộng mọi ngày đi làm, không có ngưỡng số công. NLĐ chưa có công, kể cả chính thức, tính 0. */
export function calculateSalesKpi(board: ManualBoard, periodEnd: string) {
  const worked = workedDays(board.rows);
  const sales = new Map<number, number>();
  for (const period of board.workers) {
    if (!period.recruiterId || !isPeriodInKpi(period, periodEnd)) continue;
    const days = KPI_TYPES.includes(period.employmentType) ? worked.get(period.id) ?? 0 : 0;
    sales.set(period.recruiterId, (sales.get(period.recruiterId) ?? 0) + days);
  }
  return [...sales].map(([staffId, value]) => ({ staffId, value }));
}

export type WorkerKpi = {
  /** Phần đóng góp vào cột KPI. Cộng mọi NLĐ của một người phụ trách ra đúng cột KPI. */
  kpiValue: number;
  /** Công của đợt có loại hình không tính KPI. */
  otherTypeDays: number;
  /** Có đợt chính thức và chưa đợt chính thức nào nhập công. */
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
      otherTypeDays: 0, officialNotEntered: false,
    };
    for (const period of workers) {
      if (KPI_TYPES.includes(period.employmentType)) continue;
      result.otherTypeDays += rows.filter((row) => row.period_id === period.id && !row.absent && Number(row.hours) > 0).length;
    }
    const official = new Set(workers.filter((period) => period.employmentType === "official").map((period) => period.id));
    result.officialNotEntered = official.size > 0 && !rows.some((row) => official.has(row.period_id));
    return [workerId, result];
  }));
}

/** Chữ ở cột "Công tính KPI", kèm lý do khi bằng 0 vì chưa nhập công hoặc khác số ngày làm việc. */
export function workerKpiLabel(kpi: WorkerKpi): string {
  const notes: string[] = [];
  if (kpi.officialNotEntered && kpi.kpiValue === 0) notes.push("chưa nhập công");
  if (kpi.otherTypeDays) notes.push(`${kpi.otherTypeDays} công thuộc loại hình không tính KPI`);
  return notes.length ? `${kpi.kpiValue} (${notes.join("; ")})` : String(kpi.kpiValue);
}
