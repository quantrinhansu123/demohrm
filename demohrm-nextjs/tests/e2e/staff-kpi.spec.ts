import { expect, test } from "@playwright/test";
import { signIn, shot, waitWorkspace } from "./helpers";

test("KPI nhân viên lọc tháng và lưu theo danh sách nhân sự", async ({ page }, testInfo) => {
  const staff = [
    { id: 1, code: "NV-001", full_name: "Nguyễn Minh An", title: "HCNS", status: "active" },
    { id: 2, code: "NV-002", full_name: "Trần Thu Hà", title: "Sale", status: "active" },
    { id: 3, code: "NV-003", full_name: "Lê Nghỉ", title: null, status: "inactive" },
  ];
  const values = new Map<string, number>();
  const reads: string[] = [];
  let writes = 0;
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/staff-kpi/sales")) return route.fulfill({ json: { sales: [] } });
    if (url.pathname.endsWith("/staff-kpi")) {
      if (route.request().method() === "POST") {
        const body = route.request().postDataJSON() as { month: string; entries: Array<{ staff_id: number; kpi_value: number | null }> };
        writes++;
        for (const entry of body.entries) {
          const key = `${body.month}:${entry.staff_id}`;
          if (entry.kpi_value === null) values.delete(key);
          else values.set(key, entry.kpi_value);
        }
        return route.fulfill({ json: { ok: true } });
      }
      const month = url.searchParams.get("month");
      reads.push(url.search);
      const entries = [...values].filter(([key]) => key.startsWith(`${month}:`))
        .map(([key, kpi_value]) => ({ staff_id: Number(key.split(":")[1]), kpi_value }));
      return route.fulfill({ json: { staff: url.searchParams.get("entriesOnly") === "1" ? [] : staff, entries } });
    }
    return route.fulfill({ json: [] });
  });
  await signIn(page, "admin");
  await page.goto("/");
  await waitWorkspace(page);
  await page.getByRole("button", { name: "Bảng công", exact: true }).click();
  await page.getByRole("button", { name: "KPI nhân viên" }).click();
  await expect(page.getByRole("heading", { name: "KPI nhân viên" })).toBeVisible();
  await page.getByRole("button", { name: "Thêm mới" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("KPI Nguyễn Minh An")).toBeVisible();
  await expect(dialog.getByText("Lê Nghỉ")).toHaveCount(0);
  await dialog.getByLabel("KPI Nguyễn Minh An").fill("85.5");
  await shot(page, testInfo, "kpi-nhan-vien-nhap");
  await dialog.getByRole("button", { name: "Lưu KPI" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("85,5", { exact: true })).toBeVisible();
  expect(writes).toBe(1);
  await page.getByRole("button", { name: "Sửa KPI Nguyễn Minh An" }).click();
  await dialog.getByLabel("KPI Nguyễn Minh An").fill("90");
  await dialog.getByRole("button", { name: "Lưu KPI" }).click();
  await expect(page.getByText("90", { exact: true })).toBeVisible();
  expect(writes).toBe(2);
  const monthButton = page.getByRole("button", { name: "Tháng và năm" });
  const [selectedMonth, selectedYear] = (await monthButton.innerText()).trim().split("/").map(Number);
  const otherMonth = selectedMonth === 1 ? 2 : 1;
  await monthButton.click();
  await page.getByRole("dialog", { name: "Chọn tháng và năm" })
    .getByRole("button", { name: `Tháng ${otherMonth}, ${selectedYear}` }).click();
  await expect(page.getByText("Chưa có KPI trong tháng này.")).toBeVisible();
  expect(reads.at(-1)).toContain("entriesOnly=1");
  const readsAfterChange = reads.length;
  await monthButton.click();
  await page.getByRole("dialog", { name: "Chọn tháng và năm" })
    .getByRole("button", { name: `Tháng ${selectedMonth}, ${selectedYear}` }).click();
  await expect(page.getByText("90", { exact: true })).toBeVisible();
  expect(reads.length).toBe(readsAfterChange);
  await page.getByRole("button", { name: "Xóa KPI Nguyễn Minh An" }).click();
  const confirm = page.getByRole("dialog", { name: "Xác nhận xóa KPI" });
  await expect(confirm).toContainText("Nguyễn Minh An");
  await confirm.getByRole("button", { name: "Xóa KPI", exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(page.getByText("Chưa có KPI trong tháng này.")).toBeVisible();
  expect(writes).toBe(3);
  await page.getByRole("button", { name: "Thêm mới" }).click();
  const create = page.getByRole("dialog", { name: "Thêm KPI nhân viên" });
  await create.getByRole("button", { name: "Tháng và năm" }).click();
  await page.getByRole("dialog", { name: "Chọn tháng và năm" })
    .getByRole("button", { name: `Tháng ${otherMonth}, ${selectedYear}` }).click();
  await expect(create.getByLabel("KPI Nguyễn Minh An")).toBeEnabled();
  await create.getByLabel("KPI Nguyễn Minh An").fill("77");
  await create.getByRole("button", { name: "Lưu KPI" }).click();
  await expect(create).toHaveCount(0);
  await expect(page.getByText("Chưa có KPI trong tháng này.")).toBeVisible();
  await monthButton.click();
  await page.getByRole("dialog", { name: "Chọn tháng và năm" })
    .getByRole("button", { name: `Tháng ${otherMonth}, ${selectedYear}` }).click();
  await expect(page.getByText("77", { exact: true })).toBeVisible();
});
