export function employmentOverlapsPeriod(start: string, end: string | null, from: string, to: string): boolean {
  return start <= to && (end === null || end >= from);
}

/** Đợt đã nghỉ trong kỳ chỉ giữ trên bảng khi kỳ đó có ngày công. */
export function showEmploymentOnTimesheet(start: string, end: string | null, from: string, to: string, worked: boolean): boolean {
  if (worked) return true;
  return employmentOverlapsPeriod(start, end, from, to) && (end === null || end > to);
}

/** Kỳ lương bắt đầu ngày 26 tháng trước, kết thúc ngày 25 tháng chọn. */
export function timesheetPeriod(month: string): string[] | null {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const [year, m] = month.split("-").map(Number);
  if (year < 1900 || year > 9998) return null;
  const start = Date.UTC(year, m - 2, 26), end = Date.UTC(year, m - 1, 25);
  const days: string[] = [];
  for (let t = start; t <= end; t += 86400000) days.push(new Date(t).toISOString().slice(0, 10));
  return days;
}
