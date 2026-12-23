export const runtime = "nodejs";

import { getAuth, requireRole } from "@/lib/server/authctx";
import { getSupabase } from "@/lib/server/db";
import { apiError, json, readBody, searchParams } from "@/lib/server/http";
import { ROLE } from "@/lib/server/roles";
import { applyWorkerPhonePrivacy } from "@/lib/server/worker-privacy";
import { nextWorkerCode } from "@/lib/server/worker-code";
import { findBlockingDuplicate } from "@/lib/server/worker-duplicates";
import {
  buildWorkersExcelResponse,
  isWorkerExportRequest,
  WorkerListQueryBuilder,
} from "@/lib/server/worker-list";

const WORKER_INSERT = [
  "code", "full_name", "phone", "date_of_birth", "gender", "hometown", "permanent_address",
  "national_id", "old_id_number", "employment_type", "status", "current_company_id",
  "current_position", "recruiter_id", "manager_id", "source_vendor_id", "house_grade_id", "note",
  "consult_date", "start_work_date", "resign_date",
] as const;

const PUBLIC_RETURN = "id,code,full_name,phone,hometown,employment_type,status,current_position,current_company_id,recruiter_id";

function pick(src: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    if (src[key] !== undefined) out[key] = src[key];
  }
  return out;
}

function clampPage(sp: URLSearchParams, fallback = 50, max = 200): { limit: number; offset: number } {
  const limitRaw = Number(sp.get("limit") ?? fallback);
  const offsetRaw = Number(sp.get("offset") ?? 0);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.trunc(limitRaw), 1), max) : fallback;
  const offset = Number.isFinite(offsetRaw) ? Math.max(Math.trunc(offsetRaw), 0) : 0;
  return { limit, offset };
}

type WorkerExtra = {
  id: number;
  manager_id: number | null;
  created_by?: number | null;
  created_at?: string | null;
  consult_date?: string | null;
  start_work_date?: string | null;
  resign_date?: string | null;
};

const MISSING_COLUMN = new Set(["PGRST204", "42703"]);

// Mot query lay manager + created_by + created_at + 3 ngay; thieu cot (chua chay migration) thi lui ve cot cu.
async function loadWorkerExtras(ids: number[]): Promise<WorkerExtra[]> {
  for (const columns of [
    "id,manager_id,created_by,created_at,consult_date,start_work_date,resign_date",
    "id,manager_id,created_by,created_at",
    "id,manager_id,created_by,consult_date,start_work_date,resign_date",
    "id,manager_id,created_by",
    "id,manager_id,consult_date,start_work_date,resign_date",
    "id,manager_id",
    "id",
  ]) {
    const res = await getSupabase().from("workers").select(columns).in("id", ids);
    if (!res.error) return ((res.data ?? []) as unknown) as WorkerExtra[];
    if (!res.error.code || !MISSING_COLUMN.has(res.error.code)) throw res.error;
  }
  return [];
}

const ACTIVE_UNIQUE_INDEX = "workers_national_id_active_unique";
const CODE_UNIQUE = "workers_code_key";
const CODE_ATTEMPTS = 3;

// 23505 sau khi da qua findBlockingDuplicate: hoac dong thoi tao trung (index tung phan),
// hoac DB con rang buoc UNIQUE cu chua duoc go.
function duplicateInsertMessage(dbMessage?: string): string {
  if (dbMessage?.includes(ACTIVE_UNIQUE_INDEX)) return "CCCD vừa được tạo ở hồ sơ khác. Tải lại và kiểm trùng.";
  if (dbMessage?.includes(CODE_UNIQUE)) return "Mã NLĐ đã được dùng ở hồ sơ khác. Bấm Lưu lại để lấy mã mới.";
  const constraint = /unique constraint "([^"]+)"/.exec(dbMessage ?? "")?.[1] ?? "UNIQUE";
  return `DB còn ràng buộc ${constraint} chặn CCCD/SĐT trùng. Chạy supabase/drop-national-id-unique.sql trong Supabase SQL editor.`;
}

