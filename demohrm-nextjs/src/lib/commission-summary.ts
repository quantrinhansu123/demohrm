import type { IncomeStatus } from "@/lib/income";

// Hoa hồng dự kiến = Mục thu − (mục chi + chi văn phòng), theo tháng.

export interface SummaryCompany {
  id: number;
  short_name: string;
  name: string | null;
}

export interface SummaryIncome {
  id: number;
  company_id: number | null;
  house_grade: string | null;
  amount: number | string;
  received_amount: number | string;
  status: IncomeStatus;
}

export interface SummaryExpense {
  id: number;
  entry_date: string;
  content: string;
  company_name: string | null;
  amount: number | string;
  group_code: string;
}

export interface CommissionGrade {
  house_grade: string | null;
  amount: number;
  received: number;
  status: IncomeStatus;
}

export interface CommissionCompanyRow {
  company_id: number;
  company_name: string;
  amount: number;
  received: number;
  /** null: chỉ có chi, chưa nhập khoản thu nào */
  status: IncomeStatus | null;
  spent: number;
  commission: number;
  grades: CommissionGrade[];
  expenses: SummaryExpense[];
}

export interface CommissionSummary {
  rows: CommissionCompanyRow[];
  unassigned: { total: number; expenses: SummaryExpense[] };
  /** Khoản thu chỉ có công nhân, công nhân chưa thuộc công ty nào */
  unassignedIncome: { amount: number; received: number };
  office: { total: number; expenses: SummaryExpense[] };
  totals: { amount: number; received: number; spent: number; office: number; commission: number };
}

const WAGE_CODES = ["weekly_wage", "advance"];

function nameKey(value: unknown): string {
  return String(value ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("vi");
}

function mergeStatus(a: IncomeStatus | null, b: IncomeStatus): IncomeStatus {
  if (a === null || a === b) return b;
  if (a === "debt" || b === "debt") return "debt";
  return "unpaid";
}

export function buildCommissionSummary(
  companies: SummaryCompany[],
  incomes: SummaryIncome[],
  expenses: SummaryExpense[],
): CommissionSummary {
  const byId = new Map(companies.map((company) => [company.id, company]));
  const byName = new Map<string, number>();
  // Tên viết tắt được ưu tiên hơn tên đầy đủ khi hai công ty trùng chữ.
  for (const company of companies) if (nameKey(company.name)) byName.set(nameKey(company.name), company.id);
  for (const company of companies) if (nameKey(company.short_name)) byName.set(nameKey(company.short_name), company.id);

  const rows = new Map<number, CommissionCompanyRow>();
  const rowFor = (id: number) => {
    let row = rows.get(id);
    if (!row) {
      const company = byId.get(id);
      row = {
        company_id: id,
        company_name: company?.short_name || company?.name || `Công ty #${id}`,
        amount: 0, received: 0, status: null, spent: 0, commission: 0, grades: [], expenses: [],
      };
      rows.set(id, row);
    }
    return row;
  };

  const unassignedIncome = { amount: 0, received: 0 };
  for (const income of incomes) {
    const amount = Number(income.amount) || 0;
    const received = Number(income.received_amount) || 0;
    if (income.company_id === null) {
      unassignedIncome.amount += amount;
      unassignedIncome.received += received;
      continue;
    }
    const row = rowFor(income.company_id);
    row.amount += amount;
    row.received += received;
    row.status = mergeStatus(row.status, income.status);
    const grade = row.grades.find((item) => item.house_grade === income.house_grade);
    if (grade) {
      grade.amount += amount;
      grade.received += received;
      grade.status = mergeStatus(grade.status, income.status);
    } else {
      row.grades.push({ house_grade: income.house_grade, amount, received, status: income.status });
    }
  }

  const unassigned = { total: 0, expenses: [] as SummaryExpense[] };
  const office = { total: 0, expenses: [] as SummaryExpense[] };
  for (const expense of expenses) {
    const amount = Number(expense.amount) || 0;
    if (!WAGE_CODES.includes(expense.group_code)) {
      office.total += amount;
      office.expenses.push(expense);
      continue;
    }
    const companyId = byName.get(nameKey(expense.company_name));
    if (companyId === undefined) {
      unassigned.total += amount;
      unassigned.expenses.push(expense);
      continue;
    }
    const row = rowFor(companyId);
    row.spent += amount;
    row.expenses.push(expense);
  }

  const list = [...rows.values()].sort((a, b) => a.company_name.localeCompare(b.company_name, "vi"));
  const totals = { amount: unassignedIncome.amount, received: unassignedIncome.received, spent: unassigned.total, office: office.total, commission: 0 };
  for (const row of list) {
    row.commission = row.amount - row.spent;
    totals.amount += row.amount;
    totals.received += row.received;
    totals.spent += row.spent;
  }
  totals.commission = totals.amount - totals.spent - totals.office;
  return { rows: list, unassigned, unassignedIncome, office, totals };
}
