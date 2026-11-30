import { expect } from "@playwright/test";
import { test } from "./routeLifecycle";
import {
  expectSettingsBounds,
  setSettingsTextSize,
} from "./settingsReflowAssertions";
import fs from "node:fs/promises";
import path from "node:path";

const api = process.env.VITE_PROXY_TARGET;
const research = process.env.PROBE_DISPATCH_RESEARCH;
test.use({ timezoneId: "Asia/Hong_Kong" });

for (const width of [1366, 760, 320])
  for (const scale of [1, 2]) {
    test(`actual Settings probe SQL ${width}/${scale * 100}`, async ({
      page,
      routes,
      request,
    }, testInfo) => {
      if (!api?.includes(":8013") || !research)
        throw new Error("Use owned probe SQL runner");
      const get = async (endpoint) => {
        const response = await request.get(`${api}${endpoint}`);
        expect(response.ok()).toBe(true);
        return response.json();
      };
      const post = async (endpoint, data) => {
        const response = await request.post(`${api}${endpoint}`, { data });
        expect(response.ok()).toBe(true);
        return response.json();
      };
      const commands = [],
        errors = [],
        holds = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await routes.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
        const req = route.request(),
          url = new URL(req.url());
        if (!url.pathname.startsWith("/api/settings/"))
          throw new Error(`Unexpected UI ${url.pathname}`);
        if (req.method() !== "GET")
          commands.push({
            method: req.method(),
            path: url.pathname,
            body: req.postDataJSON(),
          });
        const response = await route.fetch({
          url: `${api}${url.pathname}${url.search}`,
          maxRetries: 0,
        });
        await route.fulfill({ response });
      });
      await page.setViewportSize({ width, height: 900 });
      await setSettingsTextSize(page, scale);
      await page.goto("/#settings?section=ai-runtime&profile=jobs");
      const jobs = page.getByLabel("AI Enrichment Model", { exact: true });
      const companies = page.getByLabel("Companies Model", { exact: true });
      await expect(jobs).toBeVisible();
      const before = await get("/api/settings/ai");
      const draftJob = `probe-draft-${width}-${scale * 100}`,
        draftCompany = `company-${draftJob}`;
      await jobs.fill(draftJob);
      await companies.fill(draftCompany);
      const refresh = page.getByRole("button", {
        name: "Refresh saved status",
        exact: true,
      });
      for (const scope of ["jobs", "companies"]) {
        const label = scope === "jobs" ? "AI Enrichment" : "Companies";
        const testConfiguration = page.getByRole("button", {
          name: `Test ${label} configuration`,
          exact: true,
        });
        const feedback = page.getByLabel(`${label} draft test`, {
          exact: true,
        });
        for (const [kind, failed] of [
          ["select", false],
          ["update", false],
          ["update", true],
        ]) {
          await post("/api/test/settings-control", {
            failed_scope: failed ? scope : null,
            search_mode: "passed",
          });
          const callsBefore = (await get("/api/test/settings-state")).calls;
          const commandCount = commands.length;
          await post("/api/test/probe/hold", { kind });
          try {
            await testConfiguration.click();
            await expect
              .poll(async () => (await get("/api/test/probe/state")).entered)
              .toBe(true);
            const held = await get("/api/test/probe/state"),
              ping = await get("/api/test/probe/ping");
            expect(held.expired).toBe(false);
            expect(held.released).toBe(false);
            expect(held.sql_thread).not.toBe(ping.thread);
            expect(held.loop_thread).toBe(ping.thread);
            await expect(
              page.getByRole("button", { name: "Testing...", exact: true }),
            ).toBeDisabled();
            await expect(refresh).toBeDisabled();
            await expect(jobs).toHaveValue(draftJob);
            await expect(companies).toHaveValue(draftCompany);
            const saved = await get("/api/settings/ai");
            expect(saved.persisted_config).toEqual(before.persisted_config);
            const during = await get("/api/test/probe/state");
            expect(during.expired).toBe(false);
            expect(during.released).toBe(false);
            expect(
              commands
                .slice(commandCount)
                .map(({ method, path }) => [method, path]),
            ).toEqual([["POST", "/api/settings/ai/test"]]);
            if (kind === "select")
              expect((await get("/api/test/settings-state")).calls).toEqual(
                callsBefore,
              );
            holds.push({ scope, failed, held, saved, callsBefore });
          } finally {
            await post("/api/test/probe/release");
          }
          await expect(feedback).toContainText(
            failed ? "Configuration test failed" : "Configuration test passed",
          );
          await expect(refresh).toBeEnabled();
          await expect(feedback).toBeFocused();
          await expect(jobs).toHaveValue(draftJob);
          await expect(companies).toHaveValue(draftCompany);
          const after = await get("/api/settings/ai");
          expect(after.persisted_config).toEqual(before.persisted_config);
          const status =
            scope === "jobs"
              ? after.runtime_status
              : after.company_runtime_status;
          expect(status.last_test_status).toBe(failed ? "failed" : "passed");
          expect(status.requires_test).toBe(true);
          if (failed) {
            await post("/api/test/settings-control", {
              failed_scope: null,
              search_mode: "passed",
            });
            await testConfiguration.click();
            await expect(feedback).toContainText("Configuration test passed");
            await expect(refresh).toBeEnabled();
          }
        }
      }
      const probeCommands = structuredClone(commands);
      expect(probeCommands).toHaveLength(8);
      expect(
        probeCommands.every(
          (item) =>
            item.method === "POST" && item.path === "/api/settings/ai/test",
        ),
      ).toBe(true);
      await page
        .getByRole("button", { name: "Save settings", exact: true })
        .click();
      await expect(
        page.getByText("Saved runtime ready", { exact: true }),
      ).toBeVisible();
      const saved = await get("/api/settings/ai");
      expect(saved.persisted_config.custom.model).toBe(draftJob);
      expect(saved.persisted_config.company_custom.model).toBe(draftCompany);
      expect(saved.runtime_status.is_ready).toBe(true);
      expect(saved.company_runtime_status.is_ready).toBe(true);
      await expectSettingsBounds(page);
      await refresh.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: path.join(
          research,
          `probe-${testInfo.project.name}-${width}-${scale * 100}.png`,
        ),
      });
      await page.reload();
      await expect(jobs).toHaveValue(draftJob);
      await expect(companies).toHaveValue(draftCompany);
      await expect(
        page.getByText("Saved runtime ready", { exact: true }),
      ).toBeVisible();
      expect(errors).toEqual([]);
      const workflowCommands = structuredClone(commands);
      // Explicitly restore both profiles for adjacent real SDK/runtime suites.
      await jobs.fill(before.persisted_config.custom.model);
      await companies.fill(before.persisted_config.company_custom.model);
      for (const label of ["AI Enrichment", "Companies"]) {
        await page
          .getByRole("button", {
            name: `Test ${label} configuration`,
            exact: true,
          })
          .click();
        await expect(
          page.getByLabel(`${label} draft test`, { exact: true }),
        ).toContainText("Configuration test passed");
        await expect(refresh).toBeEnabled();
      }
      await page
        .getByRole("button", { name: "Save settings", exact: true })
        .click();
      await expect(
        page.getByText("Saved runtime ready", { exact: true }),
      ).toBeVisible();
      const restored = await get("/api/settings/ai");
      expect(restored.persisted_config).toEqual(before.persisted_config);
      await fs.writeFile(
        path.join(
          research,
          `probe-${testInfo.project.name}-${width}-${scale * 100}.json`,
        ),
        JSON.stringify(
          {
            before,
            holds,
            saved,
            restored,
            workflowCommands,
            commands,
            errors,
          },
          null,
          2,
        ),
      );
    });
  }
