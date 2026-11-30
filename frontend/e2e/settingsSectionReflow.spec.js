import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import {
  expectSettingsBounds,
  expectSettingsDestination,
  setSettingsTextSize,
} from "./settingsReflowAssertions";

const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

for (const width of [1366, 760, 320])
  for (const scale of [1, 2]) {
    test(`Settings actual read-only focus and reflow at ${width}/${scale * 100}%`, async ({
      page,
    }) => {
      test.skip(
        !process.env.SETTINGS_READONLY_API_URL,
        "Explicit populated read-only API required",
      );
      const target = process.env.SETTINGS_READONLY_API_URL;
      const baseline = await page.request.get(`${target}/api/settings/ai`);
      expect(baseline.ok()).toBe(true);
      const before = digest(await baseline.json());
      const mutations = [];
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.route("**/api/**", (route) => {
        if (route.request().method() !== "GET") {
          mutations.push({
            method: route.request().method(),
            path: new URL(route.request().url()).pathname,
          });
          return route.fulfill({
            status: 405,
            json: { detail: "Read-only verification" },
          });
        }
        return route.continue();
      });
      await page.setViewportSize({ width, height: 900 });
      await setSettingsTextSize(page, scale);
      const read = page.waitForResponse(
        (response) => new URL(response.url()).pathname === "/api/settings/ai",
      );
      await page.goto("/#settings?section=ai-runtime&profile=companies");
      expect(digest(await (await read).json())).toBe(before);
      await expect(
        page.getByRole("region", {
          name: "Companies saved runtime",
          exact: true,
        }),
      ).toBeVisible();
      await expectSettingsDestination(page, "companies");
      await expectSettingsBounds(page);
      const initialHash = new URL(page.url()).hash;
      for (const [id, label] of [
        ["jobs", "AI Enrichment profile"],
        ["companies", "Companies profile"],
        ["throughput", "Throughput"],
      ]) {
        const button = page
          .getByRole("navigation", { name: "Runtime configuration sections" })
          .getByRole("button", { name: label, exact: true });
        await button.focus();
        await page.keyboard.press("Enter");
        await expectSettingsDestination(page, id);
        expect(new URL(page.url()).hash).toBe(initialHash);
      }
      // Local drafts and native controls; no test/save command is sent.
      await page
        .getByRole("group", { name: "AI Enrichment provider", exact: true })
        .getByRole("button", { name: /^Custom\b/ })
        .click();
      const model = page.getByLabel("AI Enrichment Model", { exact: true });
      const draft = "Mixed中文-long-settings-draft-without-spaces-0123456789";
      await model.fill(draft);
      const format = page.getByLabel("AI Enrichment API Format", {
        exact: true,
      });
      await format.focus();
      await page.keyboard.press("a");
      await expect(format).toHaveValue("anthropic");
      expect(
        await format.evaluate((element) => getComputedStyle(element).fontSize),
      ).toBe(`${14 * scale}px`);
      await expectSettingsBounds(page);
      await format.focus();
      await page.keyboard.press("o");
      const selectedLabel = await format
        .locator("option:checked")
        .textContent();
      await expect(
        page
          .getByText(`Selected format: ${selectedLabel}`, { exact: true })
          .first(),
      ).toBeVisible();
      await expectSettingsBounds(page);
      await page
        .getByRole("button", { name: "Scraper Pacing", exact: true })
        .click();
      const burst = page.getByLabel("JobsDB Burst size", { exact: true });
      await expect(burst).toBeVisible();
      const savedBurst = await burst.inputValue();
      await burst.fill("44");
      await expectSettingsBounds(page);
      await page
        .getByRole("button", { name: "AI Runtime", exact: true })
        .click();
      await expect(model).toHaveValue(draft);
      await page
        .getByRole("button", { name: "Discard changes", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Scraper Pacing", exact: true })
        .click();
      await expect(burst).toHaveValue("44");
      await page
        .getByRole("button", { name: "Discard JobsDB changes", exact: true })
        .click();
      await expect(burst).toHaveValue(savedBurst);
      await page.reload();
      await expect(burst).toHaveValue(savedBurst);
      await expectSettingsBounds(page);
      expect(
        await page.evaluate(
          () => getComputedStyle(document.documentElement).fontSize,
        ),
      ).toBe(`${16 * scale}px`);
      expect(mutations).toEqual([]);
      expect(errors).toEqual([]);
      const after = await page.request.get(`${target}/api/settings/ai`);
      expect(after.ok()).toBe(true);
      expect(digest(await after.json())).toBe(before);
    });
  }
