import "server-only";

import { z } from "zod";
import { todayInput } from "@/lib/cashbook";
import { getSupabase } from "@/lib/server/db";

export const INCOME_COLUMNS =
  "id,income_month,company_id,worker_id,house_grade_id,amount,received_amount,status,received_on,note,company:companies(short_name,name),house_grade:house_grades(code),worker:workers(code,full_name)";

const id = z.coerce.number().int().positive();
const money = z.coerce.number().finite().transform((n) => Math.round(n * 100) / 100);

const schema = z.object({
  income_month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Chọn tháng thu."),
  company_id: z.union([z.null(), z.literal(""), id]).optional(),
  worker_id: z.union([z.null(), z.literal(""), id]).optional(),
  house_grade_id: z.union([z.null(), z.literal(""), id]).optional(),
  amount: money.refine((n) => n > 0, "Số tiền phải lớn hơn 0."),
  received_amount: money.optional(),
  status: z.enum(["paid", "unpaid", "debt"], { error: "Chọn tình trạng thu." }),
  note: z.string().max(2000).nullable().optional(),
});

/** Form luôn gửi đủ các trường; số đã thu được suy ra từ tình trạng. */
export function incomePayload(
  body: Record<string, unknown>,
  previousReceivedOn: string | null = null,
): { value?: Record<string, unknown>; error?: string } {
  const parsed = schema.safeParse(body);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." };
  const data = parsed.data;

  if (!data.company_id === !data.worker_id) return { error: "Chọn công ty hoặc công nhân (chỉ một trong hai)." };

  let received = 0;
  if (data.status === "paid") received = data.amount;
  if (data.status === "debt") {
    received = data.received_amount ?? 0;
    if (received < 0 || received >= data.amount) {
      return { error: "Công nợ: số đã thu phải nhỏ hơn số tiền. Nếu đã thu đủ, chọn Đã thu." };
    }
  }

  return {
    value: {
      income_month: data.income_month,
      company_id: data.company_id || null,
      worker_id: data.worker_id || null,
      house_grade_id: data.house_grade_id || null,
      amount: data.amount,
      received_amount: received,
      status: data.status,
      received_on: received > 0 ? (previousReceivedOn ?? todayInput()) : null,
      note: data.note?.trim() || null,
      updated_at: new Date().toISOString(),
    },
  };
}

/** Chỉ chọn công nhân: gắn công ty đang làm của họ để hoa hồng tính đúng công ty. */
export async function withWorkerCompany(value: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (value["company_id"] || !value["worker_id"]) return value;
  const { data, error } = await getSupabase()
    .from("workers")
    .select("current_company_id")
    .eq("id", value["worker_id"] as number)
    .maybeSingle();
  if (error) throw error;
  return { ...value, company_id: data?.current_company_id ?? null };
}
