import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { openWorkers, sessionFor, shot, signIn } from "./helpers";

type Row = { id: number; start_work_date: string | null; resign_date: string | null };

const PAGE = 200;

async function loadAll(page: Page, query: Record<string, string>): Promise<Row[]> {
  const load = async (offset: number) => {
    const response = await page.request.get("/api/v1/workers", {
      params: { ...query, limit: String(PAGE), offset: String(offset) },
      headers: { Authorization: `Bearer ${sessionFor("director").token}` },
    });
    expect(response.ok()).toBeTruthy();
    return (await response.json()) as { rows: Row[]; total: number };
  };
  const first = await load(0);
  const offsets = Array.from({ length: Math.max(0, Math.ceil(first.total / PAGE) - 1) }, (_, i) => (i + 1) * PAGE);
  const rest = await Promise.all(offsets.map(load));
  return [first, ...rest].flatMap((data) => data.rows);
}

const ids = (rows: Row[]) => rows.map((row) => row.id).sort((a, b) => a - b);

test("API lọc theo ngày vào làm và ngày nghỉ, ô trống không lọc", async ({ page }) => {
  const all = await loadAll(page, {});
  const median = (values: string[]) => values.sort()[Math.floor(values.length / 2)];
  const from = median(all.flatMap((row) => (row.start_work_date ? [row.start_work_date] : [])));
  const to = median(all.flatMap((row) => (row.resign_date ? [row.resign_date] : [])));
  expect(from && to).toBeTruthy();
  const started = (row: Row) => row.start_work_date !== null && row.start_work_date >= from;
  const resigned = (row: Row) => row.resign_date !== null && row.resign_date <= to;

  const [byStart, byResign, both, blank] = await Promise.all([
    loadAll(page, { start_work_from: from }),
    loadAll(page, { resign_to: to }),
    loadAll(page, { start_work_from: from, resign_to: to }),
    loadAll(page, { start_work_from: "", resign_to: "" }),
  ]);
  expect(ids(byStart)).toEqual(ids(all.filter(started)));
  expect(ids(byResign)).toEqual(ids(all.filter(resigned)));
  expect(ids(both)).toEqual(ids(all.filter((row) => started(row) && resigned(row))));
  expect(ids(blank)).toEqual(ids(all));
});

test("hai ô lọc trên Hồ sơ NLĐ gửi đúng tham số và xóa được", async ({ page }, testInfo) => {
  await signIn(page, "director");
  await openWorkers(page);
  const nextList = (match: (params: URLSearchParams) => boolean) =>
    page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === "/api/v1/workers" && match(url.searchParams) && response.ok();
    });

  let done = nextList((p) => p.get("start_work_from") === "2026-11-01" && !p.has("resign_to"));
  await page.getByLabel("Ngày vào làm từ").fill("2026-11-01");
  await done;
  done = nextList((p) => p.get("start_work_from") === "2026-11-01" && p.get("resign_to") === "2026-12-22");
  await page.getByLabel("Ngày nghỉ đến").fill("2026-12-22");
  await done;
  await expect(page.locator("tbody tr").first()).toBeVisible();
  await shot(page, testInfo, "worker-date-filter", false);
  done = nextList((p) => !p.has("start_work_from") && p.get("resign_to") === "2026-12-22");
  await page.getByLabel("Ngày vào làm từ").fill("");
  await done;
});
