import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { sessionFor, signIn, waitWorkspace } from "./helpers";
import type { Role } from "./helpers";

type Post = { action?: string; employmentType?: string; entries?: Array<Record<string, unknown>> };

/** Mở tab nhập công với API giả lập. Thao tác KPI / loại lao động chỉ trả lời khi gọi release(). */
async function openManual(page: Page, options: { fail?: boolean; workedDays?: number; role?: Role } = {}) {
  const posts: Post[] = [];
  const waiting: Array<() => void> = [];
  await page.clock.setFixedTime(new Date("2026-12-16T03:00:00Z"));
  const workers = ["AMO", "BX", "CX", "DX"].map((company, i) => ({ id: i + 1, workerId: i + 1, name: `NLĐ thử ${i + 1}`, company, recruiter: "Sale",
    recruiterId: 20, status: "working", employmentType: "seasonal", startDate: "2026-12-01", endDate: null, lockStart: false, lockEnd: false, kpiExcluded: false }));
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/manual-timesheets/board")) return route.fulfill({ json: { workers, rows: Array.from({ length: options.workedDays ?? 1 }, (_, i) => (
      { period_id: 1, work_date: `2026-12-0${i + 1}`, hours: 8, shift_type: "day", absent: false })) } });
    if (path.includes("/manual-timesheets/periods/")) {
      const body = route.request().postDataJSON() as Post;
      posts.push(body);
      await new Promise<void>((resolve) => waiting.push(resolve));
      if (options.fail) return route.fulfill({ status: 500, json: { message: "Lỗi giả lập" } });
      return route.fulfill({ json: { endDate: null, kpiExcluded: body.action === "exclude_kpi" } });
    }
    if (path.endsWith("/manual-timesheets")) {
      posts.push(route.request().postDataJSON() as Post);
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: [] });
  });
  await signIn(page, options.role ?? "director");
  await page.goto("/");
  await waitWorkspace(page);
  await page.getByRole("button", { name: "Bảng công", exact: true }).click();
  await page.getByRole("button", { name: "Nhập công theo công ty" }).click();
  await expect(page.locator("details")).toHaveCount(4);
  const release = async () => {
    await expect.poll(() => waiting.length).toBeGreaterThan(0);
    waiting.shift()?.();
  };
  return { posts, release, box: page.getByLabel("Không tính KPI NLĐ thử 2"), type: page.getByLabel("Loại lao động NLĐ thử 2") };
}

test("bỏ KPI và đổi loại lao động hiện ngay, bấm nhiều lần chỉ gửi lựa chọn cuối", async ({ page }) => {
  const { posts, release, box, type } = await openManual(page);
  await box.click();
  await expect(box).toBeChecked();
  await expect(box).toBeEnabled();
  await type.selectOption("official");
  await type.selectOption("probation");
  await expect(type).toHaveValue("probation");
  expect(posts.map((p) => p.action)).toEqual(["exclude_kpi"]);
  await release();
  await release();
  await expect.poll(() => posts.map((p) => p.employmentType ?? p.action)).toEqual(["exclude_kpi", "probation"]);
  await expect(box).toBeChecked();
  await expect(type).toHaveValue("probation");
});

test("lưu lỗi thì trả lại lựa chọn cũ và vẫn giữ bảng công", async ({ page }) => {
  const { release, box, type } = await openManual(page, { fail: true });
  await type.selectOption("official");
  await expect(type).toHaveValue("official");
  await release();
  await expect(page.getByText("Lỗi giả lập")).toBeVisible();
  await expect(type).toHaveValue("seasonal");
  await expect(box).toBeVisible();
});

