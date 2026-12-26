import test from "node:test";
import assert from "node:assert/strict";
import { calculateSalesKpi, countOfficialWorkers, kpiPeriodsByWorker, workerKpiLabel, workerKpiValue } from "../../src/lib/sales-kpi";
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
  assert.deepEqual(calculateSalesKpi({ workers, rows }, "2026-12-25"), [{ staffId: 7, value: 3 }, { staffId: 8, value: 0 }]);
});

test("Thử việc tính ngày có công, bỏ KPI theo đợt không ảnh hưởng đợt khác", () => {
  const excluded = { ...period(1, 10, "official"), kpiExcluded: true };
  const probation = period(2, 11, "probation");
  const rows = [1,2].map((id) => ({ period_id: id, work_date: "2026-12-01", hours: 8, shift_type: "day" as const, absent: false }));
  assert.deepEqual(calculateSalesKpi({ workers: [excluded, probation], rows }, "2026-12-25"), [{ staffId: 7, value: 1 }]);
});

test("Cộng mọi ngày đi làm, kể cả đợt dưới 5 công", () => {
  const workers = [period(1, 1, "seasonal"), period(2, 2, "official"), period(3, 3, "probation"), period(4, 4, "official")];
  const rows = [1, 2, 3].flatMap((id) => Array.from({ length: id }, (_, i) => ({
    period_id: id, work_date: `2026-12-0${i + 1}`, hours: 8, shift_type: "day" as const, absent: false,
  })));
  assert.deepEqual(calculateSalesKpi({ workers, rows }, "2026-12-25"), [{ staffId: 7, value: 6 }]);
});

test("Chính thức đã nghỉ không tính KPI, thời vụ đã nghỉ và đợt chính thức còn làm vẫn tính", () => {
  const resigned = (p: ManualWorker, endDate: string | null) => ({ ...p, status: "resigned", endDate });
  const workers = [resigned(period(1, 1, "official"), "2026-12-10"), resigned(period(2, 2, "official"), null),
    resigned(period(3, 3, "seasonal"), "2026-12-10"), resigned(period(4, 4, "official"), "2026-12-10"), period(5, 4, "official")];
  const rows = [1, 3, 4, 5].flatMap((id) => Array.from({ length: 5 }, (_, i) => ({
    period_id: id, work_date: `2026-12-0${i + 1}`, hours: 8, shift_type: "day" as const, absent: false,
  })));
  assert.deepEqual(calculateSalesKpi({ workers, rows }, "2026-12-25"), [{ staffId: 7, value: 10 }]);
});

test("Chính thức nghỉ sau ngày cuối kỳ vẫn tính KPI của kỳ đó", () => {
  const worker = { ...period(1, 1, "official"), status: "resigned", endDate: "2026-12-26" };
  const rows = [{ period_id: 1, work_date: "2026-12-01", hours: 8, shift_type: "day" as const, absent: false }];
  assert.deepEqual(calculateSalesKpi({ workers: [worker], rows }, "2026-12-25"), [{ staffId: 7, value: 1 }]);
  assert.deepEqual([...countOfficialWorkers({ workers: [worker], rows: [] }, "2026-12-25")], [[7, 1]]);
  assert.deepEqual([...countOfficialWorkers({ workers: [worker], rows: [] }, "2027-01-25")], []);
  assert.deepEqual(calculateSalesKpi({ workers: [worker], rows }, "2027-01-25"), []);
});

test("Chính thức có công chỉ tính ở cột KPI, không đếm ở cột chính thức", () => {
  const resigned = { ...period(2, 2, "official"), status: "resigned", endDate: "2026-12-10" };
  const rows = Array.from({ length: 20 }, (_, i) => ({
    period_id: 1, work_date: `2026-12-${String(i + 1).padStart(2, "0")}`, hours: 8, shift_type: "day" as const, absent: false,
  }));
  const one = { workers: [period(1, 1, "official"), resigned], rows };
  assert.deepEqual(calculateSalesKpi(one, "2026-12-25"), [{ staffId: 7, value: 20 }]);
  assert.deepEqual([...countOfficialWorkers(one, "2026-12-25")], []);
  const twoPeriods = { workers: [period(1, 1, "official"), period(3, 1, "official"), period(4, 4, "seasonal")], rows };
  assert.deepEqual([...countOfficialWorkers(twoPeriods, "2026-12-25")], []);
  // Công ở đợt thời vụ của cùng NLĐ cũng tính là đã có ngày đi làm.
  const changedType = { workers: [period(1, 1, "seasonal"), period(3, 1, "official", 8)], rows };
  assert.deepEqual([...countOfficialWorkers(changedType, "2026-12-25")], []);
  // Hai đợt chính thức chưa có công vẫn là một người.
  assert.deepEqual([...countOfficialWorkers({ ...twoPeriods, rows: [] }, "2026-12-25")], [[7, 1]]);
});

