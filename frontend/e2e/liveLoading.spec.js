import { test, expect } from "@playwright/test";

// These checks require the local API/database and perform page reads only.
for (const width of [1366, 760]) {
  test(`live page reads settle across navigation at ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/#dashboard");
    await expect(
      page.getByRole("button", { name: "Refresh", exact: true }),
    ).toBeEnabled();
    await expect(
      page.locator(".dashboard-container").getByRole("alert"),
    ).toHaveCount(0);

    const navigate = async (name, heading = name) => {
      await page
        .locator(".sidebar")
        .getByRole("button", { name, exact: true })
        .click();
      await expect(
        page.getByRole("heading", { name: heading, exact: true }).first(),
      ).toBeVisible();
    };
    await navigate("Job Browser");
    await expect(page.getByRole("article").first()).toBeVisible();
    await expect(
      page.getByRole("status", { name: "Refreshing filter counts" }),
    ).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await page
      .getByRole("button", { name: /^View .+ at / })
      .first()
      .click();
    await expect(
      page.getByRole("dialog").getByRole("heading", { level: 2 }),
    ).toBeVisible();
    await expect(page.getByRole("dialog").getByRole("alert")).toHaveCount(0);
    await page.getByRole("button", { name: "Close job details" }).click();

    await navigate("Companies");
    await page.getByLabel("Status", { exact: true }).selectOption("all");
    await expect(
      page.getByRole("button", { name: /^Open details for / }).first(),
    ).toBeVisible();
    await page
      .getByRole("button", { name: /^Open details for / })
      .first()
      .click();
    await expect(page.getByRole("dialog")).toContainText("AI Description");
    await page.getByRole("button", { name: "Close company details" }).click();

    await navigate("Scheduler");
    await expect(
      page.getByRole("tablist", { name: "Task Control Source" }),
    ).toBeVisible();
    await expect(page.getByRole("tab", { name: /JobsDB/ })).toBeVisible();
    await expect(
      page.locator(".task-control-board").getByRole("alert"),
    ).toHaveCount(0);
    await navigate("Crawl Tasks");
    await expect(
      page.getByRole("button", { name: "Refresh", exact: true }),
    ).toBeEnabled();
    await expect(page.getByText("Loading crawl tasks...")).toHaveCount(0);
    await expect(page.locator(".crawl-tasks-banner-error")).toHaveCount(0);

    await navigate("AI Enrichment");
    await expect(page.locator(".ai-metric-strip")).toBeVisible();
    await expect(page.getByText("Loading filter choices…")).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.locator(".ai-status-error")).toHaveCount(0);

    const filtersRead = page.waitForResponse(
      (response) => new URL(response.url()).pathname === "/api/jobs/filters",
    );
    await navigate("Add Job");
    const filterOptions = await (await filtersRead).json();
    const response = await page.request.get(
      "/api/companies?status=all&page=1&page_size=1",
    );
    expect(response.ok()).toBe(true);
    const { items } = await response.json();
    await page
      .getByLabel("Search Company", { exact: true })
      .fill(items[0].name);
    await expect(
      page.getByRole("listbox", { name: "Company suggestions" }),
    ).toBeVisible();
    await page.getByText("Optional job details", { exact: true }).click();
    await expect(
      page.getByLabel("Employment Types").locator("option"),
    ).toHaveCount(filterOptions.employment_types.length);
    expect(filterOptions.employment_types.length).toBeGreaterThan(0);
    expect(
      await page
        .getByLabel("Employment Types")
        .locator("option")
        .evaluateAll((options) => options.map((option) => option.value)),
    ).toEqual(filterOptions.employment_types.map((option) => option.code));

    // Company lookup is an unsaved Manual draft; explicitly choose to leave.
    let exitConfirmations = 0;
    page.once("dialog", async (dialog) => {
      exitConfirmations += 1;
      expect(dialog.type()).toBe("confirm");
      expect(dialog.message()).toBe("Discard unsaved Job changes? Choose Cancel to keep editing.");
      await dialog.accept();
    });
    await navigate("Settings", "AI Runtime");
    expect(exitConfirmations).toBe(1);
    await expect(
      page.getByRole("button", { name: "Save settings", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Loading runtime configuration..."),
    ).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
