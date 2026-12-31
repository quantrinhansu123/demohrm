import "server-only";

import { createClient } from "@supabase/supabase-js";
import { serverEnv } from "@/lib/server/env";

// Schema mac dinh `trangway` (Supabase Data API phai expose schema nay).
export function getSupabase() {
  return createClient(serverEnv.supabaseUrl, serverEnv.supabaseKey, {
    db: { schema: "trangway" },
    auth: { persistSession: false },
  });
}

// Cho bảng chỉ cấp quyền service_role. Luôn kiểm tra vai trò người dùng trước khi gọi.
export function getSupabaseAdmin() {
  return createClient(serverEnv.supabaseUrl, serverEnv.supabaseServiceKey, {
    db: { schema: "trangway" },
    auth: { persistSession: false },
  });
}
