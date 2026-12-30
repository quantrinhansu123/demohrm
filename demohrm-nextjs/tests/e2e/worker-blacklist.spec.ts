import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { openWorkers, shot, signIn } from "./helpers";
import type { Role } from "./helpers";

/** Ép trạng thái dòng đầu và chặn mọi PATCH để không ghi vào CSDL. */
async function openStatusModal(page: Page, role: Role, status: string) {
  const patches: Record<string, unknown>[] = [];
  await page.route("**/api/v1/workers?*", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    if (data.rows?.[0]) data.rows[0].status = status;
    await route.fulfill({ response, json: data });
  });
  await page.route(/\/api\/v1\/workers\/\d+$/, async (route) => {
    if (route.request().method() !== "PATCH") return route.abort();
    patches.push(route.request().postDataJSON());
    await route.fulfill({ json: { id: 1 } });
  });
  await signIn(page, role);
  await openWorkers(page);
  await page.locator("tbody tr").first().getByRole("button", { name: "Thao tác người lao động" }).click();
  return patches;
}

// Danh sách tự tải lại sau khi lưu: bỏ qua request còn dở lúc test kết thúc.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

for (const status of ["working", "candidate"]) {
  test(`HCNS đưa hồ sơ ${status} vào Blacklist`, async ({ page }, testInfo) => {
    const patches = await openStatusModal(page, "admin", status);
    await page.getByRole("button", { name: "Sửa trạng thái", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("select").selectOption("Blacklist");
    await shot(page, testInfo, `hcns-blacklist-${status}`, false);
    await dialog.getByRole("button", { name: "Lưu", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(patches).toHaveLength(1);
    expect(patches[0].status).toBe("blacklisted");
  });
}

test("Nhân viên không có lựa chọn Blacklist", async ({ page }) => {
  await openStatusModal(page, "recruiter", "working");
  await page.getByRole("button", { name: "Sửa trạng thái", exact: true }).click();
  const select = page.getByRole("dialog").locator("select");
  await expect(select).toBeVisible();
  await expect(select.locator("option", { hasText: "Blacklist" })).toHaveCount(0);
});
