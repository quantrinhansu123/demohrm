export const runtime = "nodejs";
import { getSupabase } from "@/lib/server/db";
import { getAuth } from "@/lib/server/authctx";
import { apiError, json, searchParams } from "@/lib/server/http";
import { loadManualTimesheetBoard } from "@/lib/server/manual-timesheet-board";
import { timesheetPeriod } from "@/lib/timesheet-period";
import { calculateSalesKpi } from "@/lib/sales-kpi";

export async function GET(req: Request): Promise<Response> {
  try {
    getAuth(req);
    const days = timesheetPeriod(searchParams(req).get("month") ?? "");
    if (!days) return json({ error: "invalid", message: "Tháng không hợp lệ." }, 400);
    const [board, exclusions] = await Promise.all([loadManualTimesheetBoard(days, ""), getSupabase().from("staff_kpi_exclusions").select("staff_id").eq("kpi_month", searchParams(req).get("month"))]);
    if (exclusions.error) throw exclusions.error;
    const excluded = new Set((exclusions.data ?? []).map((r) => Number(r.staff_id)));
    return json({ sales: calculateSalesKpi(board).filter((s) => !excluded.has(s.staffId)) });
  } catch (error) { return apiError(error); }
}
