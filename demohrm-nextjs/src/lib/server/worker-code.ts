import "server-only";

import { getSupabase } from "@/lib/server/db";

const PAGE = 1000;

// Supabase tra toi da 1000 dong moi truy van, nen phai doc het cac trang moi biet ma nao da dung.
export async function loadWorkerCodes(): Promise<string[]> {
  const codes: string[] = [];
  for (;;) {
    const { data, error } = await getSupabase()
      .from("workers")
      .select("code")
      .order("id")
      .range(codes.length, codes.length + PAGE - 1);
    if (error) throw error;
    if (!data || data.length === 0) return codes;
    for (const row of data) codes.push(String(row.code));
  }
}

// Ma NL-xxx tiep theo, lon hon moi ma NL- dang co.
export async function nextWorkerCode(): Promise<string> {
  let max = 0;
  for (const code of await loadWorkerCodes()) {
    const n = Number(/^NL-(\d+)$/.exec(code)?.[1] ?? 0);
    if (n > max) max = n;
  }
  return `NL-${String(max + 1).padStart(3, "0")}`;
}
