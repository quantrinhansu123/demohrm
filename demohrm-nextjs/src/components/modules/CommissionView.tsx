"use client";

import { Fragment, useEffect, useState } from "react";
import { ApiError } from "@/lib/api";
import { currentMonthCode, formatMonthLabel } from "@/lib/advance-months";
import { fetchCommissionSummary } from "@/lib/live";
import type { CommissionSummary, SummaryExpense } from "@/lib/commission-summary";
import { incomeStatusLabel, incomeStatusTone } from "@/lib/income";
import { formatCashbookDate } from "@/lib/cashbook";
import { formatVND } from "@/lib/format";
import { ModuleHeader } from "@/components/modules/ModuleHeader";
import { KpiCard } from "@/components/ui/kpi-card";
import { DataTable, EmptyRow } from "@/components/ui/data-table";
import { StatusPill } from "@/components/ui/badge";
import { QueryState } from "@/components/ui/query-state";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { MonthYearPicker } from "@/components/ui/month-year-picker";

type Detail = { title: string; expenses: SummaryExpense[] };

const money = (value: number) => (
  <strong className={value < 0 ? "text-rose-600" : "text-violet-700"}>{formatVND(value)}</strong>
);

export function CommissionView() {
  const [month, setMonth] = useState(currentMonthCode());
  const [data, setData] = useState<CommissionSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);

  useEffect(() => {
    let alive = true;
    fetchCommissionSummary(month)
      .then((summary) => {
        if (!alive) return;
        setData(summary);
        setError("");
      })
      .catch((e: unknown) => {
        if (alive) setError(e instanceof ApiError ? e.message : "Không tải được hoa hồng.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [month]);

  const changeMonth = (value: string) => {
    const next = value || currentMonthCode();
    if (next === month) return;
    setLoading(true);
    setData(null);
    setMonth(next);
  };

  const spentButton = (title: string, total: number, expenses: SummaryExpense[]) =>
    expenses.length === 0 ? (
      formatVND(total)
    ) : (
      <button type="button" className="font-semibold text-rose-600 underline-offset-2 hover:underline" onClick={() => setDetail({ title, expenses })}>
        {formatVND(total)}
      </button>
    );

  const totals = data?.totals;

  return (
    <section className="flex h-full flex-col">
      <ModuleHeader title="Hoa hồng dự kiến" sub="Mục thu − (mục chi + chi văn phòng) · tính theo tháng chi trên phiếu" />
      <div className="page-body">
        <div className="mb-4">
          <span className="mb-1 block text-[11.5px] font-medium text-slate-500">Tháng</span>
          <MonthYearPicker value={month} onChange={changeMonth} />
        </div>
        <QueryState loading={loading} error={error}>
          <div className="grid gap-4 md:grid-cols-4">
            <KpiCard title="PHẢI THU" value={formatVND(totals?.amount ?? 0)} valueClassName="text-sky-600" sub={`Đã thu ${formatVND(totals?.received ?? 0)}`} />
            <KpiCard title="ĐÃ CHI" value={formatVND(totals?.spent ?? 0)} valueClassName="text-rose-600" sub="Chi theo công ty" />
            <KpiCard title="CHI VĂN PHÒNG" value={formatVND(totals?.office ?? 0)} valueClassName="text-amber-600" sub="Trừ vào tổng tháng" />
            <KpiCard title="HOA HỒNG DỰ KIẾN" value={formatVND(totals?.commission ?? 0)} valueClassName={(totals?.commission ?? 0) < 0 ? "text-rose-600" : "text-violet-700"} sub={`Tháng ${formatMonthLabel(month)}`} />
          </div>

          <div className="mt-4">
            <DataTable headers={["Công ty", "Cấp nhà", "Số tiền", "Tình trạng", "Đã chi", "Hoa hồng dự kiến"]}>
              {(data?.rows ?? []).map((row) => {
                const many = row.grades.length > 1;
                return (
                  <Fragment key={row.company_id}>
                    <tr>
                      <td><strong>{row.company_name}</strong></td>
                      <td>{many ? `${row.grades.length} cấp nhà` : (row.grades[0]?.house_grade ?? "—")}</td>
                      <td className="whitespace-nowrap">{formatVND(row.amount)}</td>
                      <td>
                        {row.status
                          ? <StatusPill tone={incomeStatusTone(row.status)}>{incomeStatusLabel(row.status)}</StatusPill>
                          : <span className="text-slate-400">Chưa nhập thu</span>}
                      </td>
                      <td className="whitespace-nowrap">{spentButton(`Đã chi · ${row.company_name}`, row.spent, row.expenses)}</td>
                      <td className="whitespace-nowrap">{money(row.commission)}</td>
                    </tr>
                    {many && row.grades.map((grade) => (
                      <tr key={grade.house_grade ?? ""} className="bg-slate-50 text-slate-600">
                        <td className="pl-8">↳</td>
                        <td>{grade.house_grade ?? "—"}</td>
                        <td className="whitespace-nowrap">{formatVND(grade.amount)}</td>
                        <td><StatusPill tone={incomeStatusTone(grade.status)}>{incomeStatusLabel(grade.status)}</StatusPill></td>
                        <td />
                        <td />
                      </tr>
                    ))}
                  </Fragment>
                );
              })}
              {data && data.rows.length === 0 && <EmptyRow colSpan={6} text="Tháng này chưa có khoản thu hay khoản chi theo công ty" />}
              {data && (
                <>
                  {data.unassignedIncome.amount > 0 && (
                    <tr>
                      <td colSpan={2}>Thu chưa gắn công ty</td>
                      <td className="whitespace-nowrap">{formatVND(data.unassignedIncome.amount)}</td>
                      <td colSpan={2} />
                      <td className="whitespace-nowrap">{money(data.unassignedIncome.amount)}</td>
                    </tr>
                  )}
                  <tr>
                    <td colSpan={4}>Chi chưa gắn công ty</td>
                    <td className="whitespace-nowrap">{spentButton("Chi chưa gắn công ty", data.unassigned.total, data.unassigned.expenses)}</td>
                    <td className="whitespace-nowrap">{money(-data.unassigned.total)}</td>
                  </tr>
                  <tr>
                    <td colSpan={4}>Chi văn phòng</td>
                    <td className="whitespace-nowrap">{spentButton("Chi văn phòng", data.office.total, data.office.expenses)}</td>
                    <td className="whitespace-nowrap">{money(-data.office.total)}</td>
                  </tr>
                  <tr className="bg-slate-50 font-semibold">
                    <td colSpan={2}>TỔNG HOA HỒNG</td>
                    <td className="whitespace-nowrap">{formatVND(data.totals.amount)}</td>
                    <td />
                    <td className="whitespace-nowrap">{formatVND(data.totals.spent + data.totals.office)}</td>
                    <td className="whitespace-nowrap">{money(data.totals.commission)}</td>
                  </tr>
                </>
              )}
            </DataTable>
          </div>
        </QueryState>
      </div>

      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail?.title ?? ""}
        wide
        footer={<Button variant="outline" onClick={() => setDetail(null)}>Đóng</Button>}
      >
        <DataTable headers={["Ngày chi", "Nội dung", "Công ty ghi trên phiếu", "Số tiền"]}>
          {(detail?.expenses ?? []).map((expense) => (
            <tr key={expense.id}>
              <td className="whitespace-nowrap">{formatCashbookDate(expense.entry_date)}</td>
              <td>{expense.content}</td>
              <td>{expense.company_name || "—"}</td>
              <td className="whitespace-nowrap">{formatVND(Number(expense.amount))}</td>
            </tr>
          ))}
        </DataTable>
      </Modal>
    </section>
  );
}