test("sửa công, nhập nghỉ theo ngày và xóa bảng công tháng cập nhật đúng dòng", async ({ page }) => {
  const { posts } = await openManual(page);
  const row = page.getByRole("row").filter({ hasText: "NLĐ thử 1" });
  const dialog = page.getByRole("dialog");
  await expect(row.getByRole("cell", { name: "8N", exact: true })).toHaveCount(1);
  await page.getByRole("button", { name: "Thao tác NLĐ thử 1" }).click();
  await page.getByRole("button", { name: "Sửa công", exact: true }).click();
  await expect(dialog.getByLabel("Giờ NLĐ thử 1 2026-12-01")).toHaveValue("8");
  await dialog.getByLabel("Giờ NLĐ thử 1 2026-12-02").fill("7.5");
  await dialog.getByRole("button", { name: "Lưu công" }).click();
  await expect(row.getByRole("cell", { name: "7.5N", exact: true })).toBeVisible();
  await expect(row.getByRole("cell", { name: "8N", exact: true })).toBeVisible();
  await page.locator("details").filter({ hasText: "AMO" }).getByRole("button", { name: "3", exact: true }).click();
  await dialog.getByLabel("Nghỉ làm NLĐ thử 1 2026-12-03").check();
  await dialog.getByRole("button", { name: "Lưu công" }).click();
  await expect(row.getByRole("cell", { name: "X", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Thao tác NLĐ thử 1" }).click();
  await page.getByRole("button", { name: "Xóa bảng công tháng" }).click();
  await dialog.getByRole("button", { name: "Xác nhận xóa" }).click();
  await expect(row.getByRole("cell", { name: /^(8N|7\.5N|X)$/ })).toHaveCount(0);
  expect(posts.at(-1)?.entries?.map((e) => e.work_date)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
});

test("ô không tính KPI chuyển xám đậm, bỏ tích rồi tích lại được", async ({ page }) => {
  const { release, box } = await openManual(page);
  const cell = page.getByRole("cell").filter({ has: box });
  for (const excluded of [true, false, true]) {
    await box.click();
    await release();
    await expect(box).toBeChecked({ checked: excluded });
    await expect(cell).toHaveText(excluded ? "Không tính" : "");
    if (excluded) await expect(cell).toHaveClass(/bg-slate-600/);
    else await expect(cell).not.toHaveClass(/bg-slate-600/);
  }
});

test("NLĐ từ 5 công trở lên vẫn tích, bỏ tích và tích lại được Không tính KPI", async ({ page }) => {
  const { posts, release } = await openManual(page, { workedDays: 6 });
  const box = page.getByLabel("Không tính KPI NLĐ thử 1");
  await expect(page.getByRole("row").filter({ hasText: "NLĐ thử 1" }).getByRole("cell", { name: "8N", exact: true })).toHaveCount(6);
  for (const excluded of [true, false, true]) {
    await expect(box).toBeEnabled();
    await box.click();
    await release();
    await expect(box).toBeChecked({ checked: excluded });
  }
  await expect.poll(() => posts.map((p) => p.action)).toEqual(["exclude_kpi", "include_kpi", "exclude_kpi"]);
});

test("bảng KPI nhân viên có dòng tổng của các dòng đang hiện", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-16T03:00:00Z"));
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/staff-kpi/sales")) return route.fulfill({ json: { sales: [
      { staffId: 1, value: 1200, officialKpi: 2 }, { staffId: 2, value: 34, officialKpi: 1 }, { staffId: 3, value: 500, officialKpi: 9 }] } });
    if (path.endsWith("/staff-kpi")) return route.fulfill({ json: { entries: [{ staff_id: 1 }, { staff_id: 2 }], excluded: [] } });
    if (path.endsWith("/staff")) return route.fulfill({ json: [1, 2, 3].map((id) => ({ id, code: `NV-T0${id}`, full_name: `Nhân viên thử ${id}`, title: "Sale", status: "active" })) });
    return route.fulfill({ json: [] });
  });
  await signIn(page, "director");
  await page.goto("/");
  await waitWorkspace(page);
  await page.getByRole("button", { name: "Bảng công", exact: true }).click();
  await page.getByRole("button", { name: "KPI nhân viên" }).click();
  await expect(page.locator("tfoot td")).toHaveText(["Tổng", "1.234", "3", ""]);
});

