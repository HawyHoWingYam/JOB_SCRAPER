import { test, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

const api = process.env.DASHBOARD_READ_API;
const evidenceDir = process.env.DASHBOARD_EVIDENCE_DIR;
const pathOf = (response) => new URL(response.url()).pathname;
const count = (value) => Number(value).toLocaleString("en-US");

async function guardReads(page) {
  const calls = [], blocked = [];
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    calls.push({ method: request.method(), path });
    if (request.method() !== "GET" && !(request.method() === "POST" && ["/api/jobs/search", "/api/jobs/search/facets"].includes(path))) {
      blocked.push({ method: request.method(), path });
      await route.abort();
      return;
    }
    await route.continue();
  });
  return { calls, blocked };
}

async function loaded(page) {
  await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Refresh", exact: true })).toBeEnabled();
}

async function geometry(page) {
  return page.locator("main").evaluate((main) => {
    const badText = [], splitWords = [];
    const selectors = ".dashboard-header, .dashboard-overview-panel, .dashboard-telemetry-panel, .dashboard-manual-panel, .dashboard-chart-panel, .dashboard-chart-badge, .skill-chart-row, .dashboard-container button";
    const nodes = [...main.querySelectorAll(selectors)];
    for (const element of nodes) {
      const bounds = element.getBoundingClientRect();
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!node.textContent.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        if ([...range.getClientRects()].some((r) => r.width && (r.left < bounds.left - 1 || r.right > bounds.right + 1))) badText.push(node.textContent.trim());
        for (const match of node.textContent.matchAll(/[A-Za-z]{4,}/g)) {
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          if ([...range.getClientRects()].filter((r) => r.width && r.height).length > 1) splitWords.push(match[0]);
        }
      }
    }
    const rect = main.getBoundingClientRect();
    return {
      mainClient: main.clientWidth, mainScroll: main.scrollWidth,
      documentWidth: document.documentElement.scrollWidth, viewport: innerWidth,
      badText, splitWords,
      buttons: [...main.querySelectorAll(".dashboard-container button")].map((e) => ({text: e.textContent.trim(), font: parseFloat(getComputedStyle(e).fontSize), height: e.getBoundingClientRect().height})),
      failureOffset: main.querySelector('[aria-label="Failed AI Jobs"]').getBoundingClientRect().top - rect.top,
    };
  });
}

