export const runtime = "nodejs";

import { getAuth, requireRole, writeAudit } from "@/lib/server/authctx";
import { getSupabase } from "@/lib/server/db";
import { apiError, json, readBody, searchParams } from "@/lib/server/http";

const EDIT_ROLES = ["director", "deputy_director", "tech", "admin"];
const PAGE = 500;
function validMonth(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export async function GET(req: Request): Promise<Response> {
  try {
    getAuth(req);
    const params = searchParams(req);
    const month = params.get("month");
    if (!validMonth(month)) return json({ error: "invalid", message: "Tháng không hợp lệ." }, 400);
    const db = getSupabase();
    const readStaff = async () => {
      const staff: unknown[] = [];
      if (params.get("entriesOnly") === "1") return staff;
      let includeInactiveDate = true;
      for (let offset = 0; ; offset += PAGE) {
        let result: { data: unknown[] | null; error: { code?: string; message: string } | null } = await db.from("staff").select(includeInactiveDate ? "id,code,full_name,title,status,inactive_since" : "id,code,full_name,title,status")
          .order("id").range(offset, offset + PAGE - 1);
        if (includeInactiveDate && (result.error?.code === "42703" || result.error?.code === "PGRST204")) {
          includeInactiveDate = false;
          result = await db.from("staff").select("id,code,full_name,title,status").order("id").range(offset, offset + PAGE - 1);
        }
        const { data, error } = result;
        if (error) throw error;
        staff.push(...(data ?? []));
        if ((data?.length ?? 0) < PAGE) break;
      }
      return staff;
    };
    const readEntries = async () => {
      const entries: unknown[] = [];
      for (let offset = 0; ; offset += PAGE) {
        const { data, error } = await db.from("staff_monthly_kpi").select("staff_id,kpi_value")
          .eq("kpi_month", month).order("staff_id").range(offset, offset + PAGE - 1);
        if (error) throw error;
        entries.push(...(data ?? []));
        if ((data?.length ?? 0) < PAGE) break;
      }
      return entries;
    };
    const [staff, entries, exclusions] = await Promise.all([readStaff(), readEntries(), db.from("staff_kpi_exclusions").select("staff_id").eq("kpi_month", month)]);
    if (exclusions.error) throw exclusions.error;
    return json({ staff, entries, excluded: (exclusions.data ?? []).map((r) => Number(r.staff_id)) });
  } catch (error) { return apiError(error); }
}

export async function POST(req: Request): Promise<Response> {
  try {
    const auth = getAuth(req);
    requireRole(auth, ...EDIT_ROLES);
    const body = await readBody(req);
    const month = body.month;
    if (!validMonth(month) || !Array.isArray(body.entries) || !body.entries.length || body.entries.length > 500) {
      return json({ error: "invalid", message: "Tháng hoặc danh sách KPI không hợp lệ." }, 400);
    }
    const rows: Array<{ staff_id: number; kpi_month: string; kpi_value: number; updated_by: number; updated_at: string }> = [];
    const clears: number[] = [];
    const ids = new Set<number>();
    for (const item of body.entries) {
      if (!item || typeof item !== "object") return json({ error: "invalid", message: "Dòng KPI không hợp lệ." }, 400);
      const id = Number(item.staff_id);
      if (!Number.isSafeInteger(id) || id <= 0 || ids.has(id)) return json({ error: "invalid", message: "Nhân viên không hợp lệ hoặc bị trùng." }, 400);
      ids.add(id);
      if (item.kpi_value === null) { clears.push(id); continue; }
      const value = Number(item.kpi_value);
      if (!Number.isFinite(value) || value < 0 || value > 9999999999.99 || Math.abs(value * 100 - Math.round(value * 100)) > 0.0001) {
        return json({ error: "invalid", message: "KPI phải là số không âm, tối đa 2 chữ số thập phân." }, 400);
      }
      rows.push({ staff_id: id, kpi_month: month, kpi_value: value, updated_by: Number(auth.staffId), updated_at: new Date().toISOString() });
    }
    const db = getSupabase();
    if (rows.length) {
      const { error: restoreError } = await db.from("staff_kpi_exclusions").delete().eq("kpi_month", month).in("staff_id", rows.map((r) => r.staff_id));
      if (restoreError) throw restoreError;
      const { error } = await db.from("staff_monthly_kpi").upsert(rows, { onConflict: "staff_id,kpi_month" });
      if (error) throw error;
    }
    if (clears.length) {
      const { error: exclusionError } = await db.from("staff_kpi_exclusions").upsert(clears.map((id) => ({ staff_id: id, kpi_month: month })), { onConflict: "staff_id,kpi_month" });
      if (exclusionError) throw exclusionError;
      const { error } = await db.from("staff_monthly_kpi").delete().eq("kpi_month", month).in("staff_id", clears);
      if (error) throw error;
    }
    await writeAudit(auth, { action: rows.length ? "UPDATE" : "DELETE", table: "staff_monthly_kpi", recordId: month,
      detail: `${rows.length ? "Cập nhật" : "Xóa"} KPI ${ids.size} nhân viên` });
    return json({ ok: true });
  } catch (error) { return apiError(error); }
}
