"use client";

import { memo, startTransition, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, MoreVertical, Pencil, Search, Trash2 } from "lucide-react";
import { apiDownload, apiGet, apiPost } from "@/lib/api";
import { useApp } from "@/lib/store";
import { useSession } from "@/lib/session";
import type { ManualBoard, ManualEntry, ManualWorker } from "@/types/manual-timesheet";
import { timesheetPeriod } from "@/lib/timesheet-period";
import { ModuleHeader } from "@/components/modules/ModuleHeader";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { MonthYearPicker } from "@/components/ui/month-year-picker";
import { SearchableSelect } from "@/components/ui/searchable-select";

type Entry = ManualEntry;
function normalizeWorkerName(value: string) {
  return value.toLocaleLowerCase("vi").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").trim();
}
type Worker = ManualWorker;
type Draft = { hours: string; shift: "day" | "night"; absent: boolean };
type Choice = { kpiExcluded: boolean; employmentType: string };
/** Lựa chọn máy chủ đã nhận (confirmed) và lựa chọn mới nhất trên màn hình (wanted). */
type PeriodSave = { confirmed: Choice; wanted: Choice; month: string };
type WorkerEntries = Map<string, Entry>;
const FIRST_GROUPS = 2;
type Editor = { workerId: number } | { date: string; company: string };

function currentMonth(): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
}
function key(id: number, date: string) { return `${id}:${date}`; }
function draftOf(entry?: Entry): Draft {
  return { hours: entry?.hours == null ? "" : String(entry.hours), shift: entry?.shift_type ?? "day", absent: entry?.absent ?? false };
}
function dateLabel(date: string) { return date.split("-").reverse().join("/"); }
const statusLabels: Record<string, string> = { working: "Đang làm", resigned: "Nghỉ việc", on_leave: "Tạm nghỉ", blacklisted: "Blacklist" };