/** Mở cửa sổ chi tiết KPI với API giả lập: A một đợt, B hai đợt mới tích một, C đang bị tích. */
async function openKpiDetails(page: Page, role: Role, failOn?: string) {
  const excluded = new Map([[1, false], [2, true], [3, false], [4, true]]);
  const days = new Map([[1, 6], [2, 2], [3, 3], [4, 4]]);
  const posts: string[] = [];
  await page.clock.setFixedTime(new Date("2026-12-16T03:00:00Z"));
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const value = () => [...days].reduce((sum, [id, count]) => sum + (excluded.get(id) ? 0 : count), 0);
    if (path.includes("/manual-timesheets/periods/")) {
      const id = Number(path.split("/").at(-1));
      const { action } = route.request().postDataJSON() as Post;
      posts.push(`${id}:${action}`);
      if (`${id}:${action}` === failOn) return route.fulfill({ status: 400, json: { message: "Lỗi giả lập" } });
      excluded.set(id, action === "exclude_kpi");
      return route.fulfill({ json: { endDate: null, kpiExcluded: excluded.get(id) } });
    }
    if (path.endsWith("/staff-kpi/sales/details")) {
      const worker = (workerId: number, name: string, ids: number[]) => ({ workerId, name, company: "AMO", houseGrade: "A1", offDays: 0,
        workDays: ids.reduce((sum, id) => sum + (days.get(id) ?? 0), 0),
        periods: ids.map((id) => ({ id, employmentType: "seasonal", days: days.get(id), workerHasDays: true, excluded: excluded.get(id) })) });
      return route.fulfill({ json: { workers: [worker(1, "NLĐ A", [1]), worker(2, "NLĐ B", [2, 3]), worker(3, "NLĐ C", [4])] } });
    }
    if (path.endsWith("/staff-kpi/sales")) return route.fulfill({ json: { sales: [{ staffId: 1, value: value(), officialKpi: 0 }] } });
    if (path.endsWith("/staff-kpi")) return route.fulfill({ json: { entries: [{ staff_id: 1 }], excluded: [] } });
    if (path.endsWith("/staff")) return route.fulfill({ json: [{ id: 1, code: "NV-T01", full_name: "Nhân viên thử", title: "Sale", status: "active" }] });
    return route.fulfill({ json: [] });
  });
  await signIn(page, role);
  await page.goto("/");
  await waitWorkspace(page);
  await page.getByRole("button", { name: "Bảng công", exact: true }).click();
  await page.getByRole("button", { name: "KPI nhân viên" }).click();
  await page.getByRole("button", { name: "Nhân viên thử", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const kpiColumn = page.locator("section table").first().locator("tbody td").nth(4);
  return { posts, dialog, box: (name: string) => dialog.getByLabel(`Không tính KPI ${name}`), total: dialog.locator("tfoot td").last(), kpiColumn };
}

test("cửa sổ chi tiết KPI tích và bỏ tích Không tính KPI, bảng KPI đổi theo", async ({ page }) => {
  const { posts, dialog, box, total, kpiColumn } = await openKpiDetails(page, "director");
  await expect(dialog.locator("thead th").nth(2)).toHaveText("Không tính KPI");
  await expect(dialog.locator("thead th").nth(3)).toHaveText("Cấp nhà");
  await expect(total).toHaveText("9");
  await expect(box("NLĐ C")).toBeChecked();
  await expect(dialog.getByRole("row").filter({ hasText: "NLĐ C" }).getByRole("cell").nth(2)).toHaveClass(/bg-slate-600/);
  await expect(dialog.getByRole("row").filter({ hasText: "NLĐ C" }).getByRole("cell").last()).toHaveText("0 (không tính)");
  expect(await box("NLĐ B").evaluate((el: HTMLInputElement) => el.indeterminate)).toBe(true);
  await box("NLĐ A").click();
  await expect(total).toHaveText("3");
  await expect(kpiColumn).toHaveText("3");
  await box("NLĐ B").click();
  await expect(box("NLĐ B")).toBeChecked();
  await expect(kpiColumn).toHaveText("0");
  await box("NLĐ B").click();
  await expect(box("NLĐ B")).not.toBeChecked();
  await expect(kpiColumn).toHaveText("5");
  await box("NLĐ C").click();
  await expect(total).toHaveText("9");
  await expect(kpiColumn).toHaveText("9");
  expect(posts).toEqual(["1:exclude_kpi", "3:exclude_kpi", "2:include_kpi", "3:include_kpi", "4:include_kpi"]);
});

test("lưu Không tính KPI lỗi giữa chừng thì chỉ giữ đợt đã lưu", async ({ page }) => {
  const { dialog, box, total, kpiColumn } = await openKpiDetails(page, "director", "3:include_kpi");
  await box("NLĐ B").click();
  await expect(kpiColumn).toHaveText("6");
  await box("NLĐ B").click();
  await expect(dialog.getByRole("alert")).toHaveText("NLĐ B: Lỗi giả lập");
  expect(await box("NLĐ B").evaluate((el: HTMLInputElement) => el.indeterminate)).toBe(true);
  await expect(total).toHaveText("8");
  await expect(kpiColumn).toHaveText("8");
  await expect(box("NLĐ B")).toBeEnabled();
});

test("HCNS tích và bỏ tích được Không tính KPI ở cửa sổ chi tiết", async ({ page }) => {
  const { posts, box, total, kpiColumn } = await openKpiDetails(page, "admin");
  await box("NLĐ C").click();
  await expect(box("NLĐ C")).not.toBeChecked();
  await expect(total).toHaveText("13");
  await expect(kpiColumn).toHaveText("13");
  await box("NLĐ A").click();
  await expect(kpiColumn).toHaveText("7");
  expect(posts).toEqual(["4:include_kpi", "1:exclude_kpi"]);
});

test("người không có quyền thấy trạng thái Không tính KPI nhưng không bấm được", async ({ page }) => {
  const { box } = await openKpiDetails(page, "recruiter");
  await expect(box("NLĐ C")).toBeChecked();
  for (const name of ["NLĐ A", "NLĐ B", "NLĐ C"]) await expect(box(name)).toBeDisabled();
});

test("HCNS thấy cột Không tính KPI ở màn nhập công, không thấy cột Loại lao động", async ({ page }) => {
  const { posts, release, box } = await openManual(page, { role: "admin" });
  await expect(page.getByRole("columnheader", { name: "Loại lao động" })).toHaveCount(0);
  await expect(page.getByLabel(/^Loại lao động NLĐ/)).toHaveCount(0);
  const table = page.locator("details table").first();
  expect(await table.locator("tbody tr").first().locator("td").count()).toBe(await table.locator("thead th").count());
  await box.click();
  await expect(box).toBeChecked();
  await release();
  await expect.poll(() => posts.map((post) => post.action)).toEqual(["exclude_kpi"]);
});

test("server cho HCNS đổi Không tính KPI, chặn đánh dấu nghỉ và đổi loại", async ({ request }) => {
  // id 0 không hợp lệ: qua bước quyền thì trả 400 và không ghi gì vào CSDL.
  const status = async (role: Role, action: string) => (await request.post("/api/v1/manual-timesheets/periods/0", {
    headers: { Authorization: `Bearer ${sessionFor(role).token}` }, data: { action, month: "2026-12" } })).status();
  for (const role of ["director", "deputy_director", "admin"] as const) {
    for (const action of ["exclude_kpi", "include_kpi"]) expect(await status(role, action)).toBe(400);
  }
  for (const action of ["resign", "type"]) {
    expect(await status("director", action)).toBe(400);
    expect(await status("admin", action)).toBe(403);
  }
  for (const role of ["tech", "accountant", "team_lead", "recruiter", "coordinator"] as const) expect(await status(role, "exclude_kpi")).toBe(403);
});
