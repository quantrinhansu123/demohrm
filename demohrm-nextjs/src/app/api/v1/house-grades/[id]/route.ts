import { getAuth, requireRole } from "@/lib/server/authctx";
import { getSupabase } from "@/lib/server/db";
import { apiError, json } from "@/lib/server/http";
import { ELEVATED } from "@/lib/server/roles";

export async function DELETE(req: Request, ctx: { params: Promise<Record<string, string>> }): Promise<Response> {
  try {
    const auth = getAuth(req); requireRole(auth, ...ELEVATED, "admin");
    const id = Number((await ctx.params).id);
    if (!Number.isSafeInteger(id) || id <= 0) return json({ message: "ID không hợp lệ." }, 400);
    const { error } = await getSupabase().from("house_grades").delete().eq("id", id);
    if (error) throw error;
    return json({ ok: true });
  } catch (error) { return apiError(error); }
}