test("Chính thức chưa có ngày đi làm tính 0 ở cột KPI và 1 ở cột chính thức", () => {
  const workers = [1, 2, 3].map((id) => period(id, id, "official"));
  const rows = [
    { period_id: 2, work_date: "2026-12-01", hours: null, shift_type: "day" as const, absent: true },
    { period_id: 3, work_date: "2026-12-01", hours: 8, shift_type: "day" as const, absent: false },
  ];
  assert.deepEqual(calculateSalesKpi({ workers, rows }, "2026-12-25"), [{ staffId: 7, value: 1 }]);
  assert.deepEqual([...countOfficialWorkers({ workers, rows }, "2026-12-25")], [[7, 2]]);
  assert.deepEqual([...countOfficialWorkers({ workers, rows: [] }, "2026-12-25")], [[7, 3]]);
});

test("Tổng công tính KPI theo NLĐ bằng cột KPI và ghi đúng lý do", () => {
  const resigned = { ...period(9, 8, "official"), status: "resigned", endDate: null };
  const workers = [period(1, 1, "seasonal"), period(2, 2, "seasonal"), period(3, 3, "official"), period(4, 4, "official"),
    period(5, 5, "seasonal"), period(6, 5, "probation"), period(7, 6, "seasonal"), period(8, 6, "official"), resigned,
    period(10, 9, "official"), period(11, 10, ""), period(12, 11, "seasonal"), period(13, 1, "seasonal", 8)];
  const days: Record<number, number> = { 1: 5, 2: 4, 3: 20, 5: 6, 6: 3, 7: 6, 9: 8, 11: 7, 13: 9 };
  const rows = [...Object.entries(days).flatMap(([id, count]) => Array.from({ length: count }, (_, i) => ({
    period_id: Number(id), work_date: `2026-12-${String(i + 1).padStart(2, "0")}`, hours: 8, shift_type: "day" as const, absent: false,
  }))), { period_id: 10, work_date: "2026-12-01", hours: null, shift_type: "day" as const, absent: true }];
  const board = { workers, rows };
  for (const { staffId, value } of calculateSalesKpi(board, "2026-12-25")) {
    const byWorker = kpiPeriodsByWorker(board, staffId, "2026-12-25");
    assert.equal([...byWorker.values()].reduce((sum, periods) => sum + workerKpiValue(periods), 0), value);
  }
  const labels = [...kpiPeriodsByWorker(board, 7, "2026-12-25")].map(([id, periods]) => [id, workerKpiLabel(periods)]);
  assert.deepEqual(labels, [[1, "5"], [2, "4"], [3, "20"], [4, "0 (chưa có ngày đi làm, tính 1 ở KPI NLĐ chính thức)"],
    [5, "9"], [6, "6"], [9, "0 (chưa có ngày đi làm, tính 1 ở KPI NLĐ chính thức)"],
    [10, "0 (7 công thuộc loại hình không tính KPI)"], [11, "0"]]);
});

test("Chi tiết giữ NLĐ bị tích Không tính KPI, tính 0 và tổng vẫn bằng cột KPI", () => {
  const off = (p: ManualWorker) => ({ ...p, kpiExcluded: true });
  const workers = [off(period(1, 1, "seasonal")), off(period(2, 2, "official")), period(3, 3, "seasonal"), off(period(4, 3, "probation")),
    off({ ...period(5, 5, "official"), status: "resigned", endDate: "2026-12-10" })];
  const rows = [1, 3, 4, 5].flatMap((id) => Array.from({ length: id + 1 }, (_, i) => ({
    period_id: id, work_date: `2026-12-0${i + 1}`, hours: 8, shift_type: "day" as const, absent: false,
  })));
  const details = kpiPeriodsByWorker({ workers, rows }, 7, "2026-12-25");
  assert.deepEqual([...details].map(([id, periods]) => [id, workerKpiLabel(periods)]),
    [[1, "0 (không tính)"], [2, "0 (không tính)"], [3, "4 (5 công không tính)"]]);
  assert.deepEqual(calculateSalesKpi({ workers, rows }, "2026-12-25"), [{ staffId: 7, value: 4 }]);
  assert.equal([...details.values()].reduce((sum, periods) => sum + workerKpiValue(periods), 0), 4);
});

test("Tích Không tính KPI trừ cả công lẫn số NLĐ chính thức, bỏ tích thì cộng lại", () => {
  const workers = [period(1, 1, "seasonal"), period(2, 2, "official"), period(3, 3, "official"), period(4, 4, "seasonal")];
  const rows = [1, 2, 4].flatMap((id) => Array.from({ length: 3 }, (_, i) => ({
    period_id: id, work_date: `2026-12-0${i + 1}`, hours: 8, shift_type: "day" as const, absent: false,
  })));
  const excluded = workers.map((p) => p.id < 4 ? { ...p, kpiExcluded: true } : p);
  assert.deepEqual(calculateSalesKpi({ workers, rows }, "2026-12-25"), [{ staffId: 7, value: 9 }]);
  assert.deepEqual([...countOfficialWorkers({ workers, rows }, "2026-12-25")], [[7, 1]]);
  assert.deepEqual(calculateSalesKpi({ workers: excluded, rows }, "2026-12-25"), [{ staffId: 7, value: 3 }]);
  assert.deepEqual([...countOfficialWorkers({ workers: excluded, rows }, "2026-12-25")], []);
});
