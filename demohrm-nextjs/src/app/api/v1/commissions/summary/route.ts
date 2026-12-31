export const runtime = "nodejs";

import { buildCommissionSummary } from "@/lib/commission-summary";
import type { SummaryCompany, SummaryExpense, SummaryIncome } from "@/lib/commission-summary";
import { getAuth, requireRole } from "@/lib/server/authctx";
import { cashbookMonth } from "@/lib/server/cashbook";
import { getSupabase, getSupabaseAdmin } from "@/lib/server/db";
import { apiError, json, searchParams } from "@/lib/server/http";
import { ROLE } from "@/lib/server/roles";

const PAGE = 1000;

/** PostgREST chỉ trả tối đa 1000 dòng mỗi lần: đọc hết để tổng không bị thiếu. */
async function readAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw error;
    const batch = (data ?? []) as T[];
    out.push(...batch);
    if (batch.length < PAGE) return out;
  }
}

// GET /api/v1/commissions/summary?month=2026-11
export async function GET(req: Request): Promise<Response> {
  try {
    const auth = getAuth(req);
    requireRole(auth, ...ROLE.commission);
    const month = cashbookMonth(searchParams(req).get("month"));
    if (!month) return json({ error: "invalid", message: "Chọn tháng." }, 400);
    const db = getSupabase();
    const admin = getSupabaseAdmin();

    type IncomeRow = Omit<SummaryIncome, "house_grade"> & { house_grade: { code: string } | null };
    const [companies, incomes, expenses] = await Promise.all([
      readAll<SummaryCompany>((a, b) => db.from("companies").select("id,short_name,name").order("id").range(a, b)),
      readAll<IncomeRow>((a, b) =>
        admin.from("income_entries")
          .select("id,company_id,amount,received_amount,status,house_grade:house_grades(code)")
          .eq("income_month", month).order("id").range(a, b)),
      readAll<SummaryExpense>((a, b) =>
        db.from("cashbook_entries")
          .select("id,entry_date,content,company_name,amount,group_code")
          .eq("expense_month", month).order("id").range(a, b)),
    ]);

    return json(
      buildCommissionSummary(
        companies,
        incomes.map((row) => ({ ...row, house_grade: row.house_grade?.code ?? null })),
        expenses,
      ),
    );
  } catch (e) {
    return apiError(e);
  }
}
