export const runtime = "nodejs";
import { getAuth, requireRole, writeAudit } from "@/lib/server/authctx";
import { getSupabase } from "@/lib/server/db";
import { apiError, json, readBody } from "@/lib/server/http";
import { ELEVATED, ROLE } from "@/lib/server/roles";

type Context = { params: Promise<Record<string, string>> };
function idOf(value: unknown) { const n = Number(value); return Number.isSafeInteger(n) && n > 0 ? n : 0; }
export async function GET(req: Request, ctx: Context): Promise<Response> {
  try {
    getAuth(req);
    const id = idOf((await ctx.params).id);
    if (!id) return json({ message: "NLĐ không hợp lệ." }, 400);
    const { data, error } = await getSupabase().from("worker_employment_periods")
      .select("id,company_id,recruiter_id,employment_type,start_date,end_date").eq("worker_id", id).order("start_date", { ascending: false });
    if (error) throw error;
    return json(data ?? []);
  } catch (error) { return apiError(error); }
}
async function change(req: Request, ctx: Context, close: boolean): Promise<Response> {
  try {
    const auth = getAuth(req);
    requireRole(auth, ...ELEVATED, ...ROLE.workerStatusEdit);
    const worker = idOf((await ctx.params).id);
    const body = await readBody(req);
    const company = idOf(body.company_id), period = idOf(body.period_id), recruiter = idOf(body.recruiter_id);
    if (!worker || (close ? !period : !company || !["official", "seasonal", "probation"].includes(String(body.employment_type)))) {
      return json({ message: "Thông tin đợt làm việc không hợp lệ." }, 400);
    }
    const db = getSupabase();
    if (["recruiter", "coordinator"].includes(auth.staffRole)) {
      const { data: owner, error } = await db.from("workers").select("recruiter_id").eq("id", worker).maybeSingle();
      if (error) throw error;
      if (!owner || Number(owner.recruiter_id) !== Number(auth.staffId) || (!close && recruiter !== Number(auth.staffId))) {
        return json({ message: "Bạn chỉ được thao tác hồ sơ mình tư vấn và không được đổi người phụ trách." }, 403);
      }
    }
    const result = close ? await db.rpc("close_worker_period", { p_worker: worker, p_period: period })
      : await db.rpc("open_worker_period", { p_worker: worker, p_company: company, p_recruiter: recruiter || null, p_type: body.employment_type });
    if (result.error) throw result.error;
    await writeAudit(auth, { action: "UPDATE", table: "worker_employment_periods", recordId: String(worker), detail: close ? "Kết thúc đợt làm việc" : "Thêm đợt làm việc" });
    return json({ ok: true });
  } catch (error) { return apiError(error); }
}
export function POST(req: Request, ctx: Context) { return change(req, ctx, false); }
export function PATCH(req: Request, ctx: Context) { return change(req, ctx, true); }
