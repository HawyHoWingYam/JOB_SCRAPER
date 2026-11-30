import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

const product = JSON.parse(
  readFileSync(
    new URL(
      "../../src/fixtures/job_intelligence_product_surfaces.json",
      import.meta.url,
    ),
    "utf8",
  ),
);

// Keep all API traffic inside this fixture, including reads made by lazy pages.
async function interceptLoadingPages(page) {
  const state = {
    hangOverview: false,
    hangSearch: false,
    hangFacets: false,
    slowCompanyRoute: null,
    searches: [],
    unexpected: [],
  };
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname;
      let payload;
      if (path === "/api/stats/overview") {
        if (state.hangOverview) return;
        payload = {
          total_jobs: 100,
          enriched_jobs: 60,
          eligible_enriched_jobs: 60,
          ai_eligible_jobs: 80,
          pending_enrichment: 20,
          ineligible_jobs: 20,
        };
      } else if (path === "/api/ai/overview")
        payload = { pending_jobs: 20, active_runs: 0, failed_jobs: 0 };
      else if (path === "/api/stats/skills")
        payload = {
          skills: [
            {
              code: "python",
              name: "Python",
              dashboard_bucket: "Backend",
              count: 4,
              prevalence: 20,
            },
          ],
          processed_total: 60,
          matched_job_total: 40,
          match_coverage: 67,
        };
      else if (path === "/api/capabilities")
        payload = {
          search: {
            semantic: { available: false },
            hybrid: { available: false },
          },
          recommendations: { similar_jobs: { available: true } },
          ai: {
            companies: {
              web_search: { available: false, reason: "Disabled in fixture" },
            },
          },
        };
      else if (path === "/api/jobs/search") {
        const body = request.postDataJSON();
        state.searches.push(body);
        if (state.hangSearch) return;
        payload = {
          ...product.job_search,
          jobs: [
            {
              ...product.job_search.jobs[0],
              title:
                body.page === 2 ? "Second Page Engineer" : "Platform Engineer",
            },
          ],
          page: body.page,
          page_size: body.page_size,
          total: 48,
          total_pages: 2,
          applied_scope: body.scope,
          facets: null,
        };
      } else if (path === "/api/jobs/search/facets") {
        if (state.hangFacets) return;
        payload = {
          sources: [{ id: "jobsdb", label: "JobsDB", count: 48 }],
          source_classifications: [],
          employment_types: [
            {
              id: "full_time",
              code: "full_time",
              label: "Full-time",
              count: 48,
            },
          ],
        };
      } else if (path.endsWith("/similar")) payload = { recommendations: [] };
      else if (path.startsWith("/api/jobs/")) payload = product.job_detail;
      else if (path === "/api/companies/enrichment-runs/current")
        payload = null;
      else if (path === "/api/companies") {
        const query = url.searchParams.get("q");
        if (query === "slow") {
          state.slowCompanyRoute = route;
          return;
        }
        const pageNumber = Number(url.searchParams.get("page"));
        const name =
          pageNumber === 2
            ? "Company Page Two"
            : query === "latest"
              ? "Latest Company"
              : "Fixture Company";
        payload = {
          items: [{ ...product.companies[0], name }],
          page: pageNumber,
          page_size: 25,
          total: 26,
          total_pages: 2,
        };
      } else {
        state.unexpected.push({ path, method: request.method() });
        return route.fulfill({
          status: 404,
          json: { detail: `Unexpected API: ${path}` },
        });
      }
      await route.fulfill({ json: payload });
    },
  );
  return state;
}

