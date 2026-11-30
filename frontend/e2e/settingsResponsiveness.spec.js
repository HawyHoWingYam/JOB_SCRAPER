import { expect } from "@playwright/test";
import { test } from "./routeLifecycle";
import {
  expectSettingsBounds,
  setSettingsTextSize,
} from "./settingsReflowAssertions";
import fs from "node:fs/promises";
import path from "node:path";

const api = process.env.VITE_PROXY_TARGET;
const research = process.env.SETTINGS_DISPATCH_RESEARCH;
test.use({ timezoneId: "Asia/Hong_Kong" });

for (const width of [1366, 760, 320])
  for (const scale of [1, 2]) {
    test(`actual Settings held SQL ${width}/${scale * 100}`, async ({
      page,
      routes,
      request,
    }, testInfo) => {
      if (!api?.includes(":8013") || !research)
        throw new Error("Use owned Settings dispatch runner");
      const command = async (endpoint, data) => {
        const response = await request.post(`${api}${endpoint}`, { data });
        expect(response.ok()).toBe(true);
        return response.json();
      };
      const get = async (endpoint) => {
        const response = await request.get(`${api}${endpoint}`);
        expect(response.ok()).toBe(true);
        return response.json();
      };
      const calls = [],
        errors = [],
        holds = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await routes.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
        const req = route.request(),
          url = new URL(req.url());
        if (!url.pathname.startsWith("/api/settings/"))
          throw new Error(`Unexpected UI API ${url.pathname}`);
        calls.push({ method: req.method(), path: url.pathname });
        const response = await route.fetch({
          url: `${api}${url.pathname}${url.search}`,
          maxRetries: 0,
        });
        await route.fulfill({ response });
      });
      await page.setViewportSize({ width, height: 900 });
      await setSettingsTextSize(page, scale);
      await page.goto("/#settings?section=ai-runtime&profile=jobs");
      const model = page.getByLabel("AI Enrichment Model", { exact: true });
      const companies = page.getByLabel("Companies Model", { exact: true });
      await expect(model).toBeVisible();
      const before = await get("/api/settings/ai");
      const oldModel = before.persisted_config.custom.model;
      const oldCompany = before.persisted_config.company_custom.model;
      const drafted = `dispatch-draft-${width}-${scale * 100}`;
      await model.fill(drafted);
      await companies.fill(`company-${drafted}`);
      const refresh = page.getByRole("button", {
        name: "Refresh saved status",
        exact: true,
      });
      await command("/api/test/dispatch/hold", { kind: "select" });
      try {
        await refresh.click();
        await expect
          .poll(async () => (await get("/api/test/dispatch/state")).entered)
          .toBe(true);
        await expect(refresh).toHaveAttribute("aria-busy", "true");
        await expect(refresh).toBeFocused();
        const ping = await get("/api/test/dispatch/ping");
        const pending = await get("/api/test/dispatch/state");
        expect(pending.expired).toBe(false);
        expect(pending.released).toBe(false);
        expect(pending.sql_thread).not.toBe(ping.thread);
        expect(pending.loop_thread).toBe(ping.thread);
        await expect(model).toHaveValue(drafted);
        await expect(companies).toHaveValue(`company-${drafted}`);
        holds.push({ operation: "GET", ...pending });
      } finally {
        await command("/api/test/dispatch/release");
      }
      await expect(refresh).toHaveAttribute("aria-busy", "false");
      await expect(
        page.getByText("Saved runtime ready", { exact: true }),
      ).toBeVisible();
      const afterRead = await get("/api/settings/ai");
      expect(afterRead.persisted_config).toEqual(before.persisted_config);
      expect(calls.every((item) => item.method === "GET")).toBe(true);

      await command("/api/test/dispatch/hold", { kind: "update" });
      const save = page.getByRole("button", {
        name: "Save settings",
        exact: true,
      });
      try {
        await save.click();
        await expect
          .poll(async () => (await get("/api/test/dispatch/state")).entered)
          .toBe(true);
        await expect(model).toBeDisabled();
        const ping = await get("/api/test/dispatch/ping");
        const pending = await get("/api/test/dispatch/state");
        expect(pending.expired).toBe(false);
        expect(pending.released).toBe(false);
        expect(pending.sql_thread).not.toBe(ping.thread);
        holds.push({ operation: "PUT", ...pending });
      } finally {
        await command("/api/test/dispatch/release");
      }
      await expect(page.getByRole("alert")).toContainText(
        "AI runtime settings saved",
      );
      await expect(model).toBeEnabled();
      const saved = await get("/api/settings/ai");
      expect(saved.persisted_config.custom.model).toBe(drafted);
      expect(saved.persisted_config.company_custom.model).toBe(
        `company-${drafted}`,
      );
      expect(saved.runtime_status.requires_test).toBe(true);
      expect(saved.company_runtime_status.requires_test).toBe(true);
      expect(calls.filter((item) => item.method !== "GET")).toEqual([
        { method: "PUT", path: "/api/settings/ai" },
      ]);
      await expectSettingsBounds(page);
      await refresh.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: path.join(
          research,
          `dispatch-${testInfo.project.name}-${width}-${scale * 100}.png`,
        ),
      });
      await page.reload();
      await expect(model).toHaveValue(drafted);
      expect((await get("/api/settings/ai")).persisted_config).toEqual(
        saved.persisted_config,
      );
      expect(errors).toEqual([]);
      const recoveryCalls = structuredClone(calls);

      // Restore the prior ready profiles so original Settings scenarios keep their
      // actual starting contract. Test only through existing explicit operations.
      await model.fill(oldModel);
      await companies.fill(oldCompany);
      await save.click();
      await expect(page.getByRole("alert")).toContainText(
        "AI runtime settings saved",
      );
      await page
        .getByRole("button", {
          name: "Test AI Enrichment configuration",
          exact: true,
        })
        .click();
      await expect(
        page
          .getByRole("region", { name: "AI Enrichment saved runtime" })
          .getByText("Ready", { exact: true }),
      ).toBeVisible();
      await page
        .getByRole("button", {
          name: "Test Companies configuration",
          exact: true,
        })
        .click();
      await expect(
        page.getByText("Saved runtime ready", { exact: true }),
      ).toBeVisible();
      expect((await get("/api/settings/ai")).runtime_status.is_ready).toBe(
        true,
      );
      expect(
        (await get("/api/settings/ai")).company_runtime_status.is_ready,
      ).toBe(true);
      await fs.writeFile(
        path.join(
          research,
          `dispatch-${testInfo.project.name}-${width}-${scale * 100}.json`,
        ),
        JSON.stringify(
          { holds, recoveryCalls, calls, errors, before, afterRead, saved },
          null,
          2,
        ),
      );
    });
  }
