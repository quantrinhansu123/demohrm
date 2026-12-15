import { expect, test } from "@playwright/test";
import JSZip from "jszip";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { signIn } from "./helpers";

test("xuất ảnh hồ sơ đã chọn thành DOCX, mỗi ảnh một trang", async ({ page }) => {
  const photo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXioAAAAASUVORK5CYII=";
  await page.route("**/api/v1/workers?**", (route) => route.fulfill({ json: {
    rows: [{ id: 731, code: "NL-731", full_name: "Nguyễn Minh Hòa", phone: "0901234567", phone_hidden: false, hometown: "Hà Nội",
      national_id_masked: "012345******", national_id_full: "012345678901", company: "Toyotaki", current_position: "Lắp ráp",
      employment_type: "official", status: "working", recruiter_id: 20, recruiter_name: "Nguyễn Văn A", recruited_by: "Nguyễn Văn A",
      manager_id: 1, manager_name: "Lê Thị B", consult_date: null, start_work_date: null, resign_date: null,
      supervisor_name: null, supervisor_phone: null, assignment_count: 1, open_duplicate_alerts: 0 }], total: 1, limit: 50, offset: 0,
  } }));
  await page.route("**/api/v1/companies", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/v1/staff", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/v1/teams", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/v1/periods", (route) => route.fulfill({ json: [] }));
  await signIn(page, "admin");
  await page.addInitScript((url) => localStorage.setItem("tw-worker-profile:NL-731", JSON.stringify({ images: [url, url] })), photo);
  const apiDone = page.waitForResponse((response) => /\/api\/v1\/workers(?:\?|$)/.test(response.url()));
  await page.goto("/nguoi-lao-dong");
  const response = await apiDone;
  expect(response.ok()).toBeTruthy();
  await expect(page.getByRole("checkbox", { name: "Chọn hồ sơ Nguyễn Minh Hòa" })).toBeVisible();
  await page.getByRole("checkbox", { name: "Chọn hồ sơ Nguyễn Minh Hòa" }).check();
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: /Xuất ảnh đã chọn/ }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toMatch(/\.docx$/);
  const output = path.join(process.cwd(), "test-results", "anh-ho-so-nhan-su-preview.docx");
  await mkdir(path.dirname(output), { recursive: true });
  await download.saveAs(output);
  const docx = await JSZip.loadAsync(await readFile(output));
  const documentXml = await docx.file("word/document.xml")?.async("string");
  expect(documentXml).toContain("w:type=\"page\"");
  expect(Object.keys(docx.files).filter((name) => name.startsWith("word/media/image"))).toHaveLength(2);
});