function TimesheetActions({ name, onEdit, onDelete }: { name: string; onEdit?: () => void; onDelete?: () => void }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; right: number } | null>(null);
  useEffect(() => {
    if (!position) return;
    const close = (event: Event) => {
      if (event.type === "pointerdown" && (menu.current?.contains(event.target as Node) || trigger.current?.contains(event.target as Node))) return;
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      setPosition(null);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [position]);
  return <>
    <button ref={trigger} type="button" aria-label={`Thao tác ${name}`} aria-expanded={!!position}
      className="inline-flex cursor-pointer rounded-lg border p-1 text-slate-600 hover:bg-blue-50"
      onClick={() => {
        const rect = trigger.current?.getBoundingClientRect();
        if (!rect) return;
        setPosition((old) => old ? null : {
          top: rect.bottom + 48 <= window.innerHeight ? rect.bottom + 4 : Math.max(4, rect.top - 44),
          right: Math.max(4, window.innerWidth - rect.right),
        });
      }}><MoreVertical size={16} /></button>
    {position && createPortal(<div ref={menu} className="fixed z-[100] flex gap-1 rounded-lg border bg-white p-1 shadow-lg" style={position}>
      {onEdit && <button type="button" aria-label="Sửa công" title="Sửa công" className="cursor-pointer rounded p-2 text-[#0052cc] hover:bg-blue-50" onClick={() => { setPosition(null); onEdit(); }}><Pencil size={16} /></button>}
      {onDelete && <button type="button" aria-label="Xóa bảng công tháng" title="Xóa bảng công tháng" className="cursor-pointer rounded p-2 text-rose-600 hover:bg-rose-50" onClick={() => { setPosition(null); onDelete(); }}><Trash2 size={16} /></button>}
    </div>, document.body)}
  </>;
}

/** Bảng công theo từng người, để sửa một người không phải vẽ lại những người khác. */
function groupEntries(rows: Entry[]) {
  const result = new Map<number, WorkerEntries>();
  for (const row of rows) {
    const own = result.get(row.period_id) ?? new Map<string, Entry>();
    own.set(row.work_date, row);
    result.set(row.period_id, own);
  }
  return result;
}
const NO_ENTRIES: WorkerEntries = new Map();
const typeStyles: Record<string, string> = {
  official: "border-blue-200 bg-blue-50 text-blue-700",
  probation: "border-amber-200 bg-amber-50 text-amber-700",
};

type RowProps = {
  worker: Worker; index: number; days: string[]; entries: WorkerEntries; canManage: boolean; canEdit: boolean;
  onChoice: (worker: Worker, change: Partial<Choice>) => void; onEdit: (editor: Editor) => void; onDelete: (worker: Worker) => void;
};
const TimesheetRow = memo(function TimesheetRow({ worker, index, days, entries, canManage, canEdit, onChoice, onEdit, onDelete }: RowProps) {
  const totals = { working: 0, absent: 0 };
  for (const date of days) {
    const entry = entries.get(date);
    if (entry?.absent) totals.absent++;
    else if (entry && Number(entry.hours) > 0) totals.working++;
  }
  return <tr className="even:bg-slate-50">
    <td className={`sticky left-0 z-10 box-border w-12 min-w-12 max-w-12 border px-1 ${index % 2 ? "bg-slate-50" : "bg-white"}`}>{index + 1}</td>
    <td className={`sticky left-12 z-10 box-border w-[180px] min-w-[180px] max-w-[180px] border px-3 py-2 text-left font-medium shadow-[3px_0_4px_-3px_#64748b] ${worker.status === "blacklisted" ? "bg-slate-200 text-slate-600" : index % 2 ? "bg-slate-50" : "bg-white"}`}>
      <span className="flex flex-wrap items-center gap-1">{worker.name}
        {worker.status === "blacklisted" && <span className="rounded-full bg-slate-300 px-2 py-0.5 text-[11px] font-semibold text-slate-700">Blacklist</span>}
      </span>
      <div className="mt-0.5 text-[11px] font-normal leading-snug text-slate-500">
        {worker.employmentType === "official" ? "Chính thức" : worker.employmentType === "seasonal" ? "Thời vụ" : worker.employmentType === "probation" ? "Thử việc" : "Chưa phân loại"}
        {` · ${statusLabels[worker.status] ?? worker.status} · Vào làm ${dateLabel(worker.startDate)}${worker.endDate ? ` · Nghỉ ${dateLabel(worker.endDate)}` : ""}`}
        {worker.endDate ? ` – ${dateLabel(worker.endDate)}` : ""}
      </div>
    </td>
    {canManage && <>
      <td className={`border px-3 py-2 ${worker.kpiExcluded ? "bg-slate-600 text-white" : ""}`}>
        <label className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium">
          <input type="checkbox" aria-label={`Không tính KPI ${worker.name}`} checked={!!worker.kpiExcluded}
            className={`h-4 w-4 cursor-pointer rounded disabled:cursor-not-allowed disabled:opacity-40 ${worker.kpiExcluded ? "accent-white" : "accent-[#0052cc]"}`}
            disabled={!worker.kpiExcluded && totals.working >= 5}
            title={worker.kpiExcluded ? "Đang không tính KPI. Bỏ tích để tính lại" : "Chỉ được bỏ tính KPI khi dưới 5 ngày công"}
            onChange={(e) => onChoice(worker, { kpiExcluded: e.target.checked })} />
          {worker.kpiExcluded && "Không tính"}
        </label>
      </td>
      <td className="border px-3 py-2">
        <select className={`cursor-pointer rounded-lg border px-2 py-1 font-medium ${typeStyles[worker.employmentType] ?? "border-emerald-200 bg-emerald-50 text-emerald-700"}`} aria-label={`Loại lao động ${worker.name}`} value={worker.employmentType} onChange={(e) => onChoice(worker, { employmentType: e.target.value })}>
          <option value="seasonal">Thời vụ</option><option value="official">Chính thức</option><option value="probation">Thử việc</option>
        </select>
      </td>
    </>}
    <td className="border px-3 font-semibold text-[#0052cc]">{totals.working}</td>
    <td className="border px-3 font-semibold text-amber-700">{totals.absent}</td>
    <td className="border px-3">{worker.recruiter || "—"}</td>
    {days.map((date) => {
      const entry = entries.get(date);
      return <td key={date} className={`min-w-9 border px-1 ${entry?.absent ? "bg-amber-50 text-amber-700" : ""}`}>
        {entry ? entry.absent ? "X" : `${entry.hours}${entry.shift_type === "night" ? "Đ" : "N"}` : ""}
      </td>;
    })}
    <td className="sticky right-0 border bg-white px-2">{(canEdit || canManage) &&
      <TimesheetActions name={worker.name}
        onEdit={canEdit ? () => onEdit({ workerId: worker.id }) : undefined}
        onDelete={canManage ? () => onDelete(worker) : undefined} />}
    </td>
  </tr>;
});

export function ManualTimesheetView({ active = true }: { active?: boolean }) {
  const { companies } = useApp();
  const { staff, access } = useSession();
  const canEdit = access.canEditWorker || staff?.role === "admin" || staff?.role === "recruiter";
  const canManage = staff?.role === "director" || staff?.role === "deputy_director";
  const canEditPeriod = (worker: Worker) => canEdit && (staff?.role !== "recruiter" || worker.recruiterId === staff.id);
  const [month, setMonth] = useState(currentMonth);
  const [company, setCompany] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [entries, setEntries] = useState<Map<number, WorkerEntries>>(new Map());
  const [loading, setLoading] = useState(true);
  const [nameSearch, setNameSearch] = useState("");
  const deferredSearch = useDeferredValue(nameSearch);
  const searchTerm = normalizeWorkerName(deferredSearch);
  const searchableNames = useMemo(() => new Map(workers.map((worker) => [worker.id, normalizeWorkerName(worker.name)])), [workers]);
  const [error, setError] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [deletingMonth, setDeletingMonth] = useState<Worker | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [drafts, setDrafts] = useState<Map<string, Draft>>(new Map());
  const [saving, setSaving] = useState(false);
  // Vẽ trước vài công ty đầu, các công ty sau thêm dần để màn hình không bị đứng.
  const [groupLimit, setGroupLimit] = useState(FIRST_GROUPS);
  const [actionError, setActionError] = useState("");
  const periodSaves = useRef(new Map<number, PeriodSave>());
  // Lựa chọn đổi trong lúc một lượt tải đang chạy, để dữ liệu tải về không ghi đè.
  const touched = useRef(new Map<number, Choice>());
  const entriesVersion = useRef(0);
  const shownKey = useRef("");
  const [editError, setEditError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const cache = useRef(new Map<string, { at: number; board: ManualBoard }>());
  const [boardVersion, setBoardVersion] = useState(0);
  useEffect(() => {
    const refresh = () => { cache.current.clear(); setBoardVersion((v) => v + 1); };
    window.addEventListener("worker-periods-changed", refresh);
    return () => window.removeEventListener("worker-periods-changed", refresh);
  }, []);
  const days = useMemo(() => timesheetPeriod(month) ?? [], [month]);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const cacheKey = `${month}|${company}`;
    const apply = (board: ManualBoard) => {
      if (shownKey.current !== cacheKey) setGroupLimit(FIRST_GROUPS);
      shownKey.current = cacheKey;
      setWorkers(board.workers);
      setEntries(groupEntries(board.rows));
      setError("");
      setLoading(false);
    };
    let cached = cache.current.get(cacheKey);
    const allCompanies = cache.current.get(`${month}|`);
    if (!cached && company && allCompanies && Date.now() - allCompanies.at < 30_000) {
      const workers = allCompanies.board.workers.filter((worker) => worker.company === company);
      const ids = new Set(workers.map((worker) => worker.id));
      cached = { at: allCompanies.at, board: { workers, rows: allCompanies.board.rows.filter((row) => ids.has(row.period_id)) } };
      cache.current.set(cacheKey, cached);
    }
    if (cached && Date.now() - cached.at < 30_000) {
      apply(cached.board);
      return () => controller.abort();
    }
    // Đang hiện đúng bảng này thì giữ nguyên và cập nhật ngầm.
    setLoading(shownKey.current !== cacheKey);
    for (const id of touched.current.keys()) if (!periodSaves.current.has(id)) touched.current.delete(id);
    const startedAt = entriesVersion.current;
    const params = new URLSearchParams({ month });
    if (company) params.set("company", company);
    void apiGet<ManualBoard>(`/manual-timesheets/board?${params}`, { signal: controller.signal })
      .then((loaded) => {
        if (controller.signal.aborted) return;
        if (startedAt !== entriesVersion.current) {
          // Có công vừa lưu trong lúc tải: bỏ kết quả cũ, tải lại.
          setBoardVersion((v) => v + 1);
          return;
        }
        const board = { ...loaded, workers: loaded.workers.map((w) => touched.current.has(w.id) ? { ...w, ...touched.current.get(w.id) } : w) };
        if (cache.current.size >= 12) cache.current.clear();
        cache.current.set(cacheKey, { at: Date.now(), board });
        apply(board);
      }).catch((e: unknown) => {
        if (!controller.signal.aborted) {
          // Cập nhật ngầm thất bại thì vẫn giữ bảng đang hiện.
          const report = shownKey.current === cacheKey ? setActionError : setError;
          report(e instanceof Error ? e.message : "Không tải được bảng nhập công.");
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [company, month, boardVersion, active]);

  const groups = useMemo(() => {
    const result = new Map<string, Worker[]>();
    for (const worker of workers) {
      if (searchTerm && !searchableNames.get(worker.id)?.includes(searchTerm)) continue;
      if ((statusFilter && worker.status !== statusFilter) || (typeFilter && worker.employmentType !== typeFilter)) continue;
      const name = worker.company || "Chưa có công ty";
      const group = result.get(name) ?? [];
      group.push(worker);
      result.set(name, group);
    }
    return [...result].sort(([a], [b]) => a.localeCompare(b, "vi"));
  }, [workers, statusFilter, typeFilter, searchTerm, searchableNames]);
  useEffect(() => {
    if (loading || groupLimit >= groups.length) return;
    const timer = window.setTimeout(() => startTransition(() => setGroupLimit((limit) => limit + 1)), 0);
    return () => window.clearTimeout(timer);
  }, [loading, groupLimit, groups.length]);
  const editCells = useMemo(() => {
    if (!editor) return [];
    if ("workerId" in editor) {
      const worker = workers.find((w) => w.id === editor.workerId);
      return worker && canEditPeriod(worker) ? days.map((date) => ({ worker, date })) : [];
    }
    return workers.filter((w) => canEditPeriod(w) && (w.company || "Chưa có công ty") === editor.company &&
      (!searchTerm || searchableNames.get(w.id)?.includes(searchTerm)) &&
      (!statusFilter || w.status === statusFilter) && (!typeFilter || w.employmentType === typeFilter)).map((worker) => ({ worker, date: editor.date }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, workers, days, statusFilter, typeFilter, canEdit, staff, searchTerm, searchableNames]);

  const openEditor = useCallback((next: Editor) => {
    if (!canEdit) return;
    setEditError("");
    setDrafts(new Map());
    setEditor(next);
  }, [canEdit]);
  const askDelete = useCallback((worker: Worker) => { setDeleteError(""); setDeletingMonth(worker); }, []);
  function update(id: number, date: string, change: Partial<Draft>) {
    const k = key(id, date);
    setDrafts((old) => {
      const next = new Map(old);
      next.set(k, { ...(old.get(k) ?? draftOf(entries.get(id)?.get(date))), ...change });
      return next;
    });
  }
  async function save() {
    const changes: Array<{ id: number; date: string; draft: Draft }> = [];
    for (const cell of editCells) {
      const draft = drafts.get(key(cell.worker.id, cell.date));
      if (!draft) continue;
      const hours = draft.hours.trim();
      if (!draft.absent && hours && (!/^\d+(\.\d{1,2})?$/.test(hours) || Number(hours) <= 0 || Number(hours) > 24)) {
        setEditError("Giờ làm phải lớn hơn 0, tối đa 24 và dùng dấu chấm cho giờ lẻ.");
        return;
      }
      changes.push({ id: cell.worker.id, date: cell.date, draft });
    }
    setSaving(true);
    setEditError("");
    try {
      const entriesToSave = changes.map((change) => ({ period_id: change.id, work_date: change.date,
          hours: Number(change.draft.hours), shift_type: change.draft.shift, absent: change.draft.absent,
          clear: !change.draft.absent && !change.draft.hours.trim() }));
      for (let i = 0; i < entriesToSave.length; i += 500) {
        const batch = entriesToSave.slice(i, i + 500);
        await apiPost("/manual-timesheets", { entries: batch });
        window.dispatchEvent(new Event("worker-timesheets-changed"));
        entriesVersion.current++;
        cache.current.clear();
        setEntries((previous) => {
          const next = new Map(previous);
          const copied = new Set<number>();
          for (const entry of batch) {
            if (!copied.has(entry.period_id)) {
              copied.add(entry.period_id);
              next.set(entry.period_id, new Map(previous.get(entry.period_id)));
            }
            const own = next.get(entry.period_id)!;
            if (entry.clear) own.delete(entry.work_date);
            else own.set(entry.work_date, { period_id: entry.period_id, work_date: entry.work_date,
              hours: entry.absent ? null : entry.hours, shift_type: entry.shift_type, absent: entry.absent });
          }
          return next;
        });
      }
      setEditor(null);
    } catch (e) {
      setEditError(e instanceof Error ? e.message : "Lưu công thất bại.");
    } finally { setSaving(false); }
  }

  async function removeMonthlySheet() {
    if (!deletingMonth || deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      const dates = days.filter((date) => entries.get(deletingMonth.id)?.has(date));
      if (dates.length) await apiPost("/manual-timesheets", { entries: dates.map((date) => ({ period_id: deletingMonth.id, work_date: date, clear: true })) });
      entriesVersion.current++;
      setEntries((old) => {
        const own = new Map(old.get(deletingMonth.id));
        for (const date of dates) own.delete(date);
        return new Map(old).set(deletingMonth.id, own);
      });
      cache.current.clear();
      window.dispatchEvent(new Event("worker-timesheets-changed"));
      setDeletingMonth(null);
    } catch (e) { setDeleteError(e instanceof Error ? e.message : "Không xóa được bảng công tháng."); }
    finally { setDeleteBusy(false); }
  }

  const patchWorker = useCallback((id: number, change: Partial<Worker>) => {
    const patch = (list: Worker[]) => list.map((w) => w.id === id ? { ...w, ...change } : w);
    setWorkers(patch);
    for (const cached of cache.current.values()) cached.board = { ...cached.board, workers: patch(cached.board.workers) };
  }, []);

  /** Gửi lần lượt từng thay đổi của một người; bấm nhiều lần thì chỉ gửi lựa chọn cuối. */
  const flushPeriod = useCallback(async (id: number, save: PeriodSave) => {
    const post = (action: string, employmentType?: string) =>
      apiPost<{ endDate: string | null }>(`/manual-timesheets/periods/${id}`, { action, month: save.month, employmentType });
    for (;;) {
      const { kpiExcluded, employmentType } = save.wanted;
      const kpiChanged = kpiExcluded !== save.confirmed.kpiExcluded;
      if (!kpiChanged && employmentType === save.confirmed.employmentType) break;
      const sent: Partial<Choice> = kpiChanged ? { kpiExcluded } : { employmentType };
      try {
        const result = await (kpiChanged ? post(kpiExcluded ? "exclude_kpi" : "include_kpi") : post("type", employmentType));
        save.confirmed = { ...save.confirmed, ...sent };
        patchWorker(id, result.endDate ? { endDate: result.endDate, status: "resigned" } : { endDate: null });
      } catch (e) {
        // Trả lại giá trị máy chủ đang giữ, trừ khi người dùng đã chọn giá trị khác.
        const field = kpiChanged ? "kpiExcluded" : "employmentType";
        if (save.wanted[field] === sent[field]) {
          const previous = { [field]: save.confirmed[field] } as Partial<Choice>;
          save.wanted = { ...save.wanted, ...previous };
          patchWorker(id, previous);
        }
        setActionError(e instanceof Error ? e.message : "Không lưu được thay đổi.");
      }
      touched.current.set(id, save.wanted);
    }
    periodSaves.current.delete(id);
    window.dispatchEvent(new Event("worker-timesheets-changed"));
  }, [patchWorker]);

  const changePeriod = useCallback((worker: Worker, change: Partial<Choice>) => {
    setActionError("");
    const running = periodSaves.current.get(worker.id);
    const current: Choice = { kpiExcluded: !!worker.kpiExcluded, employmentType: worker.employmentType };
    const save = running ?? { confirmed: current, wanted: current, month };
    save.wanted = { ...save.wanted, ...change };
    save.month = month;
    touched.current.set(worker.id, save.wanted);
    patchWorker(worker.id, change);
    if (running) return;
    periodSaves.current.set(worker.id, save);
    void flushPeriod(worker.id, save);
  }, [month, patchWorker, flushPeriod]);

  async function downloadExcel() {
    setExporting(true);
    setExportError("");
    try {
      const params = new URLSearchParams({ month });
      if (company) params.set("company", company);
      const file = await apiDownload(`/manual-timesheets/export?${params}`);
      const url = URL.createObjectURL(file.blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.filename.endsWith(".xlsx") ? file.filename : `bang-cong-${month}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : "Không xuất được Excel.");
    } finally { setExporting(false); }
  }

  return <section className="flex h-full flex-col">
    <ModuleHeader title="Nhập công người lao động" sub={`Kỳ ${dateLabel(days[0])} – ${dateLabel(days[days.length - 1])}`}
      actions={<div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-nowrap items-end gap-2">
        <div className="w-[min(38vw,160px)] min-w-[112px] shrink-0">
          <span className="mb-1 block text-[12px] font-medium text-slate-600">Tháng và năm</span>
          <MonthYearPicker value={month} onChange={(value) => value && setMonth(value)} variant="filter" />
        </div>
        <div className="w-[min(44vw,224px)] min-w-[120px] shrink-0">
          <span className="mb-1 block text-[12px] font-medium text-slate-600">Công ty</span>
          <SearchableSelect value={company} onChange={setCompany} options={[...new Set(companies.map((c) => c.short_name).filter(Boolean))]}
            label="Chọn công ty" emptyLabel="Tất cả công ty" />
        </div>
        </div>
        <Button type="button" variant="outline" disabled={exporting || loading} onClick={() => void downloadExcel()}
          className="h-10 cursor-pointer rounded-xl border-[#b9d3f4] text-[#0052cc] hover:bg-blue-50">
          <Download size={16} aria-hidden="true" />{exporting ? "Đang xuất..." : "Xuất Excel"}
        </Button>
      </div>} />
    <div className="timesheet-page-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-5">
      <p className="mb-3 text-[13px] text-slate-500">N = ngày · Đ = đêm · X = nghỉ. Bấm ngày để sửa theo ngày hoặc bấm biểu tượng bút chì để sửa theo người.</p>
      <div className="mb-3 flex flex-wrap gap-2 text-[13px]">
        <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-slate-500 focus-within:border-[#0052cc]">
          <Search size={16} aria-hidden="true" />
          <input type="search" aria-label="Tìm tên người lao động" placeholder="Tìm tên người lao động" value={nameSearch}
            onChange={(e) => setNameSearch(e.target.value)} className="min-w-0 bg-transparent text-slate-800 outline-none" />
        </label>
        <label className="flex items-center gap-2">Trạng thái <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border bg-white px-2 py-1.5">
          <option value="">Tất cả</option>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label className="flex items-center gap-2">Loại lao động <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="rounded-lg border bg-white px-2 py-1.5">
          <option value="">Tất cả</option><option value="official">Chính thức</option><option value="seasonal">Thời vụ</option><option value="probation">Thử việc</option>
        </select></label>
      </div>
      {exportError && <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-rose-700">{exportError}</p>}
      {loading && <p>Đang tải bảng công...</p>}
      {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-rose-700">{error}</p>}
      {actionError && <p role="alert" className="sticky top-0 z-30 mb-3 rounded-lg bg-rose-50 p-3 text-rose-700">{actionError}</p>}
      {!loading && !error && groups.length === 0 && <p>Không có người lao động trong kỳ công này.</p>}
      {!loading && !error && groups.slice(0, groupLimit).map(([name, people]) => <details open key={name} className="mb-4 [contain-intrinsic-size:auto_600px] [content-visibility:auto] rounded-xl border border-slate-200 bg-white">
        <summary className="cursor-pointer rounded-xl bg-[#eaf2ff] px-4 py-3 font-bold text-[#0052cc] hover:bg-[#dceaff]">{name} · {people.length} người</summary>
        <div className="timesheet-table-scroll overflow-x-auto p-2">
          <table className="min-w-max border-collapse text-center text-[13px]">
            <thead><tr className="bg-[#0052cc] text-white">
              <th className="sticky left-0 z-20 box-border w-12 min-w-12 max-w-12 border bg-[#0052cc] px-1 py-2">STT</th>
              <th className="sticky left-12 z-20 box-border w-[180px] min-w-[180px] max-w-[180px] border bg-[#0052cc] px-3 py-2 text-left shadow-[3px_0_4px_-3px_#64748b]">HỌ VÀ TÊN</th>
              {canManage && <><th className="whitespace-nowrap border px-3">Không tính KPI</th><th className="whitespace-nowrap border px-3">Loại lao động</th></>}
              <th className="border px-3">SL ngày đi làm</th><th className="border px-3">SL ngày nghỉ</th><th className="border px-3">SALE</th>
              {days.map((date) => <th key={date} className="border px-1"><button type="button" disabled={!canEdit} title={dateLabel(date)} onClick={() => openEditor({ date, company: name })} className="min-w-8 cursor-pointer py-2 underline-offset-2 hover:underline disabled:cursor-not-allowed">{Number(date.slice(-2))}</button></th>)}
              <th className="sticky right-0 border bg-[#0052cc] px-3">Thao tác</th>
            </tr></thead>
            <tbody>{people.map((worker, index) => <TimesheetRow key={worker.id} worker={worker} index={index} days={days}
              entries={entries.get(worker.id) ?? NO_ENTRIES} canManage={canManage} canEdit={canEditPeriod(worker)}
              onChoice={changePeriod} onEdit={openEditor} onDelete={askDelete} />)}</tbody>
          </table>
        </div>
      </details>)}
    </div>
    <Modal open={!!deletingMonth} onClose={() => !deleteBusy && setDeletingMonth(null)} title="Xóa bảng công tháng"
      footer={<><Button variant="outline" disabled={deleteBusy} onClick={() => setDeletingMonth(null)}>Hủy</Button>
        <Button variant="destructive" disabled={deleteBusy} onClick={() => void removeMonthlySheet()}>{deleteBusy ? "Đang xóa..." : "Xác nhận xóa"}</Button></>}>
      <p>Xóa các ngày công kỳ {month.split("-").reverse().join("/")} của <strong>{deletingMonth?.name}</strong>? Hồ sơ NLĐ và công các kỳ khác được giữ. Có thể nhập lại công cho NLĐ đang làm.</p>
      {deleteError && <p role="alert" className="text-rose-600">{deleteError}</p>}
    </Modal>
    <Modal open={!!editor} onClose={() => !saving && setEditor(null)}
      className="max-w-[380px]" contentClassName="timesheet-scroll px-3 py-2 sm:px-4"
      title={editor && "date" in editor ? `Nhập công ngày ${dateLabel(editor.date)} · ${editor.company}` : `Nhập công · ${workers.find((w) => w.id === (editor && "workerId" in editor ? editor.workerId : 0))?.name ?? ""}`}
      footer={<><Button variant="outline" disabled={saving} onClick={() => setEditor(null)}>Hủy</Button><Button disabled={saving || drafts.size === 0} onClick={() => void save()}>{saving ? "Đang lưu..." : "Lưu công"}</Button></>}>
      {editError && <p role="alert" className="mb-3 text-rose-700">{editError}</p>}
      <div role="table" aria-label="Nhập công" className="text-[13px]">
        <div role="row" className="timesheet-edit-row timesheet-edit-head">
          <span role="columnheader">{editor && "date" in editor ? "Người lao động" : "Ngày"}</span>
          <span role="columnheader">Giờ làm</span><span role="columnheader">Ca</span><span role="columnheader">Nghỉ</span>
        </div>
        {editCells.map(({ worker, date }) => {
          const k = key(worker.id, date);
          const draft = drafts.get(k) ?? draftOf(entries.get(worker.id)?.get(date));
          return <div role="row" key={k} className="timesheet-edit-row">
            <span role="cell" className="min-w-0 break-words">{editor && "date" in editor ? worker.name : dateLabel(date)}</span>
            <div role="cell"><input aria-label={`Giờ ${worker.name} ${date}`} inputMode="decimal" disabled={draft.absent} value={draft.hours}
              onChange={(e) => update(worker.id, date, { hours: e.target.value })} className="timesheet-hours" placeholder="8.5" /></div>
            <div role="cell"><div role="radiogroup" aria-label={`Ca ${worker.name} ${date}`} className="flex items-center gap-1.5">
              {([["day", "N", "Ngày"], ["night", "Đ", "Đêm"]] as const).map(([shift, label, description]) =>
                <label key={shift} className="timesheet-choice" title={description}>
                  <input type="radio" name={`shift-${k}`} value={shift} checked={draft.shift === shift} disabled={draft.absent}
                    onChange={() => update(worker.id, date, { shift })} />
                  <span className="timesheet-choice-mark timesheet-radio" aria-hidden="true" />
                  <span>{label}</span>
                </label>
              )}
            </div></div>
            <div role="cell"><label className="timesheet-choice" title="Nghỉ làm">
              <input aria-label={`Nghỉ làm ${worker.name} ${date}`} type="checkbox" checked={draft.absent}
                onChange={(e) => update(worker.id, date, { absent: e.target.checked })} />
              <span className="timesheet-choice-mark timesheet-checkbox" aria-hidden="true" />
            </label></div>
          </div>;
        })}
      </div>
    </Modal>
  </section>;
}
