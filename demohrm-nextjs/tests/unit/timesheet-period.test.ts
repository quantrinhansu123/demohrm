import test from "node:test";
import assert from "node:assert/strict";
import { employmentOverlapsPeriod, timesheetPeriod } from "../../src/lib/timesheet-period";

test("NLĐ vào 21/11, nghỉ 29/11 vẫn có trong kỳ 26/11–25/12 khi chưa nhập công", () => {
  const days = timesheetPeriod("2026-12")!;
  assert.equal(employmentOverlapsPeriod("2026-11-21", "2026-11-29", days[0], days.at(-1)!), true);
});
test("Giới hạn kỳ công tính cả hai đầu và loại đợt nằm ngoài kỳ", () => {
  const from = "2026-11-26", to = "2026-12-25";
  assert.equal(employmentOverlapsPeriod("2026-11-21", "2026-11-26", from, to), true);
  assert.equal(employmentOverlapsPeriod("2026-12-25", null, from, to), true);
  assert.equal(employmentOverlapsPeriod("2026-11-21", "2026-11-25", from, to), false);
  assert.equal(employmentOverlapsPeriod("2026-12-26", null, from, to), false);
});
