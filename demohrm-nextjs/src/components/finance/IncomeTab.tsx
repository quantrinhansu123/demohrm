"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, apiGet } from "@/lib/api";
import { useApp } from "@/lib/store";
import { useSession } from "@/lib/session";
import { currentMonthCode, formatMonthLabel } from "@/lib/advance-months";
import { createLiveIncome, deleteLiveIncome, fetchLiveIncome, updateLiveIncome } from "@/lib/live";
import type { IncomeWrite, LiveIncome } from "@/lib/live";
import { INCOME_STATUSES, incomeStatusLabel, incomeStatusTone } from "@/lib/income";
import type { IncomeStatus } from "@/lib/income";
import { formatVND } from "@/lib/format";
import { KpiCard } from "@/components/ui/kpi-card";
import { DataTable, EmptyRow } from "@/components/ui/data-table";
import { StatusPill } from "@/components/ui/badge";
import { QueryState } from "@/components/ui/query-state";
import { RowActions } from "@/components/ui/row-actions";
import { Button } from "@/components/ui/button";
import { Field, Modal, inputClass } from "@/components/ui/modal";
import { MonthYearPicker } from "@/components/ui/month-year-picker";
import { SearchableWorkerSelect } from "@/components/ui/searchable-worker-select";

type Grade = { id: number; code: string };

interface IncomeForm {
  income_month: string;
  /** Mỗi khoản thu chỉ chọn công ty hoặc công nhân. */
  payer: "company" | "worker";
  company_id: string;
  worker_id: number | null;
  house_grade_id: string;
  amount: string;
  received_amount: string;
  status: IncomeStatus;
  note: string;
}

const filterClass = "rounded-lg border border-slate-200 px-3 py-2 text-[13px] outline-none focus:border-[#0052cc]";

const digits = (value: string) => Number(value.replace(/[^\d]/g, ""));

function formFrom(row: LiveIncome | null, month: string): IncomeForm {
  if (!row) {
    return { income_month: month, payer: "company", company_id: "", worker_id: null, house_grade_id: "", amount: "", received_amount: "", status: "unpaid", note: "" };
  }
  return {
    income_month: row.income_month,
    payer: row.worker_id ? "worker" : "company",
    company_id: row.company_id ? String(row.company_id) : "",
    worker_id: row.worker_id,
    house_grade_id: row.house_grade_id ? String(row.house_grade_id) : "",
    amount: String(Math.round(Number(row.amount))),
    received_amount: row.status === "debt" ? String(Math.round(Number(row.received_amount))) : "",
    status: row.status,
    note: row.note ?? "",
  };
}

