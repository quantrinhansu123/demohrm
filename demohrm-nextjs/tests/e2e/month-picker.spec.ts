import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { signIn, waitWorkspace } from "./helpers";
import type { Role } from "./helpers";

/** Mở một màn của Bảng công với API giả lập rồi bật ô chọn tháng. */
async function openPicker(page: Page, role: Role, tab: string) {
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/manual-timesheets/board")) return route.fulfill({ json: { workers: [], rows: [] } });
    if (path.endsWith("/staff-kpi/sales")) return route.fulfill({ json: { sales: [] } });
    if (path.endsWith("/staff-kpi")) return route.fulfill({ json: { entries: [], excluded: [] } });
    return route.fulfill({ json: [] });
  });
  await signIn(page, role);
  await page.goto("/");
  await waitWorkspace(page);
  await page.getByRole("button", { name: "Bảng công", exact: true }).click();
  await page.getByRole("button", { name: tab }).click();
  await page.getByRole("button", { name: "Tháng và năm" }).click();
}

/** Mọi tháng phải nằm trọn trong màn hình và bấm được, không bị khung cha cắt. */
async function expectAllMonthsVisible(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Chọn tháng và năm" });
  await expect(dialog).toBeVisible();
  const months = dialog.getByRole("button", { name: /^Tháng \d+,/ });
  await expect(months).toHaveCount(12);
  const hidden = await months.evaluateAll((buttons) => buttons.filter((button) => {
    const box = button.getBoundingClientRect();
    return [box.left + 1, box.right - 1].some((x) => {
      const hit = document.elementFromPoint(x, box.top + box.height / 2);
      return !hit || !button.contains(hit);
    });
  }).map((button) => button.textContent));
  expect(hidden).toEqual([]);
}

for (const tab of ["KPI nhân viên", "Nhập công theo công ty"]) {
  for (const role of ["recruiter", "accountant", "team_lead", "coordinator", "admin", "director"] as const) {
    test(`${tab}: ${role} thấy đủ 12 tháng ở mọi độ rộng`, async ({ page }) => {
      await openPicker(page, role, tab);
      // Đổi độ rộng khi đang mở, giống phóng to / thu nhỏ trình duyệt.
      for (const width of [1920, 1440, 1280, 1024, 768]) {
        await page.setViewportSize({ width, height: 800 });
        await expectAllMonthsVisible(page);
      }
    });
  }
}

test("vẫn thấy đủ 12 tháng khi máy không tải được font", async ({ page }) => {
  await page.route(/\.woff2?(\?|$)/, (route) => route.abort());
  await openPicker(page, "recruiter", "KPI nhân viên");
  await expectAllMonthsVisible(page);
});

test("màn nhân viên dùng đúng font Be Vietnam Pro, đủ dấu tiếng Việt", async ({ page }) => {
  await openPicker(page, "recruiter", "KPI nhân viên");
  const font = await page.evaluate(async () => {
    await document.fonts.ready;
    const family = getComputedStyle(document.body).fontFamily;
    const loaded = [...document.fonts].filter((f) => f.status === "loaded" && f.family.includes("Be Vietnam Pro"));
    return { family, loaded: loaded.length, vietnamese: loaded.some((f) => f.unicodeRange.toUpperCase().includes("U+1EA0")) };
  });
  expect(font.family).toContain("Be Vietnam Pro");
  expect(font.loaded).toBeGreaterThan(0);
  expect(font.vietnamese).toBe(true);
});

test("chọn được tháng 12 ở cột ngoài cùng", async ({ page }) => {
  await openPicker(page, "recruiter", "KPI nhân viên");
  const year = await page.getByLabel("Năm đang chọn").textContent();
  await page.getByRole("button", { name: `Tháng 12, ${year}` }).click();
  await expect(page.getByRole("button", { name: "Tháng và năm" })).toHaveText(`12/${year}`);
});
