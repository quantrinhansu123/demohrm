import { expect, test } from "@playwright/test";
import ExcelJS from "exceljs";
import { signIn, shot, waitWorkspace } from "./helpers";

test("nhập công theo công ty, ngày và người lao động", async ({ page }, testInfo) => {
  const worker = { id: 731, code: "NL-731", full_name: "Nguyễn Minh Hòa", company: "Toyotaki",
    status: "working", employment_type: "official", recruited_by: "Đỗ Hoài Sơn" };
  const entries = new Map<string, Record<string, unknown>>();
  let workerLoads = 0;
  let timesheetLoads = 0;
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path.endsWith("/staff-kpi/sales")) return route.fulfill({ json: { sales: [] } });
    if (path.endsWith("/staff-kpi")) return route.fulfill({ json: { staff: [], entries: [] } });
    if (path.endsWith("/manual-timesheets/board")) {
      timesheetLoads++;
      const candidates = [
        { id: 731, workerId: 731, name: worker.full_name, company: worker.company, recruiter: worker.recruited_by, status: "working", employmentType: "official", startDate: "2026-11-01", endDate: null, lockStart: true, lockEnd: true },
        { id: 732, workerId: 732, name: "Trần Minh An", company: "Công ty B", recruiter: "", status: "blacklisted", employmentType: "seasonal", startDate: "2026-11-26", endDate: "2026-12-02", lockStart: true, lockEnd: true },
      ];
      const company = url.searchParams.get("company");
      const workers = company ? candidates.filter((item) => item.company === company) : candidates;
      const rows = [...entries.values()].filter((entry) => workers.some((item) => item.id === entry.period_id))
        .map((entry) => ({ ...entry, hours: entry.absent ? null : entry.hours }));
      return route.fulfill({ json: { workers, rows } });
    }
    if (path.endsWith("/manual-timesheets/export")) {
      expect(url.searchParams.get("month")).toBe("2026-12");
      const workbook = new ExcelJS.Workbook();
      workbook.addWorksheet("Toyotaki").addRow(["STT", "HỌ VÀ TÊN", "SALE", 26]);
      const buffer = await workbook.xlsx.writeBuffer();
      return route.fulfill({ body: Buffer.from(buffer as unknown as Uint8Array), headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="bang-cong-2026-12.xlsx"',
      } });
    }
    if (path.endsWith("/workers")) {
      workerLoads++;
      const status = url.searchParams.get("status");
      const candidates = status === "working" ? [worker] : status === "blacklisted"
        ? [{ ...worker, id: 732, code: "NL-732", full_name: "Trần Minh An", company: "Công ty B", status: "blacklisted" }] : [];
      const company = url.searchParams.get("company");
      const rows = company ? candidates.filter((item) => item.company === company) : candidates;
      return route.fulfill({ json: { rows, total: rows.length } });
    }
    if (path.endsWith("/manual-timesheets")) {
      if (route.request().method() === "POST") {
        const body = route.request().postDataJSON() as { entries: Array<Record<string, unknown>> };
        for (const entry of body.entries) entries.set(`${entry.period_id}:${entry.work_date}`, entry);
        return route.fulfill({ json: { ok: true } });
      }
      timesheetLoads++;
      return route.fulfill({ json: { rows: [...entries.values()].map((e) => ({
        ...e, hours: e.absent ? null : e.hours,
      })) } });
    }
    if (path.endsWith("/companies")) return route.fulfill({ json: [{ id: 1, short_name: "Toyotaki" }, { id: 2, short_name: "Công ty B" }] });
    return route.fulfill({ json: [] });
  });
  await signIn(page, "admin");
  await page.goto("/");
  await waitWorkspace(page);
  await page.getByRole("button", { name: "Bảng công", exact: true }).click();
  await page.getByRole("button", { name: "Nhập công theo công ty" }).click();
  await page.getByRole("button", { name: "Tháng và năm" }).click();
  const monthDialog = page.getByRole("dialog", { name: "Chọn tháng và năm" });
  const yearLabel = monthDialog.getByLabel("Năm đang chọn");
  let year = Number(await yearLabel.textContent());
  for (let attempts = 0; year !== 2026 && attempts < 20; attempts++) {
    await monthDialog.getByRole("button", { name: year < 2026 ? "Năm sau" : "Năm trước" }).click();
    year = Number(await yearLabel.textContent());
  }
  expect(year).toBe(2026);
  await monthDialog.getByRole("button", { name: "Tháng 12, 2026" }).click();
  await expect(page.getByText("Kỳ 26/11/2026 – 25/12/2026")).toBeVisible();
  await expect(page.getByText("Toyotaki · 1 người")).toBeVisible();
  await expect(page.getByText("Công ty B · 1 người")).toBeVisible();
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Xuất Excel" }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe("bang-cong-2026-12.xlsx");
  expect(await download.failure()).toBeNull();
  await shot(page, testInfo, "nhap-cong-bo-loc");
  const cachedLoads = timesheetLoads;
  await page.getByRole("button", { name: "Chọn công ty" }).click();
  await page.getByRole("combobox", { name: "Tìm công ty" }).fill("cong ty b");
  await page.getByRole("option", { name: "Công ty B" }).click();
  await expect(page.getByText("Công ty B · 1 người")).toBeVisible();
  await expect(page.getByText("Toyotaki · 1 người")).toHaveCount(0);
  await page.getByRole("button", { name: "Chọn công ty" }).click();
  await page.getByRole("option", { name: "Tất cả công ty" }).click();
  await expect(page.getByText("Toyotaki · 1 người")).toBeVisible();
  await expect(page.getByText("Công ty B · 1 người")).toBeVisible();
  expect(timesheetLoads).toBe(cachedLoads);
  await page.getByRole("button", { name: "KPI nhân viên" }).click();
  await expect(page.getByRole("heading", { name: "KPI nhân viên" })).toBeVisible();
  await page.getByRole("button", { name: "Nhập công theo công ty" }).click();
  await expect(page.getByText("Toyotaki · 1 người")).toBeVisible();
  expect(timesheetLoads).toBe(cachedLoads);
  const blacklistCell = page.getByRole("cell").filter({ hasText: "Trần Minh An" });
  await expect(blacklistCell).toHaveClass(/bg-slate-200/);
  await expect(blacklistCell.getByText("Blacklist", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sửa công Trần Minh An" }).click();
  const lockedDialog = page.getByRole("dialog");
  await expect(lockedDialog.getByLabel("Giờ Trần Minh An 2026-11-26")).toBeEnabled();
  await expect(lockedDialog.getByText("Nghỉ việc · Không thể sửa")).toHaveCount(0);
  await expect(lockedDialog.getByLabel("Giờ Trần Minh An 2026-12-02")).toBeEnabled();
  await expect(lockedDialog.getByLabel("Giờ Trần Minh An 2026-12-25")).toBeEnabled();
  await lockedDialog.getByRole("button", { name: "Hủy" }).click();
  const scrollStyle = await page.locator(".timesheet-table-scroll").first().evaluate((element) => ({
    thumb: getComputedStyle(element, "::-webkit-scrollbar-thumb").backgroundColor,
    pageScrollbar: getComputedStyle(document.querySelector(".timesheet-page-scroll")!).scrollbarWidth,
  }));
  expect(scrollStyle.thumb).toBe("rgb(169, 201, 242)");
  expect(scrollStyle.pageScrollbar).toBe("none");
  const initialLoads = { workerLoads, timesheetLoads };
  await expect(page.locator("details").first()).toHaveAttribute("open", "");
  await page.getByRole("button", { name: "Sửa công Nguyễn Minh Hòa" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Nguyễn Minh Hòa");
  await dialog.getByLabel("Giờ Nguyễn Minh Hòa 2026-11-26").fill("8.5");
  await dialog.getByRole("radiogroup", { name: "Ca Nguyễn Minh Hòa 2026-11-26" }).getByRole("radio", { name: "Đ", exact: true }).check();
  await shot(page, testInfo, "nhap-cong-radio-checkbox");
  await dialog.getByRole("button", { name: "Lưu công" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("8.5Đ", { exact: true })).toBeVisible();
  const workerRow = page.getByRole("row").filter({ hasText: "Nguyễn Minh Hòa" });
  await expect(workerRow.getByRole("cell").nth(2)).toHaveText("1");
  await expect(workerRow.getByRole("cell").nth(3)).toHaveText("0");
  await page.locator("details").filter({ hasText: "Toyotaki · 1 người" }).getByRole("button", { name: "26", exact: true }).click();
  await expect(dialog).toContainText("26/11/2026");
  await dialog.getByLabel("Nghỉ làm").check();
  await dialog.getByRole("button", { name: "Lưu công" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("X", { exact: true })).toBeVisible();
  await expect(workerRow.getByRole("cell").nth(2)).toHaveText("0");
  await expect(workerRow.getByRole("cell").nth(3)).toHaveText("1");
  expect({ workerLoads, timesheetLoads }).toEqual(initialLoads);
  await shot(page, testInfo, "nhap-cong-theo-cong-ty");
  await page.setViewportSize({ width: 375, height: 812 });
  const monthBox = await page.getByRole("button", { name: "Tháng và năm" }).boundingBox();
  const companyBox = await page.getByRole("button", { name: "Chọn công ty" }).boundingBox();
  expect(monthBox?.y).toBe(companyBox?.y);
  expect((companyBox?.x ?? 0)).toBeGreaterThan((monthBox?.x ?? 0));
  await shot(page, testInfo, "nhap-cong-bo-loc-di-dong");
  await page.getByRole("button", { name: "Sửa công Nguyễn Minh Hòa" }).click();
  await expect(dialog).toBeVisible();
  const modalBox = await dialog.locator(".timesheet-scroll").boundingBox();
  expect(modalBox?.width).toBeLessThanOrEqual(375);
  await shot(page, testInfo, "nhap-cong-di-dong");
});


test("ban giám đốc quản lý nghỉ việc và giới hạn bỏ KPI", async ({ page }, testInfo) => {
  await page.clock.install({ time: new Date("2026-12-16T03:00:00Z") });
  const workers = [1, 2].map((id) => ({ id, workerId: id, name: `NLĐ kiểm thử ${id}`, company: "AMO", recruiter: "Sale", recruiterId: 20,
    status: "working", employmentType: "probation", startDate: "2026-12-01", endDate: null, lockStart: false, lockEnd: false }));
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/companies")) return route.fulfill({ json: [{ id: 7, short_name: "AMO" }] });
    if (path.endsWith("/manual-timesheets/board")) return route.fulfill({ json: { workers, rows: Array.from({ length: 5 }, (_, i) => ({ period_id: 1, work_date: `2026-12-0${i + 1}`, hours: 8, shift_type: "day", absent: false })) } });
    if (path.includes("/manual-timesheets/periods/")) {
      const body = route.request().postDataJSON();
      return route.fulfill({ json: { endDate: null, kpiExcluded: body.action === "exclude_kpi" } });
    }
    return route.fulfill({ json: [] });
  });
  await signIn(page, "director");
  await page.goto("/");
  await waitWorkspace(page);
  await page.getByRole("button", { name: "Bảng công", exact: true }).click();
  await page.getByRole("button", { name: "Nhập công theo công ty" }).click();
  const fiveDays = page.getByRole("row").filter({ hasText: "NLĐ kiểm thử 1" });
  const noDays = page.getByRole("row").filter({ hasText: "NLĐ kiểm thử 2" });
  await expect(fiveDays.getByRole("button", { name: "Không tính KPI", exact: true })).toBeDisabled();
  await expect(noDays.getByRole("button", { name: "Không tính KPI", exact: true })).toBeEnabled();
  const response = page.waitForResponse((r) => r.url().includes("/manual-timesheets/periods/2") && r.request().method() === "POST");
  await noDays.getByRole("button", { name: "Không tính KPI", exact: true }).click();
  await response;
  await expect(noDays.getByRole("button", { name: "Tính lại KPI", exact: true })).toBeVisible();
  await expect(noDays.getByRole("button", { name: "Đã nghỉ", exact: true })).toBeVisible();
  await shot(page, testInfo, "nhap-cong-quan-ly-kpi");
});


test("NLĐ đã nghỉ 29/11 chưa có công vẫn nhập được từ 26/11 đến 29/11", async ({ page }, testInfo) => {
  await page.clock.install({ time: new Date("2026-12-16T03:00:00Z") });
  let saved: Array<{ period_id: number; work_date: string; hours: number }> = [];
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/companies")) return route.fulfill({ json: [{ id: 7, short_name: "AMO" }] });
    if (path.endsWith("/manual-timesheets/board")) return route.fulfill({ json: { workers: [{ id: 901, workerId: 901,
      name: "NLĐ vào 21-11 nghỉ 29-11", company: "AMO", recruiter: "Sale", recruiterId: 20, status: "resigned",
      employmentType: "seasonal", startDate: "2026-11-21", endDate: "2026-11-29", lockStart: false, lockEnd: true }], rows: [] } });
    if (path.endsWith("/manual-timesheets") && route.request().method() === "POST") {
      saved = route.request().postDataJSON().entries;
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: [] });
  });
  await signIn(page, "admin");
  await page.goto("/");
  await waitWorkspace(page);
  await page.getByRole("button", { name: "Bảng công", exact: true }).click();
  await page.getByRole("button", { name: "Nhập công theo công ty" }).click();
  const row = page.getByRole("row").filter({ hasText: "NLĐ vào 21-11 nghỉ 29-11" });
  await expect(row).toBeVisible();
  await page.getByRole("button", { name: "Sửa công NLĐ vào 21-11 nghỉ 29-11" }).click();
  const dialog = page.getByRole("dialog");
  for (const day of [26, 27, 28, 29]) await dialog.getByLabel(`Giờ NLĐ vào 21-11 nghỉ 29-11 2026-11-${day}`).fill("8");
  const response = page.waitForResponse((r) => r.url().endsWith("/manual-timesheets") && r.request().method() === "POST");
  await dialog.getByRole("button", { name: "Lưu công", exact: true }).click();
  await response;
  await expect(dialog).toBeHidden();
  expect(saved.map((e) => e.work_date)).toEqual(["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"]);
  expect(saved.every((e) => e.hours === 8)).toBe(true);
  await expect(row.getByRole("cell", { name: "8N", exact: true })).toHaveCount(4);
  await shot(page, testInfo, "nhap-cong-nld-nghi-29-11");
});
