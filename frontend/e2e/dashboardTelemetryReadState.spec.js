import { test, expect } from "@playwright/test";

const widths = [1366, 760, 320];

for (const width of widths) {
  test(`Dashboard labels unavailable AI telemetry and recovers the independent read at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    let failDelivery = true;
    let actualPayload;
    await page.route("**/api/ai/overview", async (route) => {
      const response = await route.fetch({ maxRetries: 0 });
      expect(response.status()).toBe(200);
      actualPayload = await response.json();
      if (failDelivery) {
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            detail: "Controlled AI overview delivery failure",
          }),
        });
        return;
      }
      await route.fulfill({ response });
    });

    await page.goto("/#dashboard");
    await expect(
      page.getByRole("button", { name: "Refresh", exact: true }),
    ).toBeEnabled();
    const telemetry = page.getByRole("region", { name: "AI run telemetry" });
    await expect(
      telemetry.getByRole("button", { name: "Retry AI telemetry" }),
    ).toBeVisible();
    await expect(
      telemetry.getByRole("article", { name: "Active AI runs" }),
    ).toContainText("Unavailable");
    await expect(
      telemetry.getByRole("article", { name: "Last completed AI run" }),
    ).toContainText("Unavailable");
    await expect(
      page.getByRole("list", { name: "Dashboard data status" }),
    ).toContainText("AI run telemetry");
    await expect(
      page.getByRole("list", { name: "Dashboard data status" }),
    ).toContainText("Unavailable");

    failDelivery = false;
    await telemetry.getByRole("button", { name: "Retry AI telemetry" }).click();
    await expect(
      telemetry.getByRole("button", { name: "Retry AI telemetry" }),
    ).toHaveCount(0);
    await expect(
      telemetry.getByRole("article", { name: "Active AI runs" }),
    ).toContainText(String(actualPayload.active_runs));
    await expect(
      telemetry.getByRole("article", { name: "Failed AI Jobs" }),
    ).toContainText(actualPayload.failed_jobs.toLocaleString("en-US"));
    await expect(
      page
        .getByRole("list", { name: "Dashboard data status" })
        .locator("li")
        .filter({ hasText: "AI run telemetry" }),
    ).toContainText("Current");

    const bounds = await page.evaluate(() => ({
      viewport: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      telemetryWidth:
        document
          .querySelector(".dashboard-telemetry-panel")
          ?.getBoundingClientRect().width ?? 0,
    }));
    expect(bounds.documentWidth).toBeLessThanOrEqual(bounds.viewport);
    expect(bounds.telemetryWidth).toBeLessThanOrEqual(bounds.viewport);
  });
}

test("Dashboard keeps actual AI telemetry visible when the operational overview read fails", async ({
  page,
}) => {
  await page.setViewportSize({ width: 760, height: 900 });
  let failDelivery = true;
  await page.route("**/api/stats/overview", async (route) => {
    const response = await route.fetch({ maxRetries: 0 });
    expect(response.status()).toBe(200);
    if (failDelivery) {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ detail: "Controlled stats delivery failure" }),
      });
      return;
    }
    await route.fulfill({ response });
  });

  await page.goto("/#dashboard");
  const telemetry = page.getByRole("region", { name: "AI run telemetry" });
  await expect(
    page.getByRole("button", { name: "Retry overview" }),
  ).toBeVisible();
  await expect(
    telemetry.getByRole("article", { name: "Active AI runs" }),
  ).not.toContainText("Unavailable");
  await expect(
    page.getByRole("region", { name: "Manual Job readiness" }),
  ).toBeVisible();
  failDelivery = false;
  await page.getByRole("button", { name: "Retry overview" }).click();
  await expect(
    page.getByRole("button", { name: "Retry overview" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Operations snapshot" }),
  ).toBeVisible();
});
