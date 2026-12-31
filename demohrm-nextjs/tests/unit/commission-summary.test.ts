import test from "node:test";
import assert from "node:assert/strict";
import { buildCommissionSummary } from "../../src/lib/commission-summary";

const companies = [
  { id: 1, short_name: "AMO", name: "AMO Việt Nam" },
  { id: 2, short_name: "Vpic", name: null },
];
const expense = (id: number, company_name: string | null, amount: number, group_code = "weekly_wage") => ({
  id, entry_date: "2026-11-05", content: "x", company_name, amount, group_code,
});

test("công ty hai cấp nhà chỉ bị trừ chi một lần", () => {
  const result = buildCommissionSummary(
    companies,
    [
      { id: 1, company_id: 1, house_grade: "LAN PHI", amount: "49414", received_amount: "49414", status: "paid" },
      { id: 2, company_id: 1, house_grade: "Tuấn Buồn", amount: 7227, received_amount: 0, status: "unpaid" },
    ],
    [expense(1, " amo ", 36330)],
  );
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0]!.amount, 56641);
  assert.equal(result.rows[0]!.spent, 36330);
  assert.equal(result.rows[0]!.commission, 20311);
  assert.equal(result.rows[0]!.status, "unpaid");
  assert.equal(result.rows[0]!.grades.length, 2);
});

test("tổng = thu − toàn bộ chi của tháng, kể cả chi không khớp công ty và chi văn phòng", () => {
  const expenses = [
    expense(1, "Vpic", 300),
    expense(2, "VIPC", 50),
    expense(3, null, 20),
    expense(4, "AMO", 10, "office"),
    expense(5, null, 5, "advance"),
    expense(6, "AMO", 7, "insurance"),
  ];
  const result = buildCommissionSummary(
    companies,
    [{ id: 1, company_id: 1, house_grade: null, amount: 1000, received_amount: 100, status: "debt" }],
    expenses,
  );
  const allSpent = expenses.reduce((sum, item) => sum + item.amount, 0);
  assert.equal(result.totals.commission, 1000 - allSpent);
  assert.equal(result.unassigned.total, 75);
  assert.equal(result.office.total, 17);
  assert.equal(result.totals.received, 100);
  const vpic = result.rows.find((row) => row.company_id === 2)!;
  assert.equal(vpic.status, null);
  assert.equal(vpic.commission, -300);
  const sumRows = result.rows.reduce((sum, row) => sum + row.commission, 0);
  assert.equal(sumRows - result.unassigned.total - result.office.total, result.totals.commission);
});

test("khoản thu chỉ có công nhân chưa thuộc công ty vẫn vào tổng", () => {
  const result = buildCommissionSummary(
    companies,
    [{ id: 1, company_id: null, house_grade: null, amount: 500, received_amount: 500, status: "paid" }],
    [],
  );
  assert.equal(result.rows.length, 0);
  assert.equal(result.unassignedIncome.amount, 500);
  assert.equal(result.totals.commission, 500);
});