// GET /api/v1/workers — danh sách NLD; thêm export=1 để xuất Excel (cùng bộ lọc search).
export async function GET(req: Request): Promise<Response> {
  try {
    const ctx = getAuth(req);
    const canViewCccd = (ROLE.cccd as readonly string[]).includes(ctx.staffRole);
    const sp = searchParams(req);
    const builder = await WorkerListQueryBuilder.fromSearchParams(sp).prepare();

    if (isWorkerExportRequest(sp)) {
      return await buildWorkersExcelResponse(builder, canViewCccd, ctx.staffRole, ctx.staffId);
    }

    const { limit, offset } = clampPage(sp);
    if (builder.isEmpty) {
      return json({ rows: [], total: 0, limit, offset });
    }

    const q = builder.apply(
      getSupabase().from("v_workers_public").select("*", { count: "exact" }).order("id", { ascending: false }),
    );

    const { data, error, count } = await q.range(offset, offset + limit - 1);
    if (error) throw error;
    let rows = (data ?? []) as Array<Record<string, unknown>>;
    const ids = rows.map((row) => Number(row["id"])).filter((id) => Number.isInteger(id) && id > 0);
    if (ids.length > 0) {
      const extras = await loadWorkerExtras(ids);
      const byWorker = new Map(extras.map((row) => [row.id, row.manager_id]));
      const dateById = new Map(extras.map((row) => [row.id, row]));
      const managerIds = [...new Set([...byWorker.values()].filter((id): id is number => typeof id === "number" && id > 0))];
      const people = managerIds.length > 0
        ? await getSupabase().from("staff").select("id,full_name").in("id", managerIds)
        : { data: [], error: null };
      if (people.error) throw people.error;
      const names = new Map((people.data ?? []).map((row) => [row.id as number, String(row.full_name)]));
      rows = rows.map((row) => {
        const rowManagerId = byWorker.get(row["id"] as number) ?? null;
        const d = dateById.get(row["id"] as number);
        return {
          ...row,
          manager_id: rowManagerId,
          created_by: d?.created_by ?? null,
          created_at: d?.created_at ?? null,
          manager_name: rowManagerId ? names.get(rowManagerId) ?? null : null,
          consult_date: d?.consult_date ?? null,
          start_work_date: d?.start_work_date ?? null,
          resign_date: d?.resign_date ?? null,
        };
      });
      const { data: workerGrades, error: workerGradesError } = await getSupabase().from("workers").select("id,house_grade_id").in("id", ids);
      if (workerGradesError) throw workerGradesError;
      const gradeIds = [...new Set((workerGrades ?? []).map((r) => Number(r.house_grade_id)).filter((id) => id > 0))];
      const gradeResult = gradeIds.length ? await getSupabase().from("house_grades").select("id,code").in("id", gradeIds) : { data: [], error: null };
      if (gradeResult.error) throw gradeResult.error;
      const gradeCodes = new Map((gradeResult.data ?? []).map((r) => [Number(r.id), String(r.code)]));
      const gradesByWorker = new Map((workerGrades ?? []).map((r) => [Number(r.id), r.house_grade_id == null ? null : Number(r.house_grade_id)]));
      rows = rows.map((r) => { const gradeId = gradesByWorker.get(Number(r.id)) ?? null; return { ...r, house_grade_id: gradeId, house_grade_code: gradeId ? gradeCodes.get(gradeId) ?? null : null }; });
    }
    if (canViewCccd && rows.length > 0) {
      const cccdIds = rows.map((r) => r["id"] as number);
      const { data: full, error: e2 } = await getSupabase().from("workers").select("id,national_id").in("id", cccdIds);
      if (e2) throw e2;
      const map = new Map(((full ?? []) as Array<{ id: number; national_id: string }>).map((w) => [w.id, w.national_id]));
      rows = rows.map((r) => ({ ...r, national_id_full: map.get(r["id"] as number) ?? null }));
    }
    rows = rows.map((row) => applyWorkerPhonePrivacy(row, ctx.staffRole, ctx.staffId));
    return json({ rows, total: count ?? rows.length, limit, offset });
  } catch (e) {
    return apiError(e);
  }
}

// POST /api/v1/workers — Tao ho so NLD
// Chan neu CCCD/SDT thuoc ho so chua Nghi viec (xem findBlockingDuplicate).
export async function POST(req: Request): Promise<Response> {
  try {
    const ctx = getAuth(req);
    requireRole(ctx, ...ROLE.workerCreate);
    const body = pick(await readBody(req), WORKER_INSERT);
    // Cho phép tạo tối thiểu: CCCD / công ty / phụ trách có thể trống lúc tư vấn.
    for (const key of ["national_id", "old_id_number"] as const) {
      const value = body[key];
      if (typeof value === "string" && !value.trim()) body[key] = null;
    }
    if (!body["full_name"] || (typeof body["full_name"] === "string" && !String(body["full_name"]).trim())) {
      body["full_name"] = "Chưa cập nhật";
    }
    for (const key of ["current_company_id", "manager_id"] as const) {
      if (body[key] === "" || body[key] === undefined) body[key] = null;
    }
    const blocking = await findBlockingDuplicate(body);
    if (blocking) return json({ error: "duplicate", message: blocking.message }, 409);
    if (ctx.staffId) body["created_by"] = Number(ctx.staffId);
    const autoCode = !body["code"];
    // Hai nguoi luu cung luc co the nhan cung mot ma tu sinh: lay ma moi roi thu lai.
    for (let attempt = 1; ; attempt += 1) {
      if (autoCode) body["code"] = await nextWorkerCode();
      const { data, error } = await getSupabase().from("workers").insert(body).select(PUBLIC_RETURN).single();
      if (!error) return json(data, 201);
      const err = error as { code?: string; message?: string };
      if (err.code !== "23505") throw error;
      if (autoCode && attempt < CODE_ATTEMPTS && err.message?.includes(CODE_UNIQUE)) continue;
      return json({ error: "duplicate", message: duplicateInsertMessage(err.message) }, 409);
    }
  } catch (e) {
    return apiError(e);
  }
}
