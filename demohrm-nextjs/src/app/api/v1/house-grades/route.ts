import { getAuth, requireRole } from "@/lib/server/authctx";
import { getSupabase } from "@/lib/server/db";
import { apiError, json, readBody } from "@/lib/server/http";
import { ELEVATED } from "@/lib/server/roles";

export async function GET(req: Request): Promise<Response> {
  try {
    getAuth(req);
    const { data, error } = await getSupabase().from("house_grades").select("id,code").order("id");
    if (error) throw error;
    return json(data ?? []);
  } catch (error) { return apiError(error); }
}

export async function POST(req: Request): Promise<Response> {
  try {
    const auth = getAuth(req); requireRole(auth, ...ELEVATED, "admin");
    const code = String((await readBody(req)).code ?? "").trim();
    if (!code || code.length > 80) return json({ message: "Mã cấp nhà không hợp lệ." }, 400);
    const { data, error } = await getSupabase().from("house_grades").insert({ code }).select("id,code").single();
    if (error) throw error;
    return json(data, 201);
  } catch (error) { return apiError(error); }
}
