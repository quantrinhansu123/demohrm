export const INCOME_STATUSES = [
  { value: "paid", label: "Đã thu" },
  { value: "unpaid", label: "Chưa thu" },
  { value: "debt", label: "Công nợ" },
] as const;

export type IncomeStatus = (typeof INCOME_STATUSES)[number]["value"];

export function incomeStatusLabel(status: string): string {
  return INCOME_STATUSES.find((item) => item.value === status)?.label ?? status;
}

export function incomeStatusTone(status: string): "success" | "neutral" | "warning" {
  return status === "paid" ? "success" : status === "debt" ? "warning" : "neutral";
}
