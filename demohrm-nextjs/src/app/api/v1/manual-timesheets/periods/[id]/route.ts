export const runtime = "nodejs";
import { getAuth, requireRole, writeAudit } from "@/lib/server/authctx";
import { getSupabase } from "@/lib/server/db";
import { apiError, json, readBody } from "@/lib/server/http";
import { ROLE } from "@/lib/server/roles";
import { timesheetPeriod } from "@/lib/timesheet-period";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const auth = getAuth(req);
    requireRole(auth, ...ROLE.periodKpiExclude);
    const id = Number((await ctx.params).id);
    const body = await readBody(req);
    if (body.action !== "exclude_kpi" && body.action !== "include_kpi") requireRole(auth, ...ROLE.periodManage);
    const days = timesheetPeriod(String(body.month ?? ""));
    if (!Number.isSafeInteger(id) || id <= 0 || !days || !["resign", "exclude_kpi", "include_kpi", "type"].includes(String(body.action))) {
      return json({ error: "invalid", message: "Thao tác không hợp lệ." }, 400);
    }
    const { data, error } = await getSupabase().rpc("manage_timesheet_period", {
      p_id: id, p_action: body.action, p_from: days[0], p_to: days[days.length - 1], p_type: body.employmentType ?? null,
    });
    if (error) throw error;
    await writeAudit(auth, { action: "UPDATE", table: "worker_employment_periods", recordId: id, detail: String(body.action) });
    return json(data);
  } catch (e) { return apiError(e); }
}
