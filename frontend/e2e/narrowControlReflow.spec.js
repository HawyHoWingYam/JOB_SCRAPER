import { test, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

const api = process.env.CONTROL_READ_API;
const evidenceDir = process.env.CONTROL_EVIDENCE_DIR;
const apiPath = (response) => new URL(response.url()).pathname;
const searchResponse = (page) =>
  page.waitForResponse((response) => apiPath(response) === "/api/jobs/search");

async function evidence(page, name, data) {
  if (!evidenceDir) return;
  await mkdir(evidenceDir, { recursive: true });
  await writeFile(
    `${evidenceDir}/${name}.json`,
    JSON.stringify(data, null, 2) + "\n",
  );
  await page.screenshot({ path: `${evidenceDir}/${name}.png` });
}

async function geometry(page, selectors) {
  return page.locator("main").evaluate((main, selectors) => {
    const failures = [],
      splitWords = [];
    const elements = [...main.querySelectorAll(selectors)].filter(
      (element) => element.getBoundingClientRect().width,
    );
    for (const element of elements) {
      const bounds = element.getBoundingClientRect();
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (
          !node.textContent.trim() ||
          node.parentElement.closest(".pagination-jump-label, option")
        )
          continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const line of range.getClientRects()) {
          if (
            line.width &&
            line.height &&
            (line.left < bounds.left - 1 || line.right > bounds.right + 1)
          )
            failures.push(node.textContent.trim());
        }
        for (const match of node.textContent.matchAll(/[A-Za-z]{4,}/g)) {
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          if (
            [...range.getClientRects()].filter(
              (rect) => rect.width && rect.height,
            ).length > 1
          )
            splitWords.push(match[0]);
        }
      }
    }
    return {
      main: { client: main.clientWidth, scroll: main.scrollWidth },
      elements: elements.map((element) => ({
        text: element.textContent.trim(),
        className: element.className,
        client: element.clientWidth,
        scroll: element.scrollWidth,
        font: getComputedStyle(element).fontSize,
        left: element.getBoundingClientRect().left,
        right: element.getBoundingClientRect().right,
      })),
      failures,
      splitWords,
    };
  }, selectors);
}

function expectFits(page, data) {
  expect(data.main.scroll).toBeLessThanOrEqual(data.main.client + 1);
  expect(data.failures).toEqual([]);
  expect(data.splitWords).toEqual([]);
  for (const element of data.elements) {
    expect(element.scroll, element.className).toBeLessThanOrEqual(
      element.client + 1,
    );
    expect(element.left, element.className).toBeGreaterThanOrEqual(-1);
    expect(element.right, element.className).toBeLessThanOrEqual(
      page.viewportSize().width + 1,
    );
  }
}

async function pagerFits(page, scale) {
  const data = await geometry(
    page,
    ".pagination, .pagination-info, .pagination-controls, .pagination-jump",
  );
  expectFits(page, data);
  const pager = page.locator(".pagination");
  const input = pager.getByRole("spinbutton", {
    name: "Jump to page",
    exact: true,
  });
  expect(
    await input.evaluate((element) => getComputedStyle(element).fontSize),
  ).toBe(`${14 * scale}px`);
  for (const control of await pager.locator("input, button").all()) {
    await control.scrollIntoViewIfNeeded();
    const box = await control.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(
      await control.evaluate((element) => {
        const bounds = element.getBoundingClientRect(),
          owner = element.closest(".pagination").getBoundingClientRect();
        return (
          bounds.left >= owner.left &&
          bounds.right <= owner.right + 1 &&
          element.contains(
            document.elementFromPoint(
              bounds.left + bounds.width / 2,
              bounds.top + bounds.height / 2,
            ),
          )
        );
      }),
    ).toBe(true);
    if (await control.isEnabled()) {
      await control.focus();
      await expect(control).toBeFocused();
      expect(
        await control.evaluate(
          (element) => getComputedStyle(element).outlineStyle,
        ),
      ).not.toBe("none");
    }
  }
  return data;
}

