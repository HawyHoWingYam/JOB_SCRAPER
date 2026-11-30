import { expect } from "@playwright/test";
import { test } from "./routeLifecycle";
import fs from "node:fs/promises";
import path from "node:path";

const api = process.env.VITE_PROXY_TARGET;
const artifacts = process.env.AI_RUN_DISPATCH_RESEARCH;

for (const [width, scale] of [[1366, 1], [320, 2]]) {
  for (const phase of ["claim", "preflight", "start", "finish", "final"]) {
    test(`actual AI worker run ${phase} remains responsive at ${width}/${scale * 100}`, async ({ page, routes, request }, testInfo) => {
      if (!api?.includes(":8013") || !artifacts) throw new Error("Use owned AI run runner");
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
      const seeded = await post(`/api/test/run/prepare/${phase}`);
      const errors = [], commands = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await routes.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
        const req = route.request(), url = new URL(req.url());
        if (req.method() !== "GET") commands.push({ path: url.pathname, method: req.method(), body: req.postDataJSON() });
        const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
        await route.fulfill({ response });
      });
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((value) => {
        const apply = () => document.documentElement?.style.setProperty("font-size", `${16 * value}px`);
        apply();
        document.addEventListener("DOMContentLoaded", apply, { once: true });
      }, scale);
      await page.goto("/#ai");
      await page.getByLabel("Manual Entry", { exact: true }).check();
      const runAction = page.getByRole("button", { name: "Run 2 filtered jobs", exact: true });
      await expect(runAction).toBeEnabled();
      const receipt = page.waitForResponse((response) => response.url().endsWith("/api/ai/runs") && response.request().method() === "POST");
      let run, held;
      try {
        await runAction.click();
        const accepted = await receipt;
        expect(accepted.ok()).toBe(true);
        run = await accepted.json();
        expect([...run.job_ids].sort()).toEqual([...seeded.ids].sort());
        await expect.poll(async () => (await get("/api/test/run/state")).entered).toBe(true);
        held = await get("/api/test/run/state");
        expect(held.expired).toBe(false);
        expect(held.released).toBe(false);
        expect(held.threads).toHaveLength(1);
        expect(held.threads[0]).not.toBe(held.loop_thread);
        const inspected = await get(`/api/ai/runs/${run.id}`);
        expect(["running", "pending"]).toContain(inspected.status);
        expect(inspected.total_items).toBe(2);
        const refresh = page.getByRole("button", { name: "Refresh AI console", exact: true });
        await expect(refresh).toHaveAttribute("aria-busy", "false");
        const monitorRead = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/ai/runs" && new URL(response.url()).searchParams.get("monitor") === "true");
        await refresh.click();
        expect((await monitorRead).ok()).toBe(true);
        await expect(refresh).toHaveAttribute("aria-busy", "false");
        await expect(page.getByRole("link", { name: `Inspect submitted run ${run.id}`, exact: true })).toBeVisible();
        await expect(page.getByLabel("Manual Entry", { exact: true })).toBeChecked();
        expect((await get("/api/test/run/state")).expired).toBe(false);
      } finally {
        await post("/api/test/run/release");
      }
      await expect.poll(async () => (await get(`/api/ai/runs/${run.id}`)).status).toBe("completed");
      await page.getByRole("link", { name: `Inspect submitted run ${run.id}`, exact: true }).click();
      const inspection = page.getByRole("region", { name: `Inspect run ${run.id}`, exact: true });
      await expect(inspection).toContainText("2 succeeded");
      const items = await get(`/api/ai/runs/${run.id}/items`);
      expect(items.items).toHaveLength(2);
      expect(items.items.every((item) => item.status === "completed" && item.attempt_count === 1)).toBe(true);
      const details = await Promise.all(seeded.ids.map((id) => get(`/api/jobs/${id}`)));
      for (const detail of details) {
        expect(detail.ai_summary).toBe(`Published ${detail.title}`);
        expect(detail.job_intelligence_freshness).toBe("current");
      }
      const after = await get("/api/test/run/state");
      expect(after.calls).toHaveLength(2);
      const runCommands = commands.filter((command) => command.path !== "/api/ai/pending/preview");
      expect(runCommands).toHaveLength(1);
      expect(runCommands[0]).toMatchObject({ path: "/api/ai/runs", method: "POST", body: { all_pending_acknowledged: false, filters: { source_sites: ["manual"] } } });
      expect(errors).toEqual([]);
      await inspection.scrollIntoViewIfNeeded();
      const main = await page.locator(".app-main").evaluate((element) => ({ client: element.clientWidth, scroll: element.scrollWidth }));
      expect(main.scroll).toBeLessThanOrEqual(main.client + 1);
      const filename = `${testInfo.project.name}-${phase}-${width}-${scale * 100}`;
      await page.screenshot({ path: path.join(artifacts, filename + ".png") });
      await fs.writeFile(path.join(artifacts, filename + ".json"), JSON.stringify({ seeded, held, run, items, details, after, commands, errors, main }, null, 2));
    });
  }
}
