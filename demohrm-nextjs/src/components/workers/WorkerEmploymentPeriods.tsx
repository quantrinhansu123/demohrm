"use client";
import { useEffect, useState } from "react";
import { apiGet, apiPatch, apiPost } from "@/lib/api";
import { useApp } from "@/lib/store";
import { useSession } from "@/lib/session";
import { Button } from "@/components/ui/button";
import { Field, inputClass } from "@/components/ui/modal";

type Period = { id: number; company_id: number | null; recruiter_id: number | null; employment_type: string; start_date: string; end_date: string | null };
export function WorkerEmploymentPeriods({ workerId }: { workerId: number }) {
  const { companies, staff } = useApp();
  const { access } = useSession();
  const canEdit = access.canEditWorker || access.canEditWorkerStatus;
  const [periods, setPeriods] = useState<Period[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [company, setCompany] = useState("");
  const [recruiter, setRecruiter] = useState("");
  const [type, setType] = useState("seasonal");
  const path = `/workers/${workerId}/employment-periods`;
  useEffect(() => {
    const controller = new AbortController();
    void apiGet<Period[]>(path, { signal: controller.signal }).then((rows) => { if (!controller.signal.aborted) setPeriods(rows); })
      .catch((e: unknown) => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Không tải được đợt làm việc."); });
    return () => controller.abort();
  }, [path]);
  async function change(periodId?: number) {
    setBusy(true); setError("");
    try {
      if (periodId) await apiPatch(path, { period_id: periodId });
      else await apiPost(path, { company_id: Number(company), recruiter_id: Number(recruiter) || null, employment_type: type });
      setPeriods(await apiGet<Period[]>(path));
      setOpen(false);
      window.dispatchEvent(new Event("worker-periods-changed"));
    } catch (e) { setError(e instanceof Error ? e.message : "Không cập nhật được đợt làm việc."); }
    finally { setBusy(false); }
  }
  return <section className="mb-4 rounded-xl border border-blue-100 bg-blue-50/40 p-3">
    <div className="mb-2 flex items-center justify-between gap-2"><h4 className="font-bold text-slate-900">Đợt làm việc tính công</h4>
      {canEdit && <Button size="sm" variant="outline" onClick={() => setOpen(!open)}>+ Thêm đợt</Button>}</div>
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    {open && <div className="mb-3 grid gap-2 sm:grid-cols-3">
      <Field label="Công ty"><select className={inputClass} value={company} onChange={(e) => setCompany(e.target.value)}><option value="">Chọn công ty</option>
        {companies.map((c) => <option key={c.id} value={c.id}>{c.short_name}</option>)}</select></Field>
      <Field label="Loại lao động"><select className={inputClass} value={type} onChange={(e) => setType(e.target.value)}><option value="seasonal">Thời vụ</option><option value="official">Chính thức</option><option value="probation">Thử việc</option></select></Field>
      <Field label="Sale phụ trách"><select className={inputClass} value={recruiter} onChange={(e) => setRecruiter(e.target.value)}><option value="">Chưa chọn</option>
        {staff.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select></Field>
      <Button disabled={!company || busy} onClick={() => void change()}>Bắt đầu hôm nay</Button>
    </div>}
    {!periods.length && <p className="text-sm text-slate-500">Chưa có đợt tính công.</p>}
    {periods.map((p) => <div key={p.id} className="flex flex-wrap items-center gap-2 border-t border-blue-100 py-2 text-sm">
      <strong>{companies.find((c) => c.id === p.company_id)?.short_name ?? "Chưa có công ty"}</strong>
      <span>{p.employment_type === "official" ? "Chính thức" : p.employment_type === "probation" ? "Thử việc" : "Thời vụ"} · {p.start_date} – {p.end_date ?? "Đang làm"}</span>
      {canEdit && !p.end_date && <Button size="sm" variant="outline" disabled={busy} onClick={() => { if (window.confirm("Kết thúc đợt này hôm nay?")) void change(p.id); }}>Kết thúc hôm nay</Button>}
    </div>)}
  </section>;
}