async function retain(page, name, data) {
  if (!evidenceDir) return;
  await mkdir(evidenceDir, { recursive: true });
  await writeFile(`${evidenceDir}/${name}.json`, JSON.stringify(data, null, 2) + "\n");
  await page.screenshot({ path: `${evidenceDir}/${name}.png` });
}

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Dashboard explains actual populations and opens existing read workflows at ${width}px ${scale * 100}%`, async ({ page, request }) => {
    test.skip(!api, "Opt in to the actual public read-only API with DASHBOARD_READ_API.");
    await page.setViewportSize({ width, height: 900 });
    const guard = await guardReads(page);
    const statsResponse = await request.get(`${api}/api/stats/overview`);
    const aiResponse = await request.get(`${api}/api/ai/overview`);
    const skillsResponse = await request.get(`${api}/api/stats/skills?limit=30`);
    expect([statsResponse.status(), aiResponse.status(), skillsResponse.status()]).toEqual([200, 200, 200]);
    const stats = await statsResponse.json(), ai = await aiResponse.json(), skills = await skillsResponse.json();
    await page.goto("/#dashboard");
    await page.evaluate((scale) => { document.documentElement.style.fontSize = `${scale * 100}%`; }, scale);
    await loaded(page);
    const corpus = page.getByRole("region", { name: "Operations snapshot" });
    await expect(corpus.getByRole("article", { name: "Retained Jobs" }).locator("strong")).toHaveText(count(stats.total_jobs));
    await expect(corpus.getByRole("article", { name: "AI-eligible Jobs" }).locator("strong")).toHaveText(count(stats.ai_eligible_jobs));
    await expect(corpus.getByRole("article", { name: "Recorded enrichment" }).locator("strong")).toHaveText(stats.ai_eligible_jobs ? `${count(stats.eligible_enriched_jobs)} / ${count(stats.ai_eligible_jobs)}` : "N/A");
    await expect(corpus).toContainText("Recorded enrichment and pending Jobs can overlap");
    await expect(corpus.locator(".dashboard-pending-action strong")).toHaveText(count(stats.pending_enrichment));
    await expect(corpus).toContainText("Excludes Jobs already reserved for a run.");
    await expect(page.getByText("Pending share", { exact: true })).toHaveCount(0);
    const failed = page.getByRole("article", { name: "Failed AI Jobs" });
    await expect(failed.locator("strong")).toHaveText(count(ai.failed_jobs));
    await expect(failed).toContainText(ai.failed_jobs ? "latest run attempt failed" : "No failed Jobs.");
    await expect(page.getByRole("article", { name: "Active AI runs" }).locator("strong")).toHaveText(count(ai.active_runs));
    const bounds = await geometry(page);
    await retain(page, `actual-${width}-${scale}`, { stats, ai, skills, bounds, guard });
    expect(bounds.mainScroll).toBeLessThanOrEqual(bounds.mainClient + 1);
    expect(bounds.documentWidth).toBeLessThanOrEqual(width);
    expect(bounds.badText).toEqual([]);
    expect(bounds.splitWords).toEqual([]);
    for (const button of bounds.buttons) {
      expect(button.font, button.text).toBe(14 * scale);
      expect(button.height, button.text).toBeGreaterThanOrEqual(44);
    }
    if (stats.pending_enrichment) {
      await page.getByRole("button", { name: "Preview pending Jobs" }).click();
      await expect(page).toHaveURL(/#ai$/);
      await expect(page.getByRole("heading", { name: "AI Enrichment", exact: true })).toBeVisible();
      await page.goBack(); await loaded(page);
    }
    const historyResponse = page.waitForResponse((r) => pathOf(r) === "/api/ai/runs" && new URL(r.url()).searchParams.get("limit") === "20");
    await page.getByRole("article", { name: "Failed AI Jobs" }).getByRole("button", { name: "Open AI Enrichment" }).click();
    const historyRead = await historyResponse;
    expect(historyRead.status()).toBe(200);
    const history = await historyRead.json();
    await expect(page).toHaveURL(/#ai$/);
    await expect(page.getByRole("region", { name: "Run history and inspection" })).toBeVisible();
    const run = history.runs.find((run) => run.failed_items > 0);
    if (run) {
      const itemsResponse = page.waitForResponse((r) => pathOf(r) === `/api/ai/runs/${run.id}/items`);
      await page.getByRole("link", { name: run.id, exact: true }).click();
      const itemsRead = await itemsResponse;
      expect(itemsRead.status()).toBe(200);
      const items = await itemsRead.json();
      expect(items.items.length).toBe(run.failed_items);
      expect(items.items.every((item) => item.status === "failed")).toBe(true);
      await expect(page.getByRole("region", { name: `Inspect run ${run.id}` })).toBeVisible();
      await retain(page, `inspection-${width}-${scale}`, { runId: run.id, runStatus: run.status, failedItems: items.items.length, statuses: [...new Set(items.items.map((item) => item.status))] });
      await page.goBack();
    }
    await page.goBack(); await loaded(page);
    await page.getByRole("button", { name: "Review Manual Jobs" }).click();
    await expect(page).toHaveURL(/#jobs\?source_site=manual$/);
    await expect(page.getByRole("heading", { name: "Job Browser", exact: true })).toBeVisible();
    await page.goBack(); await loaded(page);
    const skill = skills.skills.find((skill) => skill.code && skill.name);
    if (skill) {
      await page.getByRole("button", { name: `Browse retained Jobs matched to ${skill.name}`, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`#jobs\\?skill_ids=${encodeURIComponent(skill.code)}$`));
      await expect(page.getByRole("heading", { name: "Job Browser", exact: true })).toBeVisible();
      await page.goBack(); await loaded(page);
    }
    expect(guard.blocked).toEqual([]);
    await retain(page, `navigation-${width}-${scale}`, { guard, inspectedRunId: run?.id, selectedSkill: skill?.code });
  });
}

for (const width of [1366, 760, 320]) {
  test(`Dashboard names stale sections and retries the actual independent read at ${width}px`, async ({ page }) => {
    test.skip(!api, "Opt in to actual public reads with DASHBOARD_READ_API.");
    await page.setViewportSize({ width, height: 900 });
    const guard = await guardReads(page);
    let fail = false, delivered;
    await page.route("**/api/ai/overview", async (route) => {
      const response = await route.fetch({ maxRetries: 0 });
      expect(response.status()).toBe(200); delivered = await response.json();
      if (fail) await route.fulfill({status: 503, json: {detail: "Controlled AI delivery failure"}});
      else await route.fulfill({ response });
    });
    await page.goto("/#dashboard"); await loaded(page);
    const failed = page.getByRole("article", { name: "Failed AI Jobs" });
    await expect(failed.locator("strong")).toHaveText(count(delivered.failed_jobs));
    fail = true;
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(page.locator(".dashboard-refresh-status")).toHaveText("Refresh completed. Stale: AI run telemetry.");
    const telemetry = page.getByRole("region", { name: "AI run telemetry" });
    await expect(telemetry.getByRole("alert")).toContainText("Last successful update:");
    await expect(failed.locator("strong")).toHaveText(count(delivered.failed_jobs));
    await expect(page.getByRole("list", { name: "Dashboard data status" }).locator("li").filter({hasText: "Operational overview"})).toContainText("Current");
    await retain(page, `stale-${width}`, { delivered, guard });
    const overviewRequests = guard.calls.filter((c) => c.path === "/api/stats/overview").length;
    const skillRequests = guard.calls.filter((c) => c.path === "/api/stats/skills").length;
    fail = false;
    await telemetry.getByRole("button", { name: "Retry AI telemetry" }).click();
    await expect(telemetry.getByRole("alert")).toHaveCount(0);
    await expect(page.locator(".dashboard-refresh-status")).toContainText("Latest section update at");
    expect(guard.calls.filter((c) => c.path === "/api/stats/overview")).toHaveLength(overviewRequests);
    expect(guard.calls.filter((c) => c.path === "/api/stats/skills")).toHaveLength(skillRequests);
    expect(guard.blocked).toEqual([]);
    await retain(page, `recovered-${width}`, { delivered, guard });
  });
}
