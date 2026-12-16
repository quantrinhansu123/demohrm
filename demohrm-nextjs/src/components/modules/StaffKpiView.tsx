"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Pencil, Plus, Search, Trash2 } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { useSession } from "@/lib/session";
import { ModuleHeader } from "@/components/modules/ModuleHeader";
import { MonthYearPicker } from "@/components/ui/month-year-picker";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";

type Staff = { id: number; code: string; full_name: string; title: string | null; status: string; inactive_since?: string | null };
type Kpi = { staff_id: number; kpi_value: number };

function currentMonth() {
  return payrollMonth(todayInVietnam());
}
function todayInVietnam() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function payrollMonth(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return day >= 26 ? new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 7) : date.slice(0, 7);
}
function normalize(value: string) {
  return value.toLocaleLowerCase("vi").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
}
function formatKpi(value: number) {
  return new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(value);
}

export function StaffKpiView({ active = true }: { active?: boolean }) {
  const { access } = useSession();
  const [month, setMonth] = useState(currentMonth);
  const [staff, setStaff] = useState<Staff[]>([]);
  const staffLoaded = useRef(false);
  const monthCache = useRef(new Map<string, { at: number; entries: Kpi[]; excluded?: number[] }>());
  const [excluded, setExcluded] = useState<number[]>([]);
  const [kpis, setKpis] = useState<Map<number, number>>(new Map());
  const [sales, setSales] = useState<Map<number, number>>(new Map());
  const [salesError, setSalesError] = useState("");
  const [salesLoading, setSalesLoading] = useState(true);
  const [salesVersion, setSalesVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editor, setEditor] = useState<"all" | number | null>(null);
  const [drafts, setDrafts] = useState<Map<number, string>>(new Map());
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const [editorMonth, setEditorMonth] = useState(month);
  const [editorKpis, setEditorKpis] = useState<Map<number, number>>(new Map());
  const [editorLoading, setEditorLoading] = useState(false);
  const [editorLoadError, setEditorLoadError] = useState("");
  const [pendingMonth, setPendingMonth] = useState<string | null>(null);
  const editorRequest = useRef(0);
  const [deleting, setDeleting] = useState<Staff | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    const refresh = () => setSalesVersion((value) => value + 1);
    window.addEventListener("worker-timesheets-changed", refresh);
    window.addEventListener("worker-periods-changed", refresh);
    return () => { window.removeEventListener("worker-timesheets-changed", refresh); window.removeEventListener("worker-periods-changed", refresh); };
  }, []);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    setSalesLoading(true);
    void apiGet<{ sales: Array<{ staffId: number; value: number }> }>(`/staff-kpi/sales?month=${month}`, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setSales(new Map(data.sales.map((s) => [Number(s.staffId), Number(s.value)])));
        setSalesError("");
      }).catch((e: unknown) => {
        if (!controller.signal.aborted) setSalesError(e instanceof Error ? e.message : "Không tính được KPI sale.");
      }).finally(() => { if (!controller.signal.aborted) setSalesLoading(false); });
    return () => controller.abort();
  }, [month, salesVersion, active]);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const cached = monthCache.current.get(month);
    if (staffLoaded.current && cached && Date.now() - cached.at < 30_000) {
      setExcluded(cached.excluded ?? []);
      setKpis(new Map(cached.entries.map((entry) => [Number(entry.staff_id), Number(entry.kpi_value)])));
      setError("");
      setLoading(false);
      return () => controller.abort();
    }
    setLoading(true);
    const entriesOnly = staffLoaded.current;
    void apiGet<{ staff: Staff[]; entries: Kpi[]; excluded: number[] }>(`/staff-kpi?month=${month}${entriesOnly ? "&entriesOnly=1" : ""}`, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        if (monthCache.current.size >= 12) monthCache.current.clear();
        monthCache.current.set(month, { at: Date.now(), entries: data.entries, excluded: data.excluded });
        setExcluded(data.excluded ?? []);
        if (!entriesOnly) {
          setStaff(data.staff);
          staffLoaded.current = true;
        }
        setKpis(new Map(data.entries.map((entry) => [Number(entry.staff_id), Number(entry.kpi_value)])));
        setError("");
      }).catch((e: unknown) => {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Không tải được KPI.");
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [month, active]);

  const rows = useMemo(() => {
    const periodEnd = `${month}-25`;
    const today = todayInVietnam();
    return staff.filter((person) => {
      if (excluded.includes(person.id)) return false;
      const hasKpi = kpis.has(person.id) || (sales.get(person.id) ?? 0) > 0;
      if (person.status === "inactive") {
        const stoppedInPeriod = payrollMonth(person.inactive_since || today) === month;
        return hasKpi && stoppedInPeriod && today <= periodEnd;
      }
      return kpis.has(person.id) || sales.has(person.id);
    });
  }, [staff, kpis, sales, month, excluded]);
  const editable = useMemo(() => staff.filter((person) =>
    editor === "all" ? person.status === "active" : person.id === editor), [staff, editor]);
  const visible = useMemo(() => editable.filter((person) =>
    normalize(`${person.full_name} ${person.code} ${person.title ?? ""}`).includes(normalize(query.trim()))), [editable, query]);

  function updateMonthCache(target: string, changes: Array<{ staff_id: number; kpi_value: number | null }>) {
    const cached = monthCache.current.get(target);
    if (!cached) return;
    const entries = new Map(cached.entries.map((entry) => [entry.staff_id, entry.kpi_value]));
    for (const change of changes) {
      if (change.kpi_value === null) entries.delete(change.staff_id);
      else entries.set(change.staff_id, change.kpi_value);
    }
    monthCache.current.set(target, { at: cached.at, entries: [...entries].map(([staff_id, kpi_value]) => ({ staff_id, kpi_value })) });
  }

  function openEditor(target: "all" | number) {
    editorRequest.current++;
    setDrafts(new Map());
    setQuery("");
    setEditError("");
    setEditorMonth(month);
    setEditorKpis(new Map(kpis));
    setEditorLoading(false);
    setEditorLoadError("");
    setPendingMonth(null);
    setEditor(target);
  }
  function closeEditor() {
    editorRequest.current++;
    setEditor(null);
    setPendingMonth(null);
  }
  function loadEditorMonth(next: string) {
    const request = ++editorRequest.current;
    setEditorMonth(next);
    setDrafts(new Map());
    setEditError("");
    setEditorLoadError("");
    setPendingMonth(null);
    if (next === month) {
      setEditorKpis(new Map(kpis));
      setEditorLoading(false);
      return;
    }
    setEditorKpis(new Map());
    setEditorLoading(true);
    void apiGet<{ entries: Kpi[] }>(`/staff-kpi?month=${next}&entriesOnly=1`)
      .then((data) => {
        if (request !== editorRequest.current) return;
        setEditorKpis(new Map(data.entries.map((entry) => [Number(entry.staff_id), Number(entry.kpi_value)])));
      }).catch((e: unknown) => {
        if (request === editorRequest.current) setEditorLoadError(e instanceof Error ? e.message : "Không tải được KPI tháng đã chọn.");
      }).finally(() => { if (request === editorRequest.current) setEditorLoading(false); });
  }
  function selectEditorMonth(next: string) {
    if (next === editorMonth) return;
    if (drafts.size) setPendingMonth(next);
    else loadEditorMonth(next);
  }
  async function save() {
    const changes: Array<{ staff_id: number; kpi_value: number | null }> = [];
    for (const [id, raw] of drafts) {
      const text = raw.trim();
      if (text && (!/^\d+(\.\d{1,2})?$/.test(text) || Number(text) > 9999999999.99)) {
        setEditError("KPI phải là số không âm, tối đa 2 chữ số thập phân.");
        return;
      }
      const value = text ? Number(text) : null;
      if ((editorKpis.get(id) ?? null) !== value) changes.push({ staff_id: id, kpi_value: value });
    }
    if (!changes.length) { closeEditor(); return; }
    setSaving(true);
    setEditError("");
    try {
      for (let i = 0; i < changes.length; i += 500) {
        const batch = changes.slice(i, i + 500);
        await apiPost("/staff-kpi", { month: editorMonth, entries: batch });
        updateMonthCache(editorMonth, batch);
        if (editorMonth === month) setKpis((previous) => {
          const next = new Map(previous);
          for (const entry of batch) {
            if (entry.kpi_value === null) next.delete(entry.staff_id);
            else next.set(entry.staff_id, entry.kpi_value);
          }
          return next;
        });
      }
      if (editorMonth === month) setExcluded((old) => old.filter((id) => !changes.some((c) => c.staff_id === id && c.kpi_value !== null)));
      monthCache.current.delete(editorMonth);
      setSalesVersion((v) => v + 1);
      closeEditor();
    } catch (e) { setEditError(e instanceof Error ? e.message : "Lưu KPI thất bại."); }
    finally { setSaving(false); }
  }

  async function deleteKpi() {
    if (!deleting) return;
    const id = deleting.id;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      await apiPost("/staff-kpi", { month, entries: [{ staff_id: id, kpi_value: null }] });
      updateMonthCache(month, [{ staff_id: id, kpi_value: null }]);
      setKpis((previous) => {
        const next = new Map(previous);
        next.delete(id);
        return next;
      });
      monthCache.current.delete(month);
      setExcluded((old) => [...old, id]);
      setDeleting(null);
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : "Xóa KPI thất bại.");
    } finally { setDeleteBusy(false); }
  }

  return <section className="flex h-full min-h-0 flex-col">
    <ModuleHeader title="KPI nhân viên" sub={`Kỳ tháng ${month.split("-").reverse().join("/")}`}
      actions={<div className="flex flex-wrap items-end gap-3">
        <div><span className="mb-1 block text-[12px] font-medium text-slate-600">Tháng và năm</span>
          <div className="w-40"><MonthYearPicker value={month} onChange={(value) => value && setMonth(value)} variant="filter" /></div>
        </div>
        {access.canManageAccounts && <Button className="h-10 cursor-pointer bg-[#0052cc] text-white" disabled={loading || !!error} onClick={() => openEditor("all")}><Plus size={16} /> Thêm mới</Button>}
      </div>} />
    <div className="min-h-0 flex-1 overflow-auto p-5">
      {loading && <p>Đang tải KPI...</p>}
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-700">{error}</p>}
      {salesError && <p role="alert" className="mb-3 rounded-lg bg-amber-50 p-3 text-amber-800">Không tính được KPI sale tự động. Kiểm tra migration đợt làm việc. {salesError}</p>}
      <p className="mb-3 text-[13px] text-slate-500">KPI sale tự động tính theo ngày có công; lao động chính thức chưa nhập công tính 1 người.</p>
      {!loading && !error && <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[480px] text-left text-[13px]">
          <thead className="bg-[#0052cc] text-white"><tr>
            {["STT", "Mã nhân viên", "Họ và tên", "Chức danh", "KPI nhập", "KPI sale tự động", "Thao tác"].map((label) => <th key={label} className="px-3 py-3">{label}</th>)}
          </tr></thead>
          <tbody>{rows.map((person, index) => <tr key={person.id} className="border-b border-slate-100 even:bg-slate-50">
            <td className="px-3 py-2">{index + 1}</td><td className="px-3 py-2">{person.code}</td>
            <td className="px-3 py-2 font-medium">{person.full_name}</td><td className="px-3 py-2">{person.title || "—"}</td>
            <td className="px-3 py-2 font-semibold text-[#0052cc]">{kpis.has(person.id) ? formatKpi(kpis.get(person.id)!) : "—"}</td>
            <td className="px-3 py-2 font-semibold text-[#0052cc]">{salesLoading || salesError ? "—" : sales.has(person.id) ? formatKpi(sales.get(person.id)!) : "—"}</td>
            <td className="px-3 py-2">{access.canManageAccounts && <div className="flex items-center gap-2">
              <Button size="icon-xs" variant="outline" className="cursor-pointer text-[#0052cc]"
                aria-label={`Sửa KPI ${person.full_name}`} title="Sửa KPI" onClick={() => openEditor(person.id)}><Pencil size={15} /></Button>
              <Button size="icon-xs" variant="outline" className="cursor-pointer text-rose-600 hover:bg-rose-50"
                aria-label={`Xóa KPI ${person.full_name}`} title="Xóa KPI" onClick={() => { setDeleteError(""); setDeleting(person); }}><Trash2 size={15} /></Button>
            </div>}</td>
          </tr>)}</tbody>
        </table>
        {!rows.length && <p className="p-6 text-center text-slate-500">Chưa có KPI trong tháng này.</p>}
      </div>}
    </div>
    <Modal open={editor !== null} onClose={() => !saving && closeEditor()} wide title={editor === "all" ? "Thêm KPI nhân viên" : "Sửa KPI nhân viên"}
      footer={<><Button variant="outline" disabled={saving} onClick={closeEditor}>Hủy</Button>
        <Button disabled={saving || editorLoading || !!editorLoadError || !!pendingMonth || !drafts.size} onClick={() => void save()}>{saving ? "Đang lưu..." : "Lưu KPI"}</Button></>}>
      <div className="mb-3">
        <span className="mb-1 block text-[12px] font-medium text-slate-600">Tháng nhập KPI</span>
        {editor === "all" ? <div className="w-40"><MonthYearPicker value={editorMonth}
          onChange={(value) => value && selectEditorMonth(value)} variant="filter" /></div>
          : <p className="text-[13px] text-slate-700">{editorMonth.split("-").reverse().join("/")}</p>}
      </div>
      {pendingMonth && <div className="mb-3 rounded-lg bg-amber-50 p-3 text-[13px] text-amber-800">
        Đổi tháng sẽ bỏ các thay đổi chưa lưu.
        <div className="mt-2 flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setPendingMonth(null)}>Giữ tháng</Button>
          <Button size="sm" onClick={() => loadEditorMonth(pendingMonth)}>Đổi tháng</Button>
        </div>
      </div>}
      {editorLoadError && <div role="alert" className="mb-3 text-rose-700">{editorLoadError}
        <Button size="sm" variant="outline" className="ml-2" onClick={() => loadEditorMonth(editorMonth)}>Thử lại</Button>
      </div>}
      {editorLoading && <p className="mb-3 text-[13px] text-slate-500">Đang tải KPI của tháng đã chọn...</p>}
      {editor === "all" && <label className="mb-3 flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2">
        <Search size={16} className="text-slate-400" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm tên hoặc mã nhân viên"
          className="min-w-0 flex-1 outline-none" />
      </label>}
      {editError && <p role="alert" className="mb-3 text-rose-700">{editError}</p>}
      <div className="max-h-[48vh] overflow-y-auto rounded-lg border border-slate-200">
        <table className="w-full text-left text-[13px]">
          <thead className="sticky top-0 bg-[#eaf2ff] text-[#0052cc]"><tr><th className="px-3 py-2">Nhân viên</th><th className="w-28 px-3 py-2">KPI</th></tr></thead>
          <tbody>{visible.map((person) => <tr key={person.id} className="border-t border-slate-100">
            <td className="px-3 py-2"><div className="font-medium">{person.full_name}</div><div className="text-[11px] text-slate-500">{person.code} · {person.title || "—"}</div></td>
            <td className="px-3 py-2"><input aria-label={`KPI ${person.full_name}`} inputMode="decimal" disabled={editorLoading || !!editorLoadError}
              value={drafts.get(person.id) ?? (editorKpis.has(person.id) ? String(editorKpis.get(person.id)) : "")}
              onChange={(e) => setDrafts((old) => new Map(old).set(person.id, e.target.value))}
              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 outline-none focus:border-[#0052cc] focus:ring-2 focus:ring-blue-100" placeholder="KPI" /></td>
          </tr>)}</tbody>
        </table>
        {!visible.length && <p className="p-4 text-center text-slate-500">Không tìm thấy nhân viên.</p>}
      </div>
    </Modal>
    <Modal open={!!deleting} onClose={() => !deleteBusy && setDeleting(null)} title="Xác nhận xóa KPI"
      footer={<><Button variant="outline" disabled={deleteBusy} onClick={() => setDeleting(null)}>Hủy</Button>
        <Button variant="destructive" disabled={deleteBusy} onClick={() => void deleteKpi()}>{deleteBusy ? "Đang xóa..." : "Xóa KPI"}</Button></>}>
      <p className="text-[14px] text-slate-700">Xóa KPI của <strong>{deleting?.full_name}</strong> trong tháng <strong>{month.split("-").reverse().join("/")}</strong>?</p>
      {deleteError && <p role="alert" className="mt-3 text-rose-700">{deleteError}</p>}
    </Modal>
  </section>;
}