for (const width of [1366, 760]) {
  test(`Dashboard skill drilldown, Job search/detail and Company response races at ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const state = await interceptLoadingPages(page);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/#dashboard");
    await expect(
      page.getByRole("button", { name: "Refresh", exact: true }),
    ).toBeEnabled();
    await page
      .getByRole("button", { name: "Browse retained Jobs matched to Python" })
      .click();
    await expect(
      page.getByRole("article", {
        name: "Platform Engineer at Fixture Company",
      }),
    ).toBeVisible();
    expect(
      state.searches[0].scope.layers[0].structured_filters.skill_ids,
    ).toEqual(["python"]);
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(
      page.getByRole("article", {
        name: "Second Page Engineer at Fixture Company",
      }),
    ).toBeVisible();
    await page.getByPlaceholder("Search Job Description...").fill("Python");
    await page
      .getByRole("button", { name: "New search", exact: true })
      .click();
    await expect(
      page.getByRole("article", {
        name: "Platform Engineer at Fixture Company",
      }),
    ).toBeVisible();
    expect(state.searches.at(-1).scope.layers[0].text_expression).toBe(
      "Python",
    );
    await page
      .getByRole("button", {
        name: "View Platform Engineer at Fixture Company",
      })
      .click();
    await expect(page.getByRole("dialog")).toContainText(
      "Company AI description",
    );
    await expect(page.getByRole("dialog")).toContainText("Related Jobs");
    await page.getByRole("button", { name: "Close job details" }).click();
    await page
      .locator(".sidebar")
      .getByRole("button", { name: "Companies", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Open details for Fixture Company" }),
    ).toBeVisible();
    await page.getByLabel("Status", { exact: true }).selectOption("all");
    await page.getByRole("textbox", { name: "Search companies" }).fill("slow");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect.poll(() => Boolean(state.slowCompanyRoute)).toBe(true);
    // Search stays usable while the previous query is pending.
    await page
      .getByRole("textbox", { name: "Search companies" })
      .fill("latest");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Open details for Latest Company" }),
    ).toBeVisible();
    await state.slowCompanyRoute
      .fulfill({
        json: {
          items: [{ ...product.companies[0], name: "Late Company" }],
          total_pages: 1,
        },
      })
      .catch(() => {});
    await expect(
      page.getByRole("button", { name: "Open details for Late Company" }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page
      .getByRole("button", { name: "Open details for Company Page Two" })
      .click();
    await expect(page.getByRole("dialog")).toContainText(
      "Builds governed platform products.",
    );
    await page.getByRole("button", { name: "Close company details" }).click();
    expect(state.unexpected).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test("Dashboard finishes a timed out section, retains Skills and retries only that section", async ({
  page,
}) => {
  await page.clock.install();
  const state = await interceptLoadingPages(page);
  state.hangOverview = true;
  await page.goto("/#dashboard");
  await expect(
    page.getByRole("button", { name: "Browse retained Jobs matched to Python" }),
  ).toBeVisible();
  await page.clock.fastForward(15000);
  await expect(page.getByRole("alert")).toContainText("timed out");
  await expect(
    page.getByRole("button", { name: "Refresh", exact: true }),
  ).toBeEnabled();
  state.hangOverview = false;
  await page.getByRole("button", { name: "Retry overview" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Browse retained Jobs matched to Python" }),
  ).toBeVisible();
  expect(state.unexpected).toEqual([]);
});

for (const section of ["Search", "Facets"]) {
  test(`Job Browser ${section} timeout releases loading and can recover`, async ({
    page,
  }) => {
    await page.clock.install();
    const state = await interceptLoadingPages(page);
    state[`hang${section}`] = true;
    await page.goto("/#jobs");
    await expect.poll(() => state.searches.length).toBeGreaterThan(0);
    if (section === "Facets")
      await expect(
        page.getByRole("article", {
          name: "Platform Engineer at Fixture Company",
        }),
      ).toBeVisible();
    await page.clock.fastForward(15000);
    await expect(page.getByRole("alert")).toContainText("timed out");
    state[`hang${section}`] = false;
    await page
      .getByRole("button", {
        name: section === "Facets" ? "Retry filter counts" : "New search",
        exact: true,
      })
      .click();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(
      page.getByRole("article", {
        name: "Platform Engineer at Fixture Company",
      }),
    ).toBeVisible();
    expect(state.unexpected).toEqual([]);
  });
}

for (const [width, height] of [[1366, 768], [1440, 900], [760, 900], [320, 900]]) {
  test(`${width >= 760 ? 'Browser keeps the initial result reachable and filters reflow' : 'Browser filters reflow without horizontal overflow'} at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const state = await interceptLoadingPages(page);
    await page.goto('/#jobs');
    const card = page.getByRole('article', { name: 'Platform Engineer at Fixture Company' });
    await expect(card).toBeVisible();
    await expect(page.getByRole('status', { name: 'Refreshing filter counts' })).toHaveCount(0);
    // First-screen results are required for desktop and 760px. At 320px the
    // capability explanation and recovery must remain readable without overflow.
    if (width >= 760) expect(await card.evaluate(element => element.getBoundingClientRect().top)).toBeLessThan(height);
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(await overflow()).toBe(false);
    const toggle = page.getByRole('button', { name: 'Filters', exact: true });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('combobox', { name: 'Source', exact: true })).toBeVisible();
    expect(await overflow()).toBe(false);
    await page.getByLabel('Job experience from', { exact: true }).fill('5');
    await page.getByLabel('Job experience to', { exact: true }).fill('2');
    await toggle.click();
    await expect(page.getByRole('alert')).toContainText('Open Filters to correct the range.');
    await expect(page.getByRole('button', { name: 'New search', exact: true })).toBeDisabled();
    expect(await overflow()).toBe(false);
    expect(state.unexpected).toEqual([]);
  });
}
