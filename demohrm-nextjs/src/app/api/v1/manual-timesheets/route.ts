export const runtime = "nodejs";

import { getAuth, requireRole, writeAudit } from "@/lib/server/authctx";
import { getSupabase } from "@/lib/server/db";
import { apiError, json, readBody, searchParams } from "@/lib/server/http";

const EDIT_ROLES = ["director", "deputy_director", "tech", "admin", "recruiter"];
function timesheetError(error: unknown): Response {
  if ((error as { code?: string } | null)?.code === "42501") {
    return json({
      error: "timesheet_permission",
      message: "Máy chủ chưa có quyền truy cập bảng nhập công. Chạy supabase/manual-worker-timesheets.sql trong Supabase SQL Editor.",
    }, 503);
  }
  return apiError(error);
}
function validDay(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

export async function GET(req: Request): Promise<Response> {
  try {
    getAuth(req);
    const p = searchParams(req);
    const from = p.get("from"), to = p.get("to");
    if (!validDay(from) || !validDay(to) || from > to || Date.parse(to) - Date.parse(from) > 32 * 86400000) {
      return json({ error: "invalid", message: "Khoảng ngày không hợp lệ." }, 400);
    }
    const db = getSupabase();
    const rows: unknown[] = [];
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await db.from("worker_period_timesheets")
        .select("period_id,work_date,hours,shift_type,absent")
        .gte("work_date", from).lte("work_date", to).order("period_id").order("work_date").range(offset, offset + 499);
      if (error) throw error;
      rows.push(...(data ?? []));
      if ((data?.length ?? 0) < 500) break;
    }
    return json({ rows });
  } catch (error) { return timesheetError(error); }
}

export async function POST(req: Request): Promise<Response> {
  try {
    const auth = getAuth(req);
    requireRole(auth, ...EDIT_ROLES);
    const body = await readBody(req);
    const items: unknown[] = Array.isArray(body.entries) ? body.entries : [body];
    if (!items.length || items.length > 500) return json({ error: "invalid", message: "Mỗi lần lưu từ 1 đến 500 dòng." }, 400);
    const rows: Array<{ period_id: number; work_date: string; hours: number | null; shift_type: "day" | "night"; absent: boolean; updated_by: number; updated_at: string }> = [];
    const clears: Array<{ id: number; date: string }> = [];
    const seen = new Set<string>();
    for (const item of items) {
      if (!item || typeof item !== "object") return json({ error: "invalid", message: "Dòng công không hợp lệ." }, 400);
      const entry = item as Record<string, unknown>;
      const workerId = Number(entry.period_id);
      const date = entry.work_date;
      if (!Number.isSafeInteger(workerId) || workerId <= 0 || !validDay(date)) {
        return json({ error: "invalid", message: "Người lao động hoặc ngày không hợp lệ." }, 400);
      }
      const key = `${workerId}:${date}`;
      if (seen.has(key)) return json({ error: "invalid", message: "Trùng dòng công." }, 400);
      seen.add(key);
      if (entry.clear === true) {
        clears.push({ id: workerId, date });
        continue;
      }
      const absent = entry.absent === true;
      const hours = Number(entry.hours);
      if (!absent && (!Number.isFinite(hours) || hours <= 0 || hours > 24 || Math.abs(Math.round(hours * 100) - hours * 100) > 0.000001)) {
        return json({ error: "invalid", message: "Nhập số giờ lớn hơn 0, tối đa 24 và 2 chữ số thập phân." }, 400);
      }
      rows.push({ period_id: workerId, work_date: date, hours: absent ? null : hours,
        shift_type: entry.shift_type === "night" ? "night" : "day", absent,
        updated_by: Number(auth.staffId), updated_at: new Date().toISOString() });
    }
    const db = getSupabase();
    const ids = [...new Set([...rows.map((r) => r.period_id), ...clears.map((r) => r.id)])];
    const { data: periods, error: periodError } = await db.from("worker_employment_periods")
      .select("id,start_date,end_date,lock_end,recruiter_id").in("id", ids);
    if (periodError) throw periodError;
    const byId = new Map((periods ?? []).map((p) => [Number(p.id), p]));
    for (const [id, date] of [...rows.map((r) => [r.period_id, r.work_date] as const), ...clears.map((r) => [r.id, r.date] as const)]) {
      const p = byId.get(id);
      if (auth.staffRole === "recruiter" && Number(p?.recruiter_id) !== Number(auth.staffId)) {
        return json({ error: "forbidden", message: "Sale chỉ được nhập công cho đợt mình phụ trách." }, 403);
      }
      if (!p || date < p.start_date || (p.end_date && date > p.end_date) ||
        (p.lock_end && date === p.end_date)) {
        return json({ error: "invalid_period", message: "Không được sửa ngày ngoài đợt làm việc hoặc ngày nghỉ việc." }, 400);
      }
    }
    if (rows.length) {
      const { error } = await db.from("worker_period_timesheets").upsert(rows, { onConflict: "period_id,work_date" });
      if (error) throw error;
    }
    const byDate = new Map<string, number[]>();
    for (const { id, date } of clears) byDate.set(date, [...(byDate.get(date) ?? []), id]);
    for (const [date, ids] of byDate) {
      const { error } = await db.from("worker_period_timesheets").delete().eq("work_date", date).in("period_id", ids);
      if (error) throw error;
    }
    await writeAudit(auth, { action: "UPDATE", table: "worker_period_timesheets", recordId: "batch", detail: `Nhập công ${items.length} dòng` });
    return json({ ok: true });
  } catch (error) { return timesheetError(error); }
}
