import type { ManualBoard, ManualWorker } from "@/types/manual-timesheet";
import { RESIGNED_STATUS } from "@/lib/worker-status";

/**
 * Đợt chính thức đã nghỉ việc không tính KPI. Nghỉ sau ngày cuối kỳ thì kỳ đó vẫn tính,
 * để KPI các tháng trước không đổi khi NLĐ nghỉ về sau.
 */
export function canPeriodCountInKpi(period: ManualWorker, periodEnd: string): boolean {
  const resigned = period.status === RESIGNED_STATUS && (!period.endDate || period.endDate <= periodEnd);
  return !(period.employmentType === "official" && resigned);
}

/** Đợt được tính KPI: không bị tích "Không tính KPI" và không phải chính thức đã nghỉ. */
export function isPeriodInKpi(period: ManualWorker, periodEnd: string): boolean {
  return !period.kpiExcluded && canPeriodCountInKpi(period, periodEnd);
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

/** Một đợt làm việc trong cửa sổ chi tiết KPI. */
export type KpiPeriod = {
  id: number;
  employmentType: string;
  days: number;
  /** Có dòng công trong kỳ, kể cả dòng nghỉ. */
  entered: boolean;
  excluded: boolean;
};

/** Các đợt của từng NLĐ do một người phụ trách, gồm cả đợt đang bị tích "Không tính KPI" để bỏ tích được. */
export function kpiPeriodsByWorker(board: ManualBoard, staffId: number, periodEnd: string): Map<number, KpiPeriod[]> {
  const worked = workedDays(board.rows);
  const entered = new Set(board.rows.map((row) => row.period_id));
  const result = new Map<number, KpiPeriod[]>();
  for (const period of board.workers) {
    if (period.recruiterId !== staffId || !canPeriodCountInKpi(period, periodEnd)) continue;
    result.set(period.workerId, [...(result.get(period.workerId) ?? []), { id: period.id, employmentType: period.employmentType,
      days: worked.get(period.id) ?? 0, entered: entered.has(period.id), excluded: !!period.kpiExcluded }]);
  }
  return result;
}

const sumDays = (periods: KpiPeriod[]) => periods.reduce((sum, period) => sum + period.days, 0);

/** Phần đóng góp vào cột KPI. Cộng mọi NLĐ của một người phụ trách ra đúng cột KPI. */
export function workerKpiValue(periods: KpiPeriod[]): number {
  return sumDays(periods.filter((period) => !period.excluded && KPI_TYPES.includes(period.employmentType)));
}

/** Chữ ở cột "Công tính KPI", kèm lý do khi bằng 0 hoặc khác số ngày làm việc. */
export function workerKpiLabel(periods: KpiPeriod[]): string {
  const value = workerKpiValue(periods);
  const counted = periods.filter((period) => !period.excluded);
  if (!counted.length) return `${value} (không tính)`;
  const notes: string[] = [];
  const official = counted.filter((period) => period.employmentType === "official");
  if (value === 0 && official.length && !official.some((period) => period.entered)) notes.push("chưa nhập công");
  const excludedDays = sumDays(periods.filter((period) => period.excluded));
  if (excludedDays) notes.push(`${excludedDays} công không tính`);
  const otherTypeDays = sumDays(counted.filter((period) => !KPI_TYPES.includes(period.employmentType)));
  if (otherTypeDays) notes.push(`${otherTypeDays} công thuộc loại hình không tính KPI`);
  return notes.length ? `${value} (${notes.join("; ")})` : String(value);
}
