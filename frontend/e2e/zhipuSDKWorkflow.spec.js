import { expect } from "@playwright/test";
import { test } from "./routeLifecycle";
import {
  expectSettingsBounds,
  setSettingsTextSize,
} from "./settingsReflowAssertions";
import fs from "node:fs/promises";
import path from "node:path";

const api = process.env.VITE_PROXY_TARGET;
const research = process.env.ZHIPU_SDK_RESEARCH;
test.use({ timezoneId: "Asia/Hong_Kong" });

for (const width of [1366, 760, 320])
  for (const scale of [1, 2]) {
    test(`actual Zhipu SDK workflow ${width}/${scale * 100}`, async ({
      page,
      routes,
      request,
    }, testInfo) => {
      if (!api?.includes(":8013") || !research)
        throw new Error("Use owned Zhipu SDK runner");
      const get = async (endpoint) => {
        const response = await request.get(`${api}${endpoint}`);
        expect(response.ok()).toBe(true);
        return response.json();
      };
      const post = async (endpoint) => {
        const response = await request.post(`${api}${endpoint}`);
        expect(response.ok()).toBe(true);
        return response.json();
      };
      const errors = [],
        commands = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await routes.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
        const req = route.request(),
          url = new URL(req.url());
        if (!url.pathname.startsWith("/api/settings/"))
          throw new Error(`Unexpected UI API ${url.pathname}`);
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
      const jobs = page.getByRole("region", {
        name: "AI Enrichment saved runtime",
      });
      await expect(jobs.getByText("Ready", { exact: true })).toBeVisible();
      const before = await get("/api/settings/ai");
      expect(before.persisted_config.llm_provider).toBe("custom");
      const beforeCalls = (await get("/api/test/zhipu/state")).calls;
      const provider = page.getByRole("group", {
        name: "AI Enrichment provider",
        exact: true,
      });
      await provider
        .getByRole("button")
        .filter({ hasText: /^Zhipu/ })
        .click();
      const model = "glm-4-flash";
      await page
        .getByLabel("AI Enrichment API key", { exact: true })
        .fill("owned-zhipu-sdk-key");
      const testConfiguration = page.getByRole("button", {
        name: "Test AI Enrichment configuration",
        exact: true,
      });
      await testConfiguration.click();
      await expect(
        page.getByLabel("AI Enrichment draft test", { exact: true }),
      ).toContainText("Configuration test passed");
      await page
        .getByRole("button", { name: "Save settings", exact: true })
        .click();
      await expect(page.getByRole("alert")).toContainText(
        "AI runtime settings saved",
      );
      await expect(jobs.getByText("Ready", { exact: true })).toBeVisible();
      const saved = await get("/api/settings/ai");
      expect(saved.runtime_status.active_provider).toBe("zhipu");
      expect(saved.runtime_status.active_model).toBe(model);
      expect(saved.company_runtime_status).toEqual(
        before.company_runtime_status,
      );
      await post("/api/test/zhipu/hold");
      const pending = post("/api/test/insight/generate");
      let held, result;
      try {
        await expect
          .poll(async () => (await get("/api/test/zhipu/state")).entered)
          .toBe(true);
        const ping = await get("/api/test/zhipu/ping");
        held = await get("/api/test/zhipu/state");
        expect(held.expired).toBe(false);
        expect(held.released).toBe(false);
        expect(held.http_thread).not.toBe(ping.thread);
        expect(held.loop_thread).toBe(ping.thread);
        const refresh = page.getByRole("button", {
          name: "Refresh saved status",
          exact: true,
        });
        await refresh.click();
        await expect(refresh).toHaveAttribute("aria-busy", "false");
        await expect(refresh).toBeFocused();
        await expect(jobs.getByText("Ready", { exact: true })).toBeVisible();
        const stillHeld = await get("/api/test/zhipu/state");
        expect(stillHeld.expired).toBe(false);
        expect(stillHeld.released).toBe(false);
        expect(
          stillHeld.calls
            .slice(beforeCalls.length)
            .map(({ kind, model }) => ({ kind, model })),
        ).toEqual([
          { kind: "probe", model },
          { kind: "insight", model },
        ]);
      } finally {
        await post("/api/test/zhipu/release");
        result = await pending;
      }
      expect(result.result.status).toBe("success");
      expect(result.summary).toBe(`Generated by Zhipu SDK ${model}`);
      expect(result.model).toEqual({ provider: "zhipu", name: model });
      expect((await get(`/api/jobs/${result.id}`)).ai_summary).toBe(
        result.summary,
      );
      const afterCalls = (await get("/api/test/zhipu/state")).calls;
      expect(
        afterCalls
          .slice(beforeCalls.length)
          .map(({ kind, model }) => ({ kind, model })),
      ).toEqual([
        { kind: "probe", model },
        { kind: "insight", model },
      ]);
      expect(commands.map(({ method, path }) => [method, path])).toEqual([
        ["POST", "/api/settings/ai/test"],
        ["PUT", "/api/settings/ai"],
      ]);
      await expectSettingsBounds(page);
      await page.screenshot({
        path: path.join(
          research,
          `zhipu-${testInfo.project.name}-${width}-${scale * 100}.png`,
        ),
      });
      await page.reload();
      await expect(jobs.getByText("Ready", { exact: true })).toBeVisible();
      expect((await get("/api/settings/ai")).runtime_status.active_model).toBe(model);
      expect((await get("/api/test/zhipu/state")).calls).toEqual(afterCalls);
      expect(errors).toEqual([]);
      const workflowCommands = structuredClone(commands);
      // Restore the original custom profile by the ordinary explicit draft test
      // and save, retaining the starting contract of the original browser suites.
      await provider
        .getByRole("button")
        .filter({ hasText: /^Custom/ })
        .click();
      await testConfiguration.click();
      await expect(
        page.getByLabel("AI Enrichment draft test", { exact: true }),
      ).toContainText("Configuration test passed");
      await page
        .getByRole("button", { name: "Save settings", exact: true })
        .click();
      await expect(jobs.getByText("Ready", { exact: true })).toBeVisible();
      expect(
        (await get("/api/settings/ai")).runtime_status.active_provider,
      ).toBe("custom");
      await fs.writeFile(
        path.join(
          research,
          `zhipu-${testInfo.project.name}-${width}-${scale * 100}.json`,
        ),
        JSON.stringify(
          {
            held,
            before,
            saved,
            model,
            result,
            beforeCalls,
            afterCalls,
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
