import { expect } from "@playwright/test";
import {
  expectSettingsBounds,
  expectSettingsDestination,
  setSettingsTextSize,
} from "./settingsReflowAssertions";

export async function runSettingsReadinessJourney({ page, width = 1280, scale = 1,
  viewportSetup = true, afterOpen = async () => {}, observe = async () => {}, captureFinal }) {
    const target = process.env.VITE_PROXY_TARGET;
    const get = async (path) =>
      await (await page.request.get(`${target}${path}`)).json();
    const control = async (failedScope) => {
      const response = await page.request.post(
        `${target}/api/test/settings-control`,
        { data: { failed_scope: failedScope, search_mode: "unsupported" } },
      );
      expect(response.ok()).toBe(true);
    };
    if (process.env.LIVE_BROWSER_CANARY === "1") {
      await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
        const url = new URL(route.request().url());
        const response = await route.fetch({
          url: `${target}${url.pathname}${url.search}`,
        });
        await route.fulfill({ response });
      });
    }
    await control(null);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let writes = 0;
    page.on("request", (request) => {
      if (["POST", "PUT"].includes(request.method())) writes += 1;
    });
    if (viewportSetup) {
      await page.setViewportSize({ width, height: 900 });
      await setSettingsTextSize(page, scale);
    }
    await page.goto("/#settings?section=ai-runtime&profile=jobs");
    await afterOpen();
    const jobs = page.getByRole("region", {
      name: "AI Enrichment saved runtime",
    });
    const companies = page.getByRole("region", {
      name: "Companies saved runtime",
    });
    await expect(jobs.getByText("Ready", { exact: true })).toBeVisible();
    await expect(companies.getByText("Ready", { exact: true })).toBeVisible();
    await expectSettingsDestination(page, "jobs");
    for (const [id, label] of [
      ["companies", "Companies profile"],
      ["throughput", "Throughput"],
      ["jobs", "AI Enrichment profile"],
    ]) {
      await page
        .getByRole("navigation", { name: "Runtime configuration sections" })
        .getByRole("button", { name: label, exact: true })
        .focus();
      await page.keyboard.press("Enter");
      await expectSettingsDestination(page, id);
    }
    await expectSettingsBounds(page);
    const before = await get("/api/settings/ai");
    // Production PostgreSQL stores probe times as UTC DateTime without a zone.
    // Check the actual persisted timestamp in a non-UTC browser timezone.
    expect(before.runtime_status.last_tested_at).toMatch(
      /^\d{4}-\d{2}-\d{2}T.*\d$/,
    );
    const lastProbe = new Intl.DateTimeFormat("en-HK", {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Hong_Kong",
      timeZoneName: "short",
    }).format(new Date(`${before.runtime_status.last_tested_at}Z`));
    await expect(jobs).toContainText(`Last probe: ${lastProbe}`);
    const model = page.getByLabel("AI Enrichment Model", { exact: true });
    const secret = page.getByLabel("AI Enrichment API key", { exact: true });
    const draft = `settings-job-draft-${width}-${scale}`;
    await observe("Jobs model", model);
    await model.fill(draft);
    await observe("Jobs API key", secret);
    await secret.fill(`isolated-settings-draft-key-${width}`);
    await observe("Test AI Enrichment configuration", page.getByRole("button", { name: "Test AI Enrichment configuration", exact: true }));
    await page
      .getByRole("button", {
        name: "Test AI Enrichment configuration",
        exact: true,
      })
      .click();
    const jobTest = page.getByLabel("AI Enrichment draft test", {
      exact: true,
    });
    await expect(jobTest).toContainText("Configuration test passed");
    await expect(jobs).toContainText("Needs test");
    await expect(model).toHaveValue(draft);
    await expect(secret).toHaveValue(`isolated-settings-draft-key-${width}`);
    expect((await get("/api/settings/ai")).persisted_config).toEqual(
      before.persisted_config,
    );
    expect(
      (
        await page.request.get(`${target}/api/test/settings-gate/jobs`)
      ).status(),
    ).toBe(409);
    await model.fill(`${draft}-edited`);
    await expect(jobTest).toContainText("Draft changed after this test");
    await expect(model).toBeFocused();
    await model.fill(draft);
    await expect(jobTest).toContainText("Configuration test passed");
    await expect(model).toBeFocused();
    await observe("Save settings", page.getByRole("button", { name: "Save settings", exact: true }));
    await page
      .getByRole("button", { name: "Save settings", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText(
      "AI runtime settings saved",
    );
    await expect(jobs.getByText("Ready", { exact: true })).toBeVisible();
    await expect(secret).toHaveValue("");
    expect((await get("/api/settings/ai")).persisted_config.custom.model).toBe(
      draft,
    );
    expect(
      (
        await page.request.get(`${target}/api/test/settings-gate/jobs`)
      ).status(),
    ).toBe(200);

    await control("jobs");
    await observe("Test AI Enrichment configuration", page.getByRole("button", { name: "Test AI Enrichment configuration", exact: true }));
    await page
      .getByRole("button", {
        name: "Test AI Enrichment configuration",
        exact: true,
      })
      .click();
    await expect(jobTest).toContainText("Configuration test failed");
    await expect(jobs.getByText("Blocked", { exact: true })).toBeVisible();
    await expect(companies.getByText("Ready", { exact: true })).toBeVisible();
    expect(
      (await get("/api/settings/ai")).runtime_status.last_test_status,
    ).toBe("failed");
    expect(
      (
        await page.request.get(`${target}/api/test/settings-gate/jobs`)
      ).status(),
    ).toBe(409);
    await control(null);
    await observe("Test AI Enrichment configuration", page.getByRole("button", { name: "Test AI Enrichment configuration", exact: true }));
    await page
      .getByRole("button", {
        name: "Test AI Enrichment configuration",
        exact: true,
      })
      .click();
    await expect(jobTest).toContainText("Configuration test passed");
    await expect(jobs.getByText("Ready", { exact: true })).toBeVisible();
    await model.fill(`unsaved-retained-${width}`);
    await secret.fill(`unsaved-retained-key-${width}`);
    const readRoute = "**/api/settings/ai";
    await page.route(readRoute, (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          detail: "Controlled saved status read failure",
        }),
      });
    });
    await observe("Test Companies configuration", page.getByRole("button", { name: "Test Companies configuration", exact: true }));
    await page
      .getByRole("button", {
        name: "Test Companies configuration",
        exact: true,
      })
      .click();
    const companyTest = page.getByLabel("Companies draft test", {
      exact: true,
    });
    await expect(companyTest).toContainText(
      "Configuration test passed with warnings",
    );
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "Could not refresh saved runtime status" }),
    ).toBeVisible();
    await expect(companies).toContainText("Last known saved runtime");
    await expect(companies).toContainText("Ready");
    await expect(
      page.getByText("Saved runtime ready", { exact: true }),
    ).toHaveCount(0);
    await expect(model).toHaveValue(`unsaved-retained-${width}`);
    await expect(secret).toHaveValue(`unsaved-retained-key-${width}`);
    const snapshot = await get("/api/settings/ai");
    expect(snapshot.company_runtime_status.is_ready).toBe(true);
    expect(snapshot.company_runtime_status.web_search.available).toBe(false);
    const calls = (await get("/api/test/settings-state")).calls;
    const writesBeforeRefresh = writes;
    await page.unroute(readRoute);
    await observe("Refresh saved status", page.getByRole("button", { name: "Refresh saved status", exact: true }));
    await page
      .getByRole("button", { name: "Refresh saved status", exact: true })
      .click();
    await expect(
      page.getByText("Saved runtime ready", { exact: true }),
    ).toBeVisible();
    await expect(companies).toContainText("Web Search unavailable");
    await expect(companies).toContainText(
      "This provider does not support web search.",
    );
    await expect(model).toHaveValue(`unsaved-retained-${width}`);
    await expect(secret).toHaveValue(`unsaved-retained-key-${width}`);
    expect(writes).toBe(writesBeforeRefresh);
    expect(await get("/api/settings/ai")).toEqual(snapshot);
    expect((await get("/api/test/settings-state")).calls).toEqual(calls);
    await expectSettingsBounds(page);
    expect(
      await page.evaluate(
        () => getComputedStyle(document.documentElement).fontSize,
      ),
    ).toBe(`${16 * scale}px`);
    if (captureFinal) await captureFinal();
    else await page.screenshot({
      path: `/tmp/settings-readiness-${process.env.LIVE_BROWSER_CANARY === "1" ? "loaded" : "dev"}-${width}-${scale * 100}.png`,
      fullPage: true,
    });

    await observe("Discard changes", page.getByRole("button", { name: "Discard changes", exact: true }));
    await page
      .getByRole("button", { name: "Discard changes", exact: true })
      .click();
    const probeRoute = "**/api/settings/ai/test";
    await page.route(probeRoute, async (route) => {
      // Execute the real probe and lose only its successful response delivery.
      await route.fetch({ url: `${target}/api/settings/ai/test` });
      await route.abort("failed");
    });
    const callsBeforeLoss = (await get("/api/test/settings-state")).calls
      .length;
    await observe("Test Companies configuration", page.getByRole("button", { name: "Test Companies configuration", exact: true }));
    await page
      .getByRole("button", {
        name: "Test Companies configuration",
        exact: true,
      })
      .click();
    await expect(companyTest).toContainText("Test result not confirmed");
    await expect(companies.getByText("Ready", { exact: true })).toBeVisible();
    expect((await get("/api/test/settings-state")).calls.length).toBe(
      callsBeforeLoss + 1,
    );
    await page.unroute(probeRoute);
    const writesAfterLoss = writes;
    await observe("Refresh saved status", page.getByRole("button", { name: "Refresh saved status", exact: true }));
    await page
      .getByRole("button", { name: "Refresh saved status", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Refresh saved status", exact: true }),
    ).toBeEnabled();
    expect(writes).toBe(writesAfterLoss);
    await page.reload();
    await observe("Reload saved status", page.getByRole("button", { name: "Refresh saved status", exact: true }));
    await expect(jobs.getByText("Ready", { exact: true })).toBeVisible();
    await expect(companies.getByText("Ready", { exact: true })).toBeVisible();
    await expect(model).toHaveValue(draft);
    expect(errors).toEqual([]);
}