export function IncomeTab() {
  const { companies } = useApp();
  const { access } = useSession();
  const [month, setMonth] = useState(currentMonthCode());
  const [companyId, setCompanyId] = useState("");
  const [gradeId, setGradeId] = useState("");
  const [status, setStatus] = useState("");
  const [rows, setRows] = useState<LiveIncome[]>([]);
  const [grades, setGrades] = useState<Grade[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [modal, setModal] = useState<{ row: LiveIncome | null; form: IncomeForm } | null>(null);

  const companyOptions = useMemo(
    () => [...companies].sort((a, b) => a.short_name.localeCompare(b.short_name, "vi")),
    [companies],
  );

  const reload = useCallback(async () => {
    if (!month) return;
    setLoading(true);
    try {
      setRows(await fetchLiveIncome(month));
      setError("");
    } catch (e) {
      setRows([]);
      setError(e instanceof ApiError ? e.message : "Không tải được sổ thu.");
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    apiGet<Grade[]>("/house-grades").then(setGrades).catch(() => setGrades([]));
  }, []);

  const visible = rows.filter(
    (row) =>
      (!companyId || String(row.company_id) === companyId) &&
      (!gradeId || String(row.house_grade_id ?? "") === gradeId) &&
      (!status || row.status === status),
  );
  const total = visible.reduce((sum, row) => sum + Number(row.amount), 0);
  const received = visible.reduce((sum, row) => sum + Number(row.received_amount), 0);
  const debt = visible
    .filter((row) => row.status === "debt")
    .reduce((sum, row) => sum + Number(row.amount) - Number(row.received_amount), 0);

  const open = (row: LiveIncome | null, patch: Partial<IncomeForm> = {}) =>
    setModal({ row, form: { ...formFrom(row, month), ...patch } });

  const remove = async (row: LiveIncome) => {
    if (!window.confirm(`Xóa khoản thu ${row.company?.short_name ?? row.worker?.full_name ?? ""} ${formatVND(Number(row.amount))}?`)) return;
    try {
      await deleteLiveIncome(row.id);
      await reload();
    } catch (e) {
      window.alert(e instanceof ApiError ? e.message : "Xóa khoản thu thất bại.");
    }
  };

  const save = async (form: IncomeForm) => {
    const body: IncomeWrite = {
      income_month: form.income_month,
      company_id: form.payer === "company" && form.company_id ? Number(form.company_id) : null,
      worker_id: form.payer === "worker" ? form.worker_id : null,
      house_grade_id: form.house_grade_id ? Number(form.house_grade_id) : null,
      amount: digits(form.amount),
      received_amount: digits(form.received_amount),
      status: form.status,
      note: form.note.trim() || null,
    };
    const editing = modal?.row ?? null;
    const duplicate = rows.some(
      (row) =>
        row.id !== editing?.id &&
        row.income_month === body.income_month &&
        (body.worker_id
          ? row.worker_id === body.worker_id
          : !row.worker_id && row.company_id === body.company_id) &&
        row.house_grade_id === body.house_grade_id,
    );
    if (duplicate && !window.confirm("Tháng này đã có khoản thu cùng công ty hoặc công nhân và cấp nhà. Vẫn lưu?")) return false;
    if (editing) await updateLiveIncome(editing.id, body);
    else await createLiveIncome(body);
    await reload();
    return true;
  };

  return (
    <>
      <div className="grid gap-4 md:grid-cols-3">
        <KpiCard title="PHẢI THU" value={formatVND(total)} valueClassName="text-sky-600" sub={`${visible.length} khoản thu`} />
        <KpiCard title="ĐÃ THU" value={formatVND(received)} valueClassName="text-emerald-600" sub="Tiền đã nhận" />
        <KpiCard title="CÒN PHẢI THU" value={formatVND(total - received)} valueClassName="text-amber-600" sub={`Trong đó công nợ ${formatVND(debt)}`} />
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-2 rounded-xl border bg-white p-3 shadow-sm">
        <div>
          <span className="mb-1 block text-[11.5px] font-medium text-slate-500">Tháng thu</span>
          <MonthYearPicker value={month} onChange={(value) => setMonth(value || currentMonthCode())} />
        </div>
        <label className="text-[11.5px] font-medium text-slate-500">
          <span className="mb-1 block">Công ty</span>
          <select className={filterClass} value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
            <option value="">Tất cả công ty</option>
            {companyOptions.map((company) => <option key={company.id} value={company.id}>{company.short_name}</option>)}
          </select>
        </label>
        <label className="text-[11.5px] font-medium text-slate-500">
          <span className="mb-1 block">Cấp nhà</span>
          <select className={filterClass} value={gradeId} onChange={(e) => setGradeId(e.target.value)}>
            <option value="">Tất cả</option>
            {grades.map((grade) => <option key={grade.id} value={grade.id}>{grade.code}</option>)}
          </select>
        </label>
        <label className="text-[11.5px] font-medium text-slate-500">
          <span className="mb-1 block">Tình trạng</span>
          <select className={filterClass} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Tất cả</option>
            {INCOME_STATUSES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        <Button className="ml-auto bg-[#0052cc] text-white hover:bg-[#0747a6]" onClick={() => open(null)}>
          + Thêm khoản thu
        </Button>
      </div>

      <div className="mt-4">
        <QueryState loading={loading} error={error}>
          <DataTable headers={["Tháng", "Công ty", "Công nhân", "Cấp nhà", "Số tiền", "Đã thu", "Còn lại", "Tình trạng", "Ghi chú", "Thao tác"]}>
            {visible.map((row) => (
              <tr key={row.id}>
                <td className="whitespace-nowrap">{formatMonthLabel(row.income_month)}</td>
                <td><strong>{row.company?.short_name ?? "—"}</strong></td>
                <td>{row.worker?.full_name ?? "—"}</td>
                <td>{row.house_grade?.code ?? "—"}</td>
                <td className="whitespace-nowrap"><strong>{formatVND(Number(row.amount))}</strong></td>
                <td className="whitespace-nowrap text-emerald-600">{formatVND(Number(row.received_amount))}</td>
                <td className="whitespace-nowrap">{formatVND(Number(row.amount) - Number(row.received_amount))}</td>
                <td><StatusPill tone={incomeStatusTone(row.status)}>{incomeStatusLabel(row.status)}</StatusPill></td>
                <td className="max-w-[220px] truncate text-slate-500">{row.note || "—"}</td>
                <td>
                  <RowActions
                    label="Thao tác khoản thu"
                    items={[
                      ...(row.status !== "paid"
                        ? [
                            { label: "Ghi nhận đã thu đủ", onClick: () => open(row, { status: "paid" }) },
                            { label: "Ghi nhận công nợ", onClick: () => open(row, { status: "debt" }) },
                          ]
                        : []),
                      { label: "Sửa", onClick: () => open(row) },
                      ...(access.canDelete ? [{ label: "Xóa", tone: "danger" as const, onClick: () => void remove(row) }] : []),
                    ]}
                  />
                </td>
              </tr>
            ))}
            {visible.length === 0 && <EmptyRow colSpan={10} text="Chưa có khoản thu nào trong tháng này" />}
          </DataTable>
        </QueryState>
      </div>

      {modal && (
        <IncomeModal
          title={modal.row ? "Sửa khoản thu" : "Thêm khoản thu"}
          initial={modal.form}
          companies={companyOptions}
          grades={grades}
          onClose={() => setModal(null)}
          onSave={save}
        />
      )}
    </>
  );
}

function IncomeModal({
  title,
  initial,
  companies,
  grades,
  onClose,
  onSave,
}: {
  title: string;
  initial: IncomeForm;
  companies: Array<{ id: number; short_name: string }>;
  grades: Grade[];
  onClose: () => void;
  onSave: (form: IncomeForm) => Promise<boolean>;
}) {
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof IncomeForm>(key: K, value: IncomeForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setError("");
  };

  const save = async () => {
    if (!form.income_month) return setError("Chọn tháng thu.");
    if (form.payer === "company" && !form.company_id) return setError("Chọn công ty.");
    if (form.payer === "worker" && !form.worker_id) return setError("Chọn công nhân.");
    if (!digits(form.amount)) return setError("Nhập số tiền lớn hơn 0.");
    if (form.status === "debt" && digits(form.received_amount) >= digits(form.amount)) {
      return setError("Công nợ: số đã thu phải nhỏ hơn số tiền. Nếu đã thu đủ, chọn Đã thu.");
    }
    setSaving(true);
    try {
      if (await onSave(form)) onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Lưu khoản thu thất bại.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      closeOnBackdrop={false}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Hủy</Button>
          <Button className="bg-[#0052cc] text-white hover:bg-[#0747a6]" onClick={() => void save()} disabled={saving}>
            {saving ? "Đang lưu..." : "Lưu"}
          </Button>
        </>
      }
    >
      {error && <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-[12.5px] text-rose-700">{error}</p>}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Tháng thu *">
          <MonthYearPicker value={form.income_month} onChange={(value) => set("income_month", value)} />
        </Field>
        <div>
          <div role="tablist" className="mb-1 inline-flex gap-0.5 rounded-md border bg-slate-50 p-0.5">
            {([["company", "Công ty"], ["worker", "Công nhân"]] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={form.payer === value}
                onClick={() => set("payer", value)}
                className={`rounded px-2.5 py-0.5 text-[11.5px] font-semibold leading-4 transition ${form.payer === value ? "bg-[#0052cc] text-white" : "text-slate-600 hover:bg-white"}`}
              >
                {label}
              </button>
            ))}
          </div>
          {form.payer === "company" ? (
            <select aria-label="Công ty" className={inputClass} value={form.company_id} onChange={(e) => set("company_id", e.target.value)}>
              <option value="">Chọn công ty</option>
              {companies.map((company) => <option key={company.id} value={company.id}>{company.short_name}</option>)}
            </select>
          ) : (
            <SearchableWorkerSelect
              value={form.worker_id}
              onChange={(id) => set("worker_id", id)}
              remote
              placeholder="Chọn công nhân"
              showAvatar={false}
            />
          )}
        </div>
        <Field label="Cấp nhà">
          <select className={inputClass} value={form.house_grade_id} onChange={(e) => set("house_grade_id", e.target.value)}>
            <option value="">Chưa chọn</option>
            {grades.map((grade) => <option key={grade.id} value={grade.id}>{grade.code}</option>)}
          </select>
        </Field>
        <Field label="Số tiền *">
          <input className={inputClass} inputMode="numeric" value={form.amount} onChange={(e) => set("amount", e.target.value)} placeholder="VD: 16407000" />
        </Field>
        <Field label="Tình trạng *">
          <select className={inputClass} value={form.status} onChange={(e) => set("status", e.target.value as IncomeStatus)}>
            {INCOME_STATUSES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </Field>
        {form.status === "debt" && (
          <Field label="Đã thu được">
            <input className={inputClass} inputMode="numeric" value={form.received_amount} onChange={(e) => set("received_amount", e.target.value)} placeholder="0" />
          </Field>
        )}
        <div className="col-span-2">
          <Field label="Ghi chú">
            <input className={inputClass} value={form.note} onChange={(e) => set("note", e.target.value)} placeholder="Ghi chú thêm" />
          </Field>
        </div>
      </div>
    </Modal>
  );
}
