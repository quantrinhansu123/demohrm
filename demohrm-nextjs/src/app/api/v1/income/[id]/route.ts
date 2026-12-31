export const runtime = "nodejs";

import { getAuth, requireRole, writeAudit } from "@/lib/server/authctx";
import { getSupabase } from "@/lib/server/db";
import { apiError, json, readBody } from "@/lib/server/http";
import { INCOME_COLUMNS, incomePayload, withWorkerCompany } from "@/lib/server/income";
import { parsePositiveId } from "@/lib/server/cashbook";
import { ROLE } from "@/lib/server/roles";

type Ctx = { params: Promise<Record<string, string>> };

const money = (value: unknown) => `${Number(value).toLocaleString("vi-VN")} đ`;
const notFound = () => json({ error: "not_found", message: "Không tìm thấy khoản thu." }, 404);

async function loadEntry(id: number) {
  const { data, error } = await getSupabase()
    .from("income_entries")
    .select("id,amount,received_amount,received_on,company_id,worker_id")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function PATCH(req: Request, ctx: Ctx): Promise<Response> {
  try {
    const auth = getAuth(req);
    requireRole(auth, ...ROLE.finance);
    const id = parsePositiveId((await ctx.params)["id"]);
    if (!id) return json({ error: "invalid", message: "Id không hợp lệ." }, 400);
    const current = await loadEntry(id);
    if (!current) return notFound();
    const parsed = incomePayload(await readBody(req), current.received_on);
    if (!parsed.value) return json({ error: "invalid", message: parsed.error }, 400);

    // Cùng công nhân thì giữ công ty đã ghi lúc nhập, dù người đó đã chuyển công ty.
    const sameWorker = parsed.value["worker_id"] !== null && parsed.value["worker_id"] === current.worker_id;
    const value = sameWorker ? { ...parsed.value, company_id: current.company_id } : await withWorkerCompany(parsed.value);

    const { data, error } = await getSupabase()
      .from("income_entries")
      .update(value)
      .eq("id", id)
      .select(INCOME_COLUMNS)
      .single();
    if (error) throw error;
    await writeAudit(auth, {
      action: "UPDATE",
      table: "income_entries",
      recordId: id,
      detail: `Sửa khoản thu: số tiền ${money(current.amount)} → ${money(parsed.value["amount"])}, đã thu ${money(current.received_amount)} → ${money(parsed.value["received_amount"])}`,
    });
    return json(data);
  } catch (e) {
    return apiError(e);
  }
}

export async function DELETE(req: Request, ctx: Ctx): Promise<Response> {
  try {
    const auth = getAuth(req);
    requireRole(auth, ...ROLE.deleteRecords);
    const id = parsePositiveId((await ctx.params)["id"]);
    if (!id) return json({ error: "invalid", message: "Id không hợp lệ." }, 400);
    const current = await loadEntry(id);
    if (!current) return notFound();
    const { error } = await getSupabase().from("income_entries").delete().eq("id", id);
    if (error) throw error;
    await writeAudit(auth, {
      action: "DELETE",
      table: "income_entries",
      recordId: id,
      detail: `Xóa khoản thu ${money(current.amount)} (đã thu ${money(current.received_amount)})`,
    });
    return json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
