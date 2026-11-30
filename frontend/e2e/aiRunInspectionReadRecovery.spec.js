import { expect } from "@playwright/test";
import { test } from "./routeLifecycle.js";
const apiURL = process.env.AI_RUN_INSPECTION_READ_API_URL;

for (const [width, textSize] of [
  [1366, 100],
  [1366, 200],
  [760, 100],
  [760, 200],
  [320, 100],
  [320, 200],
]) {
  test(`actual run inspection recovery at ${width}px / ${textSize}% text`, async ({
    page,
    request,
    routes,
  }) => {
    test.skip(
      !apiURL,
      "Requires explicit read-only API corpus with a terminal run containing more than 50 failed items",
    );
    const response = await request.get(`${apiURL}/api/ai/runs?limit=20`);
    expect(response.ok()).toBeTruthy();
    const history = await response.json();
    const run = history.runs.find(
      (item) =>
        item.failed_items > 50 &&
        !["waiting", "pending", "running", "stopping"].includes(item.status),
    );
    expect(
      run,
      "Actual terminal run with multiple pages of failed items",
    ).toBeTruthy();
    const itemsResponse = await request.get(
      `${apiURL}/api/ai/runs/${run.id}/items?status=failed`,
    );
    expect(itemsResponse.ok()).toBeTruthy();
    const actual = await itemsResponse.json();
    expect(actual.items.length).toBeGreaterThan(50);
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript((size) => {
      document.addEventListener(
        "DOMContentLoaded",
        () => {
          document.documentElement.style.fontSize = `${size}%`;
        },
        { once: true },
      );
    }, textSize);
    const reads = [];
    const mutations = [];
    page.on("request", (req) => {
      const url = new URL(req.url());
      if (url.pathname.startsWith("/api/")) {
        if (req.method() === "GET") reads.push(url.pathname + url.search);
        else if (req.method() !== "OPTIONS") mutations.push(req.method());
      }
    });
    await routes.route(/https?:\/\/[^/]+\/api\//, async (route) => {
      if (["GET", "OPTIONS"].includes(route.request().method()))
        await route.fulfill({ response: await route.fetch({
          url: `${apiURL}${new URL(route.request().url()).pathname}${new URL(route.request().url()).search}`,
          maxRetries: 0,
        }) });
      else
        await route.fulfill({
          status: 405,
          json: { detail: "Read-only verification" },
        });
    });
    let delivery = "actual";
    let pending;
    let release;
    await routes.route(`**/api/ai/runs/${run.id}/items*`, async (route) => {
      const url = new URL(route.request().url());
      const fetched = await route.fetch({ url: `${apiURL}${url.pathname}${url.search}`, maxRetries: 0 });
      if (delivery === "hold-fail") {
        await pending;
        await route.fulfill({
          status: 503,
          json: { detail: "Controlled run items read failure" },
        });
      } else if (delivery === "shrink" || delivery === "zero") {
        const payload = await fetched.json();
        await route.fulfill({
          response: fetched,
          json: {
            ...payload,
            total: delivery === "zero" ? 0 : 3,
            total_pages: delivery === "zero" ? 0 : 1,
            items: delivery === "zero" || payload.page > 1 ? [] : actual.items.slice(0, 3),
          },
        });
      } else await route.fulfill({ response: fetched });
    });
    await page.goto(`/#ai?run=${run.id}`);
    await expect
      .poll(() =>
        page.evaluate(
          () => getComputedStyle(document.documentElement).fontSize,
        ),
      )
      .toBe(`${(16 * textSize) / 100}px`);
    const inspection = page.getByRole("region", {
      name: `Inspect run ${run.id}`,
    });
    const rows = inspection.locator(".ai-history-items li");
    const refresh = page.getByRole("button", {
      name: "Refresh history",
      exact: true,
    });
    await expect(rows).toHaveCount(50);
    await expect(
      inspection.getByRole("heading", { name: `Run details: ${run.id}` }),
    ).toBeFocused();
    await inspection.getByRole("button", { name: "Next items" }).click();
    await expect(inspection.getByText(/^Page 2 of \d+$/)).toBeVisible();
    const ids = await inspection
      .locator(".ai-history-items strong")
      .allTextContents();
    pending = new Promise((resolve) => {
      release = resolve;
    });
    delivery = "hold-fail";
    try {
      await refresh.click();
      await expect(
        inspection.getByRole("status", { name: "Refreshing run items. Previous items remain visible." }),
      ).toHaveText(/Refreshing.*Previous/);
      expect(
        await inspection.locator(".ai-history-items strong").allTextContents(),
      ).toEqual(ids);
    } finally {
      release();
    }
    await expect(inspection.getByRole("alert")).toContainText(
      "previous failed items remain visible",
    );
    await expect(rows).toHaveCount(50);
    await expect(inspection.getByText(/^Page 2 of \d+$/)).toBeVisible();
    const before = reads.filter((path) => !path.includes("/items")).length;
    delivery = "actual";
    await inspection.getByRole("button", { name: "Retry run items" }).focus();
    await page.keyboard.press("Enter");
    await expect(inspection.getByRole("alert")).toHaveCount(0);
    await expect(rows).toHaveCount(50);
    expect(reads.filter((path) => !path.includes("/items"))).toHaveLength(
      before,
    );
    delivery = "shrink";
    await refresh.click();
    await expect(rows).toHaveCount(3);
    await expect(
      inspection.getByText(`Job ${actual.items[0].job_id}`, { exact: true }),
    ).toBeVisible();
    await expect(
      inspection.getByRole("button", { name: "Next items" }),
    ).toHaveCount(0);
    delivery = "zero";
    await refresh.click();
    await expect(
      inspection.getByText("No items match this outcome."),
    ).toBeVisible();
    delivery = "actual";
    await refresh.click();
    await expect(rows).toHaveCount(50);
    await expect(inspection.getByText(/^Page 1 of \d+$/)).toBeVisible();
    const outcome = inspection.getByLabel("Item outcome");
    await outcome.focus();
    await page.keyboard.press("a");
    await expect(outcome).toHaveValue("all");
    await expect
      .poll(() => outcome.evaluate((el) => getComputedStyle(el).fontSize))
      .toBe(`${(14 * textSize) / 100}px`);
    await outcome.screenshot({
      path: `/tmp/ai-history-all-${width}-${textSize}.png`,
    });
    await expect(
      inspection.getByRole("status", { name: /^(Loading run items|Refreshing run items)/ }),
    ).toHaveCount(0);
    await outcome.selectOption("failed");
    await expect(rows).toHaveCount(50);
    await expect(
      inspection.getByRole("status", { name: /^(Loading run items|Refreshing run items)/ }),
    ).toHaveCount(0);
    const geometry = await inspection.evaluate((panel) => {
      const main = document.querySelector(".app-main");
      const p = panel.getBoundingClientRect();
      const select = panel.querySelector("select").getBoundingClientRect();
      return {
        mainClient: main.clientWidth,
        mainScroll: main.scrollWidth,
        panelClient: panel.clientWidth,
        panelScroll: panel.scrollWidth,
        selectLeft: select.left,
        selectRight: select.right,
        panelLeft: p.left,
        panelRight: p.right,
      };
    });
    expect(geometry.mainScroll).toBeLessThanOrEqual(geometry.mainClient + 1);
    expect(geometry.panelScroll).toBeLessThanOrEqual(geometry.panelClient + 1);
    expect(geometry.selectLeft).toBeGreaterThanOrEqual(geometry.panelLeft);
    expect(geometry.selectRight).toBeLessThanOrEqual(geometry.panelRight);
    await outcome.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `/tmp/ai-history-final-${width}-${textSize}.png`,
    });
    await inspection.getByRole("link", { name: "Close run details" }).click();
    await expect(inspection).toHaveCount(0);
    await page
      .getByRole("region", { name: "Run history and inspection" })
      .getByRole("link", { name: run.id, exact: true })
      .click();
    await expect(rows).toHaveCount(50);
    await page.reload();
    await expect(rows).toHaveCount(50);
    expect(mutations).toEqual([]);
    console.log(
      JSON.stringify({
        width,
        textSize,
        runId: run.id,
        actualFailedItems: actual.items.length,
        restoredItems: await rows.count(),
        geometry,
        mutations,
      }),
    );
  });
}
