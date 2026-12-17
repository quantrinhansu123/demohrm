import test from "node:test";
import assert from "node:assert/strict";
import { calculateSalesKpi } from "../../src/lib/sales-kpi";
import type { ManualWorker } from "../../src/types/manual-timesheet";

function period(id: number, workerId: number, employmentType: string, recruiterId = 7): ManualWorker {
  return { id, workerId, employmentType, recruiterId, name: "Trùng tên", company: "A", recruiter: "Sale",
    status: "working", startDate: "2026-11-26", endDate: null, lockStart: true, lockEnd: true };
}
test("KPI sale phân biệt đợt, ngày nghỉ và chính thức chưa nhập công", () => {
  const workers = [period(1, 10, "seasonal"), period(2, 10, "seasonal"), period(3, 11, "official"),
    period(4, 12, "official"), period(5, 13, "official", 8), period(6, 11, "official")];
  const rows = [
    { period_id: 1, work_date: "2026-11-27", hours: 8, shift_type: "day" as const, absent: false },
    { period_id: 2, work_date: "2026-11-27", hours: 4, shift_type: "day" as const, absent: false },
    { period_id: 3, work_date: "2026-11-28", hours: null, shift_type: "day" as const, absent: true },
    { period_id: 6, work_date: "2026-11-29", hours: 8, shift_type: "night" as const, absent: false },
  ];
  assert.deepEqual(calculateSalesKpi({ workers, rows }), [{ staffId: 7, value: 1 }, { staffId: 8, value: 1 }]);
});

test("Thử việc tính ngày có công, bỏ KPI theo đợt không ảnh hưởng đợt khác", () => {
  const excluded = { ...period(1, 10, "official"), kpiExcluded: true };
  const probation = period(2, 11, "probation");
  const rows = [1,2].map((id) => ({ period_id: id, work_date: "2026-12-01", hours: 8, shift_type: "day" as const, absent: false }));
  assert.deepEqual(calculateSalesKpi({ workers: [excluded, probation], rows }), [{ staffId: 7, value: 0 }]);
});

test("Ngưỡng 5 công áp dụng cho từng đợt, kể cả chính thức đã nhập công", () => {
  const workers = [period(1, 1, "seasonal"), period(2, 2, "official"), period(3, 3, "probation"), period(4, 4, "official")];
  const rows = [1, 2, 3].flatMap((id) => Array.from({ length: id === 1 ? 4 : 5 }, (_, i) => ({
    period_id: id, work_date: `2026-12-0${i + 1}`, hours: 8, shift_type: "day" as const, absent: false,
  })));
  assert.deepEqual(calculateSalesKpi({ workers, rows }), [{ staffId: 7, value: 11 }]);
});
