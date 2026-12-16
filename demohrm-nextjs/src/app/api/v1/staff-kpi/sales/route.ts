export const runtime = "nodejs";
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
    return json({ sales: calculateSalesKpi(await loadManualTimesheetBoard(days, "")) });
  } catch (error) { return apiError(error); }
}
