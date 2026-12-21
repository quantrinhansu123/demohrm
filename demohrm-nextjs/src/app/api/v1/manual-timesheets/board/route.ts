export const runtime = "nodejs";

import { getAuth } from "@/lib/server/authctx";
import { apiError, json, searchParams } from "@/lib/server/http";
import { ensureOpenPeriodsFromWorkerDates, loadManualTimesheetBoard } from "@/lib/server/manual-timesheet-board";
import { timesheetPeriod } from "@/lib/timesheet-period";

export async function GET(req: Request): Promise<Response> {
  try {
    getAuth(req);
    const params = searchParams(req);
    const days = timesheetPeriod(params.get("month") ?? "");
    const company = (params.get("company") ?? "").trim();
    if (!days || company.length > 200) return json({ error: "invalid", message: "Tháng hoặc công ty không hợp lệ." }, 400);
    await ensureOpenPeriodsFromWorkerDates(days, company);
    return json(await loadManualTimesheetBoard(days, company));
  } catch (error) { return apiError(error); }
}
