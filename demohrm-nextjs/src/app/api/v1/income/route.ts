export const runtime = "nodejs";

import { getAuth, requireRole, writeAudit } from "@/lib/server/authctx";
import { getSupabase } from "@/lib/server/db";
import { apiError, json, readBody, searchParams } from "@/lib/server/http";
import { INCOME_COLUMNS, incomePayload, withWorkerCompany } from "@/lib/server/income";
import { cashbookMonth } from "@/lib/server/cashbook";
import { ROLE } from "@/lib/server/roles";

// GET /api/v1/income?month=2026-11
export async function GET(req: Request): Promise<Response> {
  try {
    const auth = getAuth(req);
    requireRole(auth, ...ROLE.finance);
    const month = cashbookMonth(searchParams(req).get("month"));
    if (!month) return json({ error: "invalid", message: "Chọn tháng." }, 400);
    const { data, error } = await getSupabase()
      .from("income_entries")
      .select(INCOME_COLUMNS)
      .eq("income_month", month)
      .order("id")
      .limit(1000);
    if (error) throw error;
    return json(data ?? []);
  } catch (e) {
    return apiError(e);
  }
}

export async function POST(req: Request): Promise<Response> {
  try {
    const auth = getAuth(req);
    requireRole(auth, ...ROLE.finance);
    const parsed = incomePayload(await readBody(req));
    if (!parsed.value) return json({ error: "invalid", message: parsed.error }, 400);
    const staffId = Number(auth.staffId);
    const { data, error } = await getSupabase()
      .from("income_entries")
      .insert({ ...(await withWorkerCompany(parsed.value)), created_by: Number.isInteger(staffId) && staffId > 0 ? staffId : null })
      .select(INCOME_COLUMNS)
      .single();
    if (error) throw error;
    await writeAudit(auth, {
      action: "INSERT",
      table: "income_entries",
      recordId: (data as unknown as { id: number }).id,
      detail: `Thêm khoản thu tháng ${parsed.value["income_month"]} - ${Number(parsed.value["amount"]).toLocaleString("vi-VN")} đ`,
    });
    return json(data, 201);
  } catch (e) {
    return apiError(e);
  }
}
