import { test, expect } from "@playwright/test";
import { interceptScheduler } from "./fixtures";
import { interceptSettings } from "./settingsFixtures";
import { interceptAI } from "./aiFixtures";
import {
  expectSettingsBounds,
  expectSettingsDestination,
  setSettingsTextSize,
} from "../settingsReflowAssertions";

for (const [width, scale] of [
  [1366, 1],
  [1440, 1],
  [760, 1],
  [320, 1],
  [1366, 2],
  [760, 2],
  [320, 2],
]) {
  test(`Settings retry, draft continuity, save/test and return at ${width}/${scale * 100}%`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await setSettingsTextSize(page, scale);
    await interceptScheduler(page);
    await interceptAI(page);
    const fixture = await interceptSettings(page);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(
      "/#settings?section=ai-runtime&profile=jobs&return=ai&returnRun=older-failed",
    );
    await expect(
      page.getByRole("button", { name: "Retry loading settings" }),
    ).toBeVisible();
    fixture.allowLoad();
    await page.getByRole("button", { name: "Retry loading settings" }).click();
    const model = page
      .getByRole("group", { name: "AI Enrichment Gemini settings" })
      .getByLabel("AI Enrichment Model", { exact: true });
    await expectSettingsDestination(page, "jobs");
    await expectSettingsBounds(page);
    await page
      .getByRole("button", { name: "Companies profile", exact: true })
      .focus();
    await page.keyboard.press("Enter");
    await expectSettingsDestination(page, "companies");
    await model.fill("draft-model");
    await page
      .getByRole("button", { name: "Scraper Pacing", exact: true })
      .click();
    const burst = page.getByLabel("JobsDB Burst size", { exact: true });
    await burst.fill("-1");
    await expect(burst).toHaveAttribute("aria-invalid", "true");
    await expect(
      page.getByRole("button", { name: "Save JobsDB", exact: true }),
    ).toBeDisabled();
    await expectSettingsBounds(page);
    await burst.fill("44");
    await expect(page).toHaveURL(/section=scraper-pacing/);
    await page.getByRole("button", { name: "AI Runtime", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(model).toHaveValue("draft-model");
    await expect(page).toHaveURL(/section=ai-runtime/);
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    await page.goBack();
    await expect(
      page.getByLabel("JobsDB Burst size", { exact: true }),
    ).toHaveValue("44");
    await page.goForward();
    await expect(model).toHaveValue("draft-model");
    await page
      .getByRole("button", { name: "Save settings", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText("Validation failed");
    await expectSettingsBounds(page);
    await expect(model).toHaveValue("draft-model");
    fixture.allowSave();
    await page
      .getByRole("button", { name: "Save settings", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText(
      "AI runtime settings saved",
    );
    await expect(
      page.getByRole("button", { name: "Discard changes", exact: true }),
    ).toBeDisabled();
    await page
      .getByRole("button", {
        name: "Test AI Enrichment configuration",
        exact: true,
      })
      .click();
    await expect(page.getByRole("alert")).toContainText("passed");
    await expectSettingsBounds(page);
    await page
      .getByRole("button", { name: "Scraper Pacing", exact: true })
      .click();
    await expect(
      page.getByLabel("JobsDB Burst size", { exact: true }),
    ).toHaveValue("44");
    await page
      .getByRole("button", { name: "Save JobsDB", exact: true })
      .click();
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Scraper Pacing", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByLabel("JobsDB Burst size", { exact: true }),
    ).toHaveValue("44");
    const jobsCard = page
      .locator(".scraper-pacing-card")
      .filter({ has: burst });
    await burst.fill("45");
    page.once("dialog", (dialog) => dialog.dismiss());
    const beforeRefusedReset = fixture.requests.length;
    await jobsCard
      .getByRole("button", { name: "Reset defaults", exact: true })
      .click();
    await expect(burst).toHaveValue("45");
    expect(fixture.requests.length).toBe(beforeRefusedReset);
    page.once("dialog", (dialog) => dialog.accept());
    await jobsCard
      .getByRole("button", { name: "Reset defaults", exact: true })
      .click();
    await expect(burst).toHaveValue("20");
    await expectSettingsBounds(page);
    expect(
      await page.evaluate(
        () => getComputedStyle(document.documentElement).fontSize,
      ),
    ).toBe(`${16 * scale}px`);
    await page.locator(".app-main").evaluate((element) => {
      element.scrollTop = 0;
    });
    await page.screenshot({
      path: `/tmp/job-scraper-settings-${width}.png`,
      fullPage: true,
    });
    await page.getByRole("link", { name: "Return to AI Enrichment" }).click();
    await expect(page).toHaveURL(/#ai\?run=older-failed/);
    await expect(
      page.getByText("Provider timed out", { exact: true }),
    ).toBeVisible();
    expect(
      fixture.requests.filter(
        (request) => request.path === "/api/settings/ai/test",
      ),
    ).toHaveLength(1);
    expect(errors).toEqual([]);
  });
}
