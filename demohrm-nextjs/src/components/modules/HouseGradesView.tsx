"use client";

import { useCallback, useEffect, useState } from "react";
import { Hash, LoaderCircle, Plus, Trash2 } from "lucide-react";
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
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const reload = useCallback(async () => { setRows(await apiGet<Grade[]>("/house-grades")); }, []);

  useEffect(() => {
    void reload().catch((e: unknown) => setError(e instanceof Error ? e.message : "Không tải được danh mục."));
  }, [reload]);

  async function add() {
    if (!code.trim() || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await apiPost("/house-grades", { code: code.trim() });
      setCode("");
      await reload();
      setNotice("Đã thêm mã cấp nhà.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thêm được mã.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(row: Grade) {
    if (!window.confirm(`Xóa mã cấp nhà ${row.code}?`)) return;
    setError("");
    setNotice("");
    try {
      await apiDelete(`/house-grades/${row.id}`);
      await reload();
      setNotice(`Đã xóa mã ${row.code}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không xóa được mã.");
    }
  }

  return <section className="flex h-full min-h-0 flex-col">
    <ModuleHeader title="Quản lý Cấp nhà" sub="Danh mục mã cấp nhà dùng trên hồ sơ người lao động" />
    <div className="min-h-0 flex-1 overflow-auto bg-slate-50/80 p-5 sm:p-6">
      <div className="mx-auto flex max-w-5xl flex-col gap-5">
        {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
        {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
        {access.canManageAccounts && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-4 flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#0052cc]"><Hash size={19} aria-hidden="true" /></span>
            <div><h2 className="text-[15px] font-semibold text-slate-900">Thêm mã cấp nhà</h2><p className="mt-1 text-sm text-slate-500">Nhập mã để dùng trong hồ sơ người lao động.</p></div>
          </div>
          <form className="flex flex-col gap-3 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void add(); }}>
            <label className="min-w-0 flex-1">
              <span className="sr-only">Mã cấp nhà</span>
              <input aria-label="Mã cấp nhà" className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-[#0052cc] focus:ring-4 focus:ring-blue-100" placeholder="Ví dụ: GREEN" maxLength={80} value={code} onChange={(e) => { setCode(e.target.value); setNotice(""); }} />
            </label>
            <Button type="submit" disabled={busy || !code.trim()} className="h-11 min-w-36 rounded-xl bg-[#0052cc] px-5 text-white shadow-sm hover:bg-blue-700 disabled:bg-slate-300 disabled:text-white disabled:opacity-100">
              {busy ? <LoaderCircle size={16} className="animate-spin" /> : <Plus size={17} aria-hidden="true" />}{busy ? "Đang thêm" : "Thêm mã"}
            </Button>
          </form>
        </section>}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div><h2 className="text-[15px] font-semibold text-slate-900">Danh sách cấp nhà</h2><p className="mt-0.5 text-xs text-slate-500">{rows.length} mã</p></div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-left text-[13px]">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="w-28 px-5 py-3 font-semibold">ID</th><th className="px-5 py-3 font-semibold">Mã</th>{access.canManageAccounts && <th className="w-24 px-5 py-3 text-right font-semibold">Thao tác</th>}</tr></thead>
              <tbody>{rows.map((row) => <tr key={row.id} className="border-t border-slate-100 transition-colors hover:bg-slate-50/70"><td className="px-5 py-3.5 font-mono text-slate-500">{row.id}</td><td className="px-5 py-3.5 font-semibold text-slate-800">{row.code}</td>{access.canManageAccounts && <td className="px-5 py-2 text-right"><Button size="icon-sm" variant="outline" aria-label={`Xóa ${row.code}`} title={`Xóa ${row.code}`} className="text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600" onClick={() => void remove(row)}><Trash2 size={15} /></Button></td>}</tr>)}</tbody>
            </table>
            {!rows.length && <div className="px-5 py-12 text-center"><span className="mx-auto mb-3 flex size-11 items-center justify-center rounded-full bg-slate-100 text-slate-400"><Hash size={19} aria-hidden="true" /></span><p className="text-sm font-medium text-slate-700">Chưa có mã cấp nhà</p><p className="mt-1 text-xs text-slate-500">Thêm mã ở biểu mẫu phía trên để bắt đầu.</p></div>}
          </div>
        </section>
      </div>
    </div>
  </section>;
}
