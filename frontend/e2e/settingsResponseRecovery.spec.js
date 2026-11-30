import { expect } from "@playwright/test";
import { test } from "./routeLifecycle";
import {
  expectSettingsBounds,
  setSettingsTextSize,
} from "./settingsReflowAssertions";
import fs from "node:fs/promises";
import path from "node:path";

const api = process.env.VITE_PROXY_TARGET;
const research = process.env.SETTINGS_RESPONSE_RESEARCH;
test.use({ timezoneId: "Asia/Hong_Kong" });

for (const width of [1366, 760, 320])
  for (const scale of [1, 2]) {
    test(`actual Settings damaged response recovery ${width}px ${scale * 100}%`, async ({
      page,
      routes,
      request,
    }, testInfo) => {
      if (!api?.includes(":8013") || !research)
        throw new Error("Use owned Settings response runner");
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      const control = await request.post(`${api}/api/test/settings-control`, {
        data: { failed_scope: null, search_mode: "passed" },
      });
      expect(control.ok()).toBe(true);
      const state = async () => {
        const response = await request.get(
          `${api}/api/test/settings-response-state`,
        );
        expect(response.ok()).toBe(true);
        return response.json();
      };
      const before = await state(),
        errors = [],
        calls = [];
      page.on("pageerror", (error) => errors.push(error.message));
      let damage = "initial";
      await routes.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
        const req = route.request(),
          url = new URL(req.url());
        if (!url.pathname.startsWith("/api/settings/"))
          throw new Error(`Unexpected API ${url.pathname}`);
        const body = req.postDataJSON();
        calls.push({
          path: url.pathname,
          method: req.method(),
          model: body?.custom_model,
          companyModel: body?.company_custom_model,
        });
        const response = await route.fetch({
          url: `${api}${url.pathname}${url.search}`,
          maxRetries: 0,
        });
        if (url.pathname === "/api/settings/ai" && response.ok() && damage) {
          const value = await response.json();
          if (damage === "initial") value.provider_catalog.providers[0] = null;
          if (damage === "refresh") value.runtime_status.last_test_error = {};
          if (damage === "save" && req.method() === "PUT")
            value.provider_catalog.providers[0].label = {};
          return route.fulfill({ response, json: value });
        }
        return route.fulfill({ response });
      });

      await setSettingsTextSize(page, scale);
      await page.goto("/#settings?section=ai-runtime&profile=jobs");
      await expect(page.getByRole("alert")).toContainText(
        "Saved runtime response is incomplete.",
      );
      expect((await state()).sha256).toBe(before.sha256);
      damage = null;
      await page
        .getByRole("button", { name: "Retry loading settings", exact: true })
        .click();
      const jobs = page.getByRole("region", {
        name: "AI Enrichment saved runtime",
      });
      const companies = page.getByRole("region", {
        name: "Companies saved runtime",
      });
      await expect(jobs.getByText("Ready", { exact: true })).toBeVisible();
      await expect(companies.getByText("Ready", { exact: true })).toBeVisible();
      const model = page.getByLabel("AI Enrichment Model", { exact: true });
      const company = page.getByLabel("Companies Model", { exact: true });
      const key = page.getByLabel("AI Enrichment API key", { exact: true });
      const id = `${width}-${scale * 100}`,
        submitted = `submitted-settings-${id}`;
      await model.fill(submitted);
      await company.fill(`company-${submitted}`);
      await key.fill(`owned-draft-key-${id}`);
      damage = "refresh";
      const refresh = page.getByRole("button", {
        name: "Refresh saved status",
        exact: true,
      });
      await refresh.click();
      await expect(page.getByRole("alert")).toContainText(
        "Could not refresh saved runtime status: Saved runtime response is incomplete.",
      );
      await expect(
        page.getByText("Saved runtime ready", { exact: true }),
      ).toHaveCount(0);
      await expect(model).toHaveValue(submitted);
      await expect(company).toHaveValue(`company-${submitted}`);
      await expect(key).toHaveValue(`owned-draft-key-${id}`);
      const afterDamagedRead = await state();
      expect(afterDamagedRead.sha256).toBe(before.sha256);
      expect(afterDamagedRead.probes).toEqual(before.probes);
      expect(
        afterDamagedRead.requests
          .slice(before.requests.length)
          .every((value) => value.method === "GET"),
      ).toBe(true);

      damage = null;
      await refresh.click();
      await expect(
        page.getByText("Saved runtime ready", { exact: true }),
      ).toBeVisible();
      damage = "save";
      await page
        .getByRole("button", { name: "Save settings", exact: true })
        .click();
      await expect(
        page.getByText("Save not confirmed", { exact: true }),
      ).toBeVisible();
      await expect(model).toHaveValue(submitted);
      await expect(key).toHaveValue(`owned-draft-key-${id}`);
      const committed = await state();
      expect(committed.facts.custom_model).toBe(submitted);
      expect(committed.facts.company_custom_model).toBe(`company-${submitted}`);
      expect(committed.facts.jobs_last_test_status).toBe("untested");
      expect(committed.facts.companies_last_test_status).toBe("untested");
      expect(committed.probes).toEqual(before.probes);
      expect(calls.filter((value) => value.method === "PUT")).toEqual([
        {
          path: "/api/settings/ai",
          method: "PUT",
          model: submitted,
          companyModel: `company-${submitted}`,
        },
      ]);
      expect(calls.filter((value) => value.method === "POST")).toEqual([]);

      await model.fill(`later-draft-${id}`);
      damage = null;
      await refresh.click();
      await expect(jobs.getByText("Needs test", { exact: true })).toBeVisible();
      await expect(model).toHaveValue(`later-draft-${id}`);
      await expect(key).toHaveValue(`owned-draft-key-${id}`);
      const inspected = await state();
      expect(inspected.sha256).toBe(committed.sha256);
      expect(inspected.probes).toEqual(before.probes);
      expect(calls.filter((value) => value.method !== "GET")).toHaveLength(1);
      await expectSettingsBounds(page);
      await refresh.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: path.join(
          research,
          `${testInfo.project.name}-${id}-recovery.png`,
        ),
      });

      // Complete the ordinary explicit test flow for the now-saved profiles.
      await page
        .getByRole("button", { name: "Discard changes", exact: true })
        .click();
      await expect(model).toHaveValue(submitted);
      await page
        .getByRole("button", {
          name: "Test AI Enrichment configuration",
          exact: true,
        })
        .click();
      await expect(jobs.getByText("Ready", { exact: true })).toBeVisible();
      await page
        .getByRole("button", {
          name: "Test Companies configuration",
          exact: true,
        })
        .click();
      await expect(companies.getByText("Ready", { exact: true })).toBeVisible();
      await expect(
        page.getByText("Saved runtime ready", { exact: true }),
      ).toBeVisible();
      const completed = await state();
      expect(completed.probes.slice(before.probes.length)).toEqual([
        { scope: "jobs", kind: "model" },
        { scope: "companies", kind: "model" },
        { scope: "companies", kind: "search" },
      ]);
      expect(
        completed.requests
          .slice(before.requests.length)
          .filter((value) => value.method !== "GET"),
      ).toEqual([
        { method: "PUT", path: "/api/settings/ai", status: 200 },
        { method: "POST", path: "/api/settings/ai/test", status: 200 },
        { method: "POST", path: "/api/settings/ai/test", status: 200 },
      ]);
      await page.reload();
      await expect(jobs.getByText("Ready", { exact: true })).toBeVisible();
      await expect(companies.getByText("Ready", { exact: true })).toBeVisible();
      await expect(model).toHaveValue(submitted);
      await expect(key).toHaveValue("");
      expect((await state()).sha256).toBe(completed.sha256);
      expect(errors).toEqual([]);
      await fs.writeFile(
        path.join(research, `${testInfo.project.name}-${id}.json`),
        JSON.stringify(
          {
            before,
            afterDamagedRead,
            committed,
            inspected,
            completed,
            calls,
            errors,
          },
          null,
          2,
        ),
      );
    });
  }