test.describe("actual read-only narrow controls", () => {
  test.skip(!api, "Requires explicit public read-only API8000");
  test.beforeEach(async ({ page }) => {
    expect(new URL(api).origin).toBe("http://127.0.0.1:8000");
    await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
      const request = route.request(),
        path = new URL(request.url()).pathname;
      expect(
        request.method() === "GET" ||
          (request.method() === "POST" &&
            ["/api/jobs/search", "/api/jobs/search/facets"].includes(path)),
      ).toBe(true);
      await route.continue();
    });
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: "wait" });
  });

  test("shared pager survives Company then Job lazy styles and native forced colors", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await page.emulateMedia({
      forcedColors: "active",
      reducedMotion: "reduce",
    });
    await page.addInitScript(() =>
      document.addEventListener(
        "DOMContentLoaded",
        () => {
          document.documentElement.style.fontSize = "200%";
        },
        { once: true },
      ),
    );
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/#companies");
    await page.getByLabel("Status", { exact: true }).selectOption("all");
    await expect(page.locator(".pagination")).toBeVisible();
    const companyFirst = await pagerFits(page, 2);
    const navigation = page.getByRole("navigation", {
      name: "Main navigation",
      exact: true,
    });
    const jobRead = searchResponse(page);
    await navigation
      .getByRole("button", { name: "Job Browser", exact: true })
      .click();
    expect((await jobRead).ok()).toBe(true);
    await expect(page.locator(".pagination")).toBeVisible();
    const jobAfterCompany = await pagerFits(page, 2);
    await navigation
      .getByRole("button", { name: "Companies", exact: true })
      .click();
    await page.getByLabel("Status", { exact: true }).selectOption("all");
    await expect(page.locator(".pagination")).toBeVisible();
    const companyAfterJob = await pagerFits(page, 2);
    const pager = page.locator(".pagination");
    await pager.getByRole("button", { name: "Next", exact: true }).click();
    await expect(pager.locator(".pagination-info")).toContainText("Page 2 of");
    const jump = pager.getByRole("spinbutton", {
      name: "Jump to page",
      exact: true,
    });
    await jump.fill("1");
    await jump.press("Enter");
    await expect(pager.locator(".pagination-info")).toContainText("Page 1 of");
    await pagerFits(page, 2);
    await evidence(page, "shared-pager-forced-colors", {
      companyFirst,
      jobAfterCompany,
      companyAfterJob,
    });
    await navigation
      .getByRole("button", { name: "Crawl Tasks", exact: true })
      .click();
    await expect(page.locator(".crawl-task-row").first()).toBeVisible();
    const chips = await geometry(page, ".crawl-task-chip, .crawl-task-status");
    expectFits(page, chips);
    await evidence(page, "crawl-forced-colors", chips);
    expect(errors).toEqual([]);
  });

  for (const width of [1366, 760, 320])
    for (const scale of [1, 2]) {
      test(`Job paging, clamping and draft authority at ${width}/${scale * 100}%`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.addInitScript(
          (value) =>
            document.addEventListener(
              "DOMContentLoaded",
              () => {
                document.documentElement.style.fontSize = `${value * 16}px`;
              },
              { once: true },
            ),
          scale,
        );
        const firstRead = searchResponse(page);
        await page.goto("/#jobs");
        const first = await firstRead;
        expect(first.ok()).toBe(true);
        await expect(page.locator(".job-card").first()).toBeVisible();
        const baseline = await geometry(
          page,
          ".pagination, .pagination-controls, .pagination-jump",
        );
        await evidence(page, `job-initial-${width}-${scale * 100}`, baseline);
        expectFits(page, baseline);
        const draft = page.getByPlaceholder("Search Job Description...", {
          exact: true,
        });
        await draft.fill("Python");
        const appliedRead = searchResponse(page);
        await page
          .getByRole("button", { name: "New search", exact: true })
          .click();
        const appliedResponse = await appliedRead;
        expect(appliedResponse.ok()).toBe(true);
        const applied = await appliedResponse.json(),
          committed = appliedResponse.request().postDataJSON();
        expect(applied.total_pages).toBeGreaterThan(1);
        await page.waitForLoadState("networkidle");
        const initialGeometry = await pagerFits(page, scale);
        await draft.fill("Unapplied 中文 pagination draft");
        const mode = page.getByLabel("Search mode", { exact: true });
        if (!(await mode.locator('option[value="semantic"]').isDisabled()))
          await mode.selectOption("semantic");
        const draftMode = await mode.inputValue();
        let facets = 0;
        page.on("request", (request) => {
          if (new URL(request.url()).pathname === "/api/jobs/search/facets")
            facets++;
        });
        const pager = page.locator(".pagination");
        const goPage = async (number, trigger) => {
          const pending = searchResponse(page);
          await trigger();
          const response = await pending;
          expect(response.ok()).toBe(true);
          const body = response.request().postDataJSON(),
            result = await response.json();
          expect(body).toEqual({
            ...committed,
            scope: applied.applied_scope,
            page: number,
            include_facets: false,
          });
          expect(result.applied_scope).toEqual(applied.applied_scope);
          await expect(pager.locator(".pagination-info")).toHaveText(
            `Page ${result.page} of ${Math.max(result.total_pages || 1, 1)} (${result.total} jobs)`,
          );
          await expect(page.locator(".job-card")).toHaveCount(
            result.jobs.length,
          );
          expect(
            await page.locator(".job-card").evaluateAll((cards) =>
              cards.map((card) => card.getAttribute("aria-label")),
            ),
          ).toEqual(
            result.jobs.map((job) => `${job.title} at ${job.company_name}`),
          );
          await expect(draft).toHaveValue("Unapplied 中文 pagination draft");
          await expect(mode).toHaveValue(draftMode);
          await pagerFits(page, scale);
          return result;
        };
        await goPage(2, () =>
          pager.getByRole("button", { name: "Next", exact: true }).click(),
        );
        await goPage(1, () =>
          pager.getByRole("button", { name: "Previous", exact: true }).click(),
        );
        const jump = pager.getByRole("spinbutton", {
          name: "Jump to page",
          exact: true,
        });
        await jump.fill("2");
        await goPage(2, () => jump.press("Enter"));
        await jump.fill("999999");
        const last = await goPage(applied.total_pages, () =>
          pager.getByRole("button", { name: "Go", exact: true }).click(),
        );
        await expect(jump).toHaveValue(String(last.page));
        await expect(
          pager.getByRole("button", { name: "Next", exact: true }),
        ).toBeDisabled();
        let noopReads = 0;
        const count = (request) => {
          if (new URL(request.url()).pathname === "/api/jobs/search")
            noopReads++;
        };
        page.on("request", count);
        await pager.getByRole("button", { name: "Go", exact: true }).click();
        await page.evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve)),
            ),
        );
        page.off("request", count);
        expect(noopReads).toBe(0);
        expect(facets).toBe(0);
        await evidence(page, `job-final-${width}-${scale * 100}`, {
          initialGeometry,
          final: await geometry(
            page,
            ".pagination, .pagination-controls, .pagination-jump",
          ),
          draftMode,
          facets,
          noopReads,
          committed,
          lastPage: last.page,
        });
      });

      test(`Crawl labels, filters and saved task audit return at ${width}/${scale * 100}%`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.addInitScript(
          (value) =>
            document.addEventListener(
              "DOMContentLoaded",
              () => {
                document.documentElement.style.fontSize = `${value * 16}px`;
              },
              { once: true },
            ),
          scale,
        );
        await page.goto("/#crawl-tasks");
        await expect(page.locator(".crawl-task-row").first()).toBeVisible();
        const initial = await geometry(
          page,
          ".crawl-task-chip, .crawl-task-status",
        );
        await evidence(page, `crawl-initial-${width}-${scale * 100}`, initial);
        expectFits(page, initial);
        const row = page.locator(".crawl-task-row").first();
        const id = (await row.locator(".crawl-task-id").textContent()).trim();
        const response = await page.request.get(
          `${api}/api/crawl-jobs/tasks/${id}`,
        );
        expect(response.ok()).toBe(true);
        const detail = await response.json();
        await row.click();
        const panel = page.locator(".crawl-tasks-detail");
        await expect(
          panel.getByRole("heading", { name: "Task Details", exact: true }),
        ).toBeVisible();
        await expect(panel.locator(".crawl-task-id")).toHaveText(id);
        await expect(
          panel
            .locator(".crawl-tasks-detail-grid")
            .first()
            .locator("dd")
            .nth(1),
        ).toHaveText(detail.run.source_site);
        expectFits(
          page,
          await geometry(page, ".crawl-task-chip, .crawl-task-status"),
        );
        await panel
          .getByRole("button", { name: "Audit events", exact: true })
          .click();
        await expect(
          page.getByRole("heading", { name: "Audit events", exact: true }),
        ).toBeVisible();
        expectFits(
          page,
          await geometry(page, ".crawl-task-chip, .crawl-task-status"),
        );
        await page
          .getByRole("button", { name: "Back to task details", exact: true })
          .click();
        await expect(panel.locator(".crawl-task-id")).toHaveText(id);
        await page
          .getByRole("combobox", { name: "Status", exact: true })
          .selectOption("failed");
        await expect(page.locator(".crawl-task-row")).toHaveCount(1);
        await expect(
          page.getByRole("combobox", { name: "Status", exact: true }),
        ).toHaveValue("failed");
        await expect(panel.locator(".crawl-task-id")).toHaveText(id);
        await page
          .getByRole("button", { name: "Refresh", exact: true })
          .click();
        await expect(page.locator(".crawl-task-row")).toHaveCount(1);
        const final = await geometry(
          page,
          ".crawl-task-chip, .crawl-task-status",
        );
        expectFits(page, final);
        await evidence(page, `crawl-final-${width}-${scale * 100}`, {
          initial,
          final,
          id,
          source: detail.run.source_site,
        });
      });
    }
});
