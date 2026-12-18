"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { apiDelete, apiGet, apiPost } from "@/lib/api";
import { useSession } from "@/lib/session";
import { ModuleHeader } from "@/components/modules/ModuleHeader";
import { Button } from "@/components/ui/button";

type Grade = { id: number; code: string };
export function HouseGradesView() {
  const { access } = useSession();
  const [rows, setRows] = useState<Grade[]>([]);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const reload = useCallback(async () => { setRows(await apiGet<Grade[]>("/house-grades")); }, []);
  useEffect(() => { void reload().catch((e: unknown) => setError(e instanceof Error ? e.message : "Không tải được danh mục.")); }, [reload]);
  async function add() {
    if (!code.trim() || busy) return;
    setBusy(true); setError("");
    try { await apiPost("/house-grades", { code: code.trim() }); setCode(""); await reload(); }
    catch (e) { setError(e instanceof Error ? e.message : "Không thêm được mã."); }
    finally { setBusy(false); }
  }
  async function remove(row: Grade) {
    if (!window.confirm(`Xóa mã cấp nhà ${row.code}?`)) return;
    try { await apiDelete(`/house-grades/${row.id}`); await reload(); }
    catch (e) { setError(e instanceof Error ? e.message : "Không xóa được mã."); }
  }
  return <section className="flex h-full min-h-0 flex-col">
    <ModuleHeader title="Quản lý Cấp nhà" sub="Danh mục mã cấp nhà dùng trên hồ sơ người lao động" />
    <div className="min-h-0 flex-1 overflow-auto p-5">
      {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-rose-700">{error}</p>}
      {access.canManageAccounts && <form className="mb-4 flex max-w-xl gap-2" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <input aria-label="Mã cấp nhà" className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 outline-none focus:border-[#0052cc]" placeholder="Nhập mã cấp nhà" value={code} onChange={(e) => setCode(e.target.value)} />
        <Button disabled={busy || !code.trim()} className="bg-[#0052cc] text-white"><Plus size={16} /> Thêm mã</Button>
      </form>}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-[13px]"><thead className="bg-[#0052cc] text-white"><tr><th className="px-4 py-3">ID</th><th className="px-4 py-3">Mã</th>{access.canManageAccounts && <th className="px-4 py-3">Thao tác</th>}</tr></thead>
          <tbody>{rows.map((row) => <tr key={row.id} className="border-t"><td className="px-4 py-3">{row.id}</td><td className="px-4 py-3 font-medium">{row.code}</td>{access.canManageAccounts && <td className="px-4 py-2"><Button size="icon-xs" variant="outline" aria-label={`Xóa ${row.code}`} onClick={() => void remove(row)}><Trash2 size={15} /></Button></td>}</tr>)}</tbody>
        </table>
        {!rows.length && <p className="p-6 text-center text-slate-500">Chưa có mã cấp nhà.</p>}
      </div>
    </div>
  </section>;
}
