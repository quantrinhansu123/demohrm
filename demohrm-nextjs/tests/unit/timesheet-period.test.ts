import test from "node:test";
import assert from "node:assert/strict";
import { employmentOverlapsPeriod, pickProfilePeriod, showEmploymentOnTimesheet, timesheetPeriod } from "../../src/lib/timesheet-period";

test("NLĐ vào 21/11, nghỉ 29/11 vẫn có trong kỳ 26/11–25/12 khi chưa nhập công", () => {
  const days = timesheetPeriod("2026-12")!;
  assert.equal(employmentOverlapsPeriod("2026-11-21", "2026-11-29", days[0], days.at(-1)!), true);
});

test("show all employment periods overlapping the cycle", () => {
  const from = "2026-11-26", to = "2026-12-25";
  assert.equal(showEmploymentOnTimesheet("2026-12-16", "2026-12-16", from, to, false), true);
  assert.equal(showEmploymentOnTimesheet("2026-11-21", "2026-12-01", from, to, false), true);
  assert.equal(showEmploymentOnTimesheet("2026-11-21", "2026-11-29", from, to, true), true);
  assert.equal(showEmploymentOnTimesheet("2026-12-01", null, from, to, false), true);
  assert.equal(showEmploymentOnTimesheet("2026-12-01", "2027-01-02", from, to, false), true);
});
test("employment period overlap includes boundary dates and excludes periods outside the cycle", () => {
  const from = "2026-11-26", to = "2026-12-25";
  assert.equal(employmentOverlapsPeriod("2026-11-21", "2026-11-26", from, to), true);
  assert.equal(employmentOverlapsPeriod("2026-12-25", null, from, to), true);
  assert.equal(employmentOverlapsPeriod("2026-11-21", "2026-11-25", from, to), false);
  assert.equal(employmentOverlapsPeriod("2026-12-26", null, from, to), false);
});

test("hồ sơ đang làm chọn đợt đang mở, không mở lại đợt đã kết thúc cùng ngày bắt đầu", () => {
  const closed = { id: 560, start_date: "2026-12-16", end_date: "2026-12-16" };
  const open = { id: 562, start_date: "2026-12-16", end_date: null };
  assert.equal(pickProfilePeriod([closed, open], "2026-12-16", null)?.id, 562);
  assert.equal(pickProfilePeriod([open, closed], "2026-12-16", null)?.id, 562);
  assert.equal(pickProfilePeriod([open, closed], "2026-12-16", "2026-12-16")?.id, 560);
  assert.equal(pickProfilePeriod([{ ...open, start_date: "2026-12-20" }, closed], "2026-12-16", null)?.id, 562);
});
test("chọn đợt theo ngày hồ sơ khi không có đợt đang mở", () => {
  const closed = { id: 1, start_date: "2026-12-10", end_date: "2026-12-12" };
  assert.equal(pickProfilePeriod([closed], "2026-12-10", null)?.id, 1);
  assert.equal(pickProfilePeriod([closed], "2026-12-05", "2026-12-12")?.id, 1);
  assert.equal(pickProfilePeriod([closed], "2026-12-15", null), undefined);
  assert.equal(pickProfilePeriod([], "2026-12-15", null), undefined);
});
