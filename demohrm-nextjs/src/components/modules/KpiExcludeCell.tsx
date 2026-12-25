type Props = {
  name: string;
  excluded: boolean;
  /** NLĐ có nhiều đợt và chỉ một phần bị tích. */
  mixed?: boolean;
  disabled?: boolean;
  title?: string;
  onChange: (excluded: boolean) => void;
};

/** Ô "Không tính KPI", dùng chung cho bảng nhập công và cửa sổ chi tiết KPI. */
export function KpiExcludeCell({ name, excluded, mixed = false, disabled = false, title, onChange }: Props) {
  return <td className={`border px-3 py-2 ${excluded ? "bg-slate-600 text-white" : ""}`}>
    <label className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium">
      <input type="checkbox" aria-label={`Không tính KPI ${name}`} checked={excluded} disabled={disabled}
        ref={(el) => { if (el) el.indeterminate = mixed; }}
        className={`h-4 w-4 cursor-pointer rounded disabled:cursor-not-allowed ${excluded ? "accent-white" : "accent-[#0052cc]"}`}
        title={title ?? (excluded ? "Đang không tính KPI. Bỏ tích để tính lại" : "Tích để không tính KPI cho đợt làm việc này")}
        onChange={(e) => onChange(e.target.checked)} />
      {excluded ? "Không tính" : mixed && "Một phần"}
    </label>
  </td>;
}
