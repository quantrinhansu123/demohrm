export function employmentOverlapsPeriod(start: string, end: string | null, from: string, to: string): boolean {
  return start <= to && (end === null || end >= from);
}

/** Show overlapping employment periods even when no work entry has been saved. */
export function showEmploymentOnTimesheet(start: string, end: string | null, from: string, to: string, worked: boolean): boolean {
  return worked || employmentOverlapsPeriod(start, end, from, to);
}

/**
 * Chọn đợt làm việc (cùng công ty, mới nhất trước) ứng với ngày trên hồ sơ.
 * Hồ sơ chưa nghỉ việc ưu tiên đợt đang mở: mở lại một đợt đã kết thúc khi còn đợt khác đang mở
 * sẽ vi phạm worker_employment_one_open_company.
 */
export function pickProfilePeriod<T extends { start_date: string; end_date: string | null }>(
  periods: T[], start: string, resign: string | null,
): T | undefined {
  const sameStart = periods.filter((period) => period.start_date === start);
  const open = periods.find((period) => period.end_date === null);
  return sameStart.find((period) => period.end_date === resign)
    ?? (resign === null ? open : undefined)
    ?? sameStart[0]
    ?? open
    ?? (periods[0]?.start_date > start ? periods[0] : undefined);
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
