"use client";

import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "@/lib/api";
import { Plus, Search, Trash2 } from "lucide-react";
import { useSession } from "@/lib/session";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { KpiExcludeCell } from "@/components/modules/KpiExcludeCell";
import { ModuleHeader } from "@/components/modules/ModuleHeader";
import { MonthYearPicker } from "@/components/ui/month-year-picker";
import { workerKpiLabel, workerKpiValue, type KpiPeriod } from "@/lib/sales-kpi";

type Staff = { id: number; code: string; full_name: string; title: string | null; status: string; inactive_since?: string | null };
type WorkerKpiDetail = { workerId: number; name: string; company: string; houseGrade: string; workDays: number; offDays: number; periods: KpiPeriod[] };
const checkboxStyle = "kpi-checkbox";
function todayInVietnam() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function payrollMonth(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return day >= 26 ? new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 7) : date.slice(0, 7);
}

export function StaffKpiView({ active = true }: { active?: boolean }) {
  const { staff: user, access } = useSession();
  const canExcludeKpi = user?.role === "director" || user?.role === "deputy_director";
  const [removing, setRemoving] = useState<Staff | null>(null);
  const [detailStaff, setDetailStaff] = useState<Staff | null>(null);
  const [workerDetails, setWorkerDetails] = useState<WorkerKpiDetail[]>([]);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState("");
  const [excludeError, setExcludeError] = useState("");
  const [savingWorkers, setSavingWorkers] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const [removed, setRemoved] = useState<Set<number>>(new Set());
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [adding, setAdding] = useState(false);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [query, setQuery] = useState("");
  const [month, setMonth] = useState(() => payrollMonth(todayInVietnam()));
  const [staff, setStaff] = useState<Staff[]>([]);
  const [sales, setSales] = useState<Map<number, number>>(new Map());
  const [officialKpi, setOfficialKpi] = useState<Map<number, number>>(new Map());
  // Tháng đang có dữ liệu trên màn hình. Mở lại tab thì giữ bảng cũ và cập nhật ngầm.
  const [shownMonth, setShownMonth] = useState("");
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  async function removeFromKpi() {
    if (!removing || busy) return;
    setBusy(true);
    setRemoveError("");
    try {
      await apiPost("/staff-kpi", { month, entries: [{ staff_id: removing.id, kpi_value: null }] });
      setRemoved((old) => new Set(old).add(removing.id));
      setSelected((old) => { const next = new Set(old); next.delete(removing.id); return next; });
      setRemoving(null);
    } catch (e) { setRemoveError(e instanceof Error ? e.message : "Không xóa được KPI."); }
    finally { setBusy(false); }
  }
  async function addEmployees() {
    if (busy || !checked.size) return;
    setBusy(true);
    setRemoveError("");
    try {
      await apiPost("/staff-kpi", { month, entries: [...checked].map((id) => ({ staff_id: id, kpi_value: 0 })) });
      setSelected((old) => new Set([...old, ...checked]));
      setRemoved((old) => { const next = new Set(old); for (const id of checked) next.delete(id); return next; });
      setChecked(new Set());
      setQuery("");
      setAdding(false);
      setVersion((v) => v + 1);
    } catch (e) { setRemoveError(e instanceof Error ? e.message : "Không thêm được nhân viên."); }
    finally { setBusy(false); }
  }
  /** Tích hoặc bỏ tích "Không tính KPI" cho mọi đợt của một NLĐ trong cửa sổ chi tiết. */
  async function excludeWorker(worker: WorkerKpiDetail, excluded: boolean) {
    const changes = worker.periods.filter((period) => period.excluded !== excluded).map((period) => period.id);
    const show = (ids: number[], value: boolean) => setWorkerDetails((old) => old.map((row) => row.workerId !== worker.workerId ? row
      : { ...row, periods: row.periods.map((period) => ids.includes(period.id) ? { ...period, excluded: value } : period) }));
    setExcludeError("");
    setSavingWorkers((old) => new Set(old).add(worker.workerId));
    show(changes, excluded);
    let saved = 0;
    try {
      for (const id of changes) {
        await apiPost(`/manual-timesheets/periods/${id}`, { action: excluded ? "exclude_kpi" : "include_kpi", month });
        saved++;
      }
    } catch (e) {
      show(changes.slice(saved), !excluded);
      setExcludeError(`${worker.name}: ${e instanceof Error ? e.message : "Không lưu được thay đổi."}`);
    } finally {
      setSavingWorkers((old) => { const next = new Set(old); next.delete(worker.workerId); return next; });
      // Làm mới cả bảng KPI và bảng nhập công đang giữ sẵn.
      if (saved) window.dispatchEvent(new Event("worker-periods-changed"));
    }
  }
  useEffect(() => { setRemoved(new Set()); }, [month]);
  useEffect(() => {
    if (!detailStaff) return;
    const controller = new AbortController();
    setDetailsLoading(true);
    setDetailsError("");
    apiGet<{ workers: WorkerKpiDetail[] }>(`/staff-kpi/sales/details?month=${month}&staffId=${detailStaff.id}`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setWorkerDetails(result.workers); })
      .catch((e) => { if (!controller.signal.aborted) setDetailsError(e instanceof Error ? e.message : "Không tải được danh sách người lao động."); })
      .finally(() => { if (!controller.signal.aborted) setDetailsLoading(false); });
    return () => controller.abort();
  }, [detailStaff, month]);
  useEffect(() => {
    const refresh = () => setVersion((v) => v + 1);
    window.addEventListener("worker-timesheets-changed", refresh);
    window.addEventListener("worker-periods-changed", refresh);
    return () => {
      window.removeEventListener("worker-timesheets-changed", refresh);
      window.removeEventListener("worker-periods-changed", refresh);
    };
  }, []);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    async function load() {
      try {
        const [people, values, selections] = await Promise.all([
          apiGet<Staff[]>("/staff?directory=1", { signal: controller.signal }),
          apiGet<{ sales: Array<{ staffId: number; value: number; officialKpi: number }> }>(`/staff-kpi/sales?month=${month}`, { signal: controller.signal }),
          apiGet<{ entries: Array<{ staff_id: number }>; excluded: number[] }>(`/staff-kpi?month=${month}&entriesOnly=1`, { signal: controller.signal }),
        ]);
        if (controller.signal.aborted) return;
        setStaff(people);
        setSelected(new Set(selections.entries.map((e) => Number(e.staff_id))));
        setSales(new Map(values.sales.map((s) => [Number(s.staffId), Number(s.value)])));
        setOfficialKpi(new Map(values.sales.map((s) => [Number(s.staffId), Number(s.officialKpi ?? 0)])));
        setShownMonth(month);
        setError("");
      } catch (e) {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Không tải được KPI.");
      }
    }
    setError("");
    void load();
    return () => controller.abort();
  }, [month, active, version]);
  const rows = useMemo(() => staff.filter((person) => {
    if (!selected.has(person.id) || removed.has(person.id)) return false;
    if (person.status !== "inactive") return true;
    const today = todayInVietnam();
    return payrollMonth(person.inactive_since || today) === month && today <= `${month}-25` && (sales.get(person.id) ?? 0) > 0;
  }), [staff, sales, month, removed, selected]);
  const candidates = useMemo(() => {
    const normalize = (s: string) => s.toLocaleLowerCase("vi").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
    const term = normalize(query.trim());
    return staff.filter((p) => p.status === "active" && !selected.has(p.id) && normalize(`${p.full_name} ${p.code}`).includes(term));
  }, [staff, selected, query]);
  const format = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });
  return <section className="flex h-full min-h-0 flex-col">
    <ModuleHeader title="KPI nhân viên" actions={<div className="flex items-end gap-3"><div><span className="mb-1 block text-[12px] font-medium text-slate-600">Tháng và năm</span>
      <div className="w-40"><MonthYearPicker value={month} onChange={(value) => value && setMonth(value)} variant="filter" /></div></div>
      {access.canManageAccounts && <Button className="h-10 cursor-pointer rounded-xl bg-[#0052cc] px-4 text-white hover:bg-blue-700" onClick={() => { setQuery(""); setChecked(new Set()); setRemoveError(""); setAdding(true); }}><Plus size={16} /> Thêm mới</Button>}</div>} />
    <div className="min-h-0 flex-1 overflow-auto p-5">
      {shownMonth !== month && !error && <p>Đang tải KPI...</p>}
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-700">{error}</p>}
      {shownMonth === month && <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[480px] text-left text-[13px]">
          <thead className="bg-[#0052cc] text-white"><tr>{["STT", "Mã nhân viên", "Họ và tên", "Chức danh", "KPI", "KPI NLĐ chính thức", ...(access.canManageAccounts ? ["Thao tác"] : [])].map((label) => <th key={label} className="px-3 py-3">{label}</th>)}</tr></thead>
          <tbody>{rows.map((person, index) => <tr key={person.id} className="border-b border-slate-100 even:bg-slate-50">
            <td className="px-3 py-2">{index + 1}</td><td className="px-3 py-2">{person.code}</td>
            <td className="px-3 py-2 font-medium"><button type="button" className="text-left text-[#0052cc] hover:underline" onClick={() => { setWorkerDetails([]); setExcludeError(""); setDetailStaff(person); }}>{person.full_name}</button></td><td className="px-3 py-2">{person.title || "—"}</td>
            <td className="px-3 py-2 font-semibold text-[#0052cc]">{format.format(sales.get(person.id) ?? 0)}</td>
            <td className="px-3 py-2 font-semibold text-[#0052cc]">{format.format(officialKpi.get(person.id) ?? 0)}</td>
            {access.canManageAccounts && <td className="px-3 py-2"><Button size="icon-xs" variant="outline" className="text-rose-600 hover:bg-rose-50"
              aria-label={`Xóa khỏi KPI ${person.full_name}`} title="Xóa khỏi KPI tháng" onClick={() => { setRemoveError(""); setRemoving(person); }}><Trash2 size={15} /></Button></td>}
          </tr>)}</tbody>
          {rows.length > 0 && <tfoot className="border-t-2 border-[#b9d3f4] bg-[#eaf2ff] font-bold"><tr>
            <td colSpan={4} className="px-3 py-3">Tổng</td>
            <td className="px-3 py-3 text-[#0052cc]">{format.format(rows.reduce((sum, person) => sum + (sales.get(person.id) ?? 0), 0))}</td>
            <td className="px-3 py-3 text-[#0052cc]">{format.format(rows.reduce((sum, person) => sum + (officialKpi.get(person.id) ?? 0), 0))}</td>
            {access.canManageAccounts && <td />}
          </tr></tfoot>}
        </table>
        {!rows.length && <p className="p-6 text-center text-slate-500">Chưa có KPI trong tháng này.</p>}
      </div>}
    </div>
    <Modal open={adding} onClose={() => !busy && setAdding(false)} wide title="Thêm nhân viên KPI"
      footer={<><Button variant="outline" disabled={busy} onClick={() => setAdding(false)}>Hủy</Button>
        <Button disabled={busy || !checked.size} onClick={() => void addEmployees()}>{busy ? "Đang thêm..." : `Xác nhận (${checked.size})`}</Button></>}>
      <label className="mb-3 flex items-center gap-2 rounded-lg border px-3 py-2"><Search size={16} />
        <input className="min-w-0 flex-1 outline-none" placeholder="Tìm tên hoặc mã nhân viên" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <div className="max-h-[45vh] overflow-auto rounded-lg border">
        <label className="flex cursor-pointer items-center gap-2 border-b px-3 py-2 text-sm font-medium">
          <input type="checkbox" className={checkboxStyle} disabled={busy || !candidates.length}
            checked={candidates.length > 0 && candidates.every((p) => checked.has(p.id))}
            ref={(el) => { if (el) el.indeterminate = candidates.some((p) => checked.has(p.id)) && !candidates.every((p) => checked.has(p.id)); }}
            onChange={(e) => { const value = e.target.checked; setChecked((old) => { const next = new Set(old); for (const p of candidates) { if (value) next.add(p.id); else next.delete(p.id); } return next; }); }} />
          Chọn tất cả kết quả
        </label>
        <div className="sticky top-0 grid grid-cols-[1fr_72px_110px] gap-2 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700"><span>Nhân viên</span><span>KPI tổng</span><span>KPI NLĐ</span></div>
        {candidates.map((person) => <label key={person.id} className="grid cursor-pointer grid-cols-[1fr_72px_110px] items-center gap-2 border-b px-3 py-2">
          <span className="flex items-center gap-2"><input type="checkbox" className={checkboxStyle} checked={checked.has(person.id)} disabled={busy}
            onChange={(e) => { const value = e.target.checked; setChecked((old) => { const next = new Set(old); if (value) next.add(person.id); else next.delete(person.id); return next; }); }} />
            <span><strong>{person.full_name}</strong><span className="block text-xs text-slate-500">{person.code} · {person.title}</span></span></span>
          <span>{format.format(sales.get(person.id) ?? 0)}</span><span>{format.format(officialKpi.get(person.id) ?? 0)}</span>
        </label>)}{!candidates.length && <p className="px-3 py-3 text-slate-500">Không tìm thấy nhân viên.</p>}
      </div>
      {removeError && <p role="alert" className="text-rose-600">{removeError}</p>}
    </Modal>
    <Modal open={!!removing} onClose={() => !busy && setRemoving(null)} title="Xóa khỏi KPI tháng"
      footer={<><Button variant="outline" disabled={busy} onClick={() => setRemoving(null)}>Hủy</Button>
        <Button variant="destructive" disabled={busy} onClick={() => void removeFromKpi()}>{busy ? "Đang xóa..." : "Xóa"}</Button></>}>
      <p>Xóa <strong>{removing?.full_name}</strong> khỏi KPI tháng {month.split("-").reverse().join("/")}? Tài khoản nhân viên vẫn được giữ.</p>
      {removeError && <p role="alert" className="text-rose-600">{removeError}</p>}
    </Modal>
    <Modal open={!!detailStaff} onClose={() => setDetailStaff(null)} wide title={`Người lao động phụ trách: ${detailStaff?.full_name ?? ""}`}>
      <p className="mb-3 text-sm text-slate-500">Kỳ công {month.split("-").reverse().join("/")}</p>
      {detailsLoading && <p className="py-6 text-center text-slate-500">Đang tải danh sách...</p>}
      {detailsError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-700">{detailsError}</p>}
      {excludeError && <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-rose-700">{excludeError}</p>}
      {!detailsLoading && !detailsError && <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full min-w-[800px] text-left text-sm">
          <thead className="bg-slate-50 text-slate-600"><tr>{["Tên người lao động", "Tên công ty", "Không tính KPI", "Cấp nhà", "SL ngày làm việc", "SL ngày nghỉ", "Công tính KPI"].map((label) => <th key={label} className="px-3 py-2.5">{label}</th>)}</tr></thead>
          <tbody>{workerDetails.map((worker) => {
            const excluded = worker.periods.length > 0 && worker.periods.every((period) => period.excluded);
            return <tr key={worker.workerId} className="border-t border-slate-100"><td className="px-3 py-2.5 font-medium">{worker.name}</td><td className="px-3 py-2.5">{worker.company || "—"}</td>
              <KpiExcludeCell name={worker.name} excluded={excluded} mixed={!excluded && worker.periods.some((period) => period.excluded)}
                disabled={!canExcludeKpi || savingWorkers.has(worker.workerId)} title={canExcludeKpi ? undefined : "Chỉ giám đốc và phó giám đốc được thay đổi"}
                onChange={(value) => void excludeWorker(worker, value)} />
              <td className="px-3 py-2.5">{worker.houseGrade || "—"}</td><td className="px-3 py-2.5">{worker.workDays}</td><td className="px-3 py-2.5">{worker.offDays}</td><td className="px-3 py-2.5">{workerKpiLabel(worker.periods)}</td></tr>;
          })}</tbody>
          {workerDetails.length > 0 && <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold"><tr><td colSpan={4} className="px-3 py-2.5">Tổng</td>
            <td className="px-3 py-2.5">{workerDetails.reduce((sum, worker) => sum + worker.workDays, 0)}</td><td className="px-3 py-2.5">{workerDetails.reduce((sum, worker) => sum + worker.offDays, 0)}</td>
            <td className="px-3 py-2.5 text-[#0052cc]">{workerDetails.reduce((sum, worker) => sum + workerKpiValue(worker.periods), 0)}</td></tr></tfoot>}
        </table>
        {!workerDetails.length && <p className="p-5 text-center text-slate-500">Nhân sự này chưa có người lao động được tính KPI trong kỳ.</p>}
      </div>}
    </Modal>
  </section>;
}
