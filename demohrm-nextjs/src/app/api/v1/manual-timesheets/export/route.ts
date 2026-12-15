export const runtime = "nodejs";
export const maxDuration = 120;

import { getAuth } from "@/lib/server/authctx";
import { apiError, json, searchParams } from "@/lib/server/http";
import { buildManualTimesheetExcel, exportPeriod } from "@/lib/server/manual-timesheet-export";

export async function GET(req: Request): Promise<Response> {
  try {
    getAuth(req);
    const params = searchParams(req);
    const month = params.get("month") ?? "";
    const days = exportPeriod(month);
    if (!days) return json({ error: "invalid", message: "Tháng xuất không hợp lệ." }, 400);
    const company = (params.get("company") ?? "").trim();
    if (company.length > 200) return json({ error: "invalid", message: "Công ty không hợp lệ." }, 400);
    const buffer = await buildManualTimesheetExcel(days, company);
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="bang-cong-${month}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof RangeError) return json({ error: "limit", message: error.message }, 413);
    return apiError(error);
  }
}
