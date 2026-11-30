import { test, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

const target = process.env.NAVIGATION_READONLY_API_URL;
const destinations = [
  ["Dashboard", "dashboard", "Dashboard"],
  ["Job Browser", "jobs", "Job Browser"],
  ["Add Job", "add-job", "Add Job"],
  ["Companies", "companies", "Companies"],
  ["Scheduler", "scheduler", "Scheduler"],
  ["Crawl Tasks", "crawl-tasks", "Crawl Tasks"],
  ["OfferToday Keywords", "offertoday-keywords", "OfferToday Keyword Packs"],
  ["AI Enrichment", "ai", "AI Enrichment"],
  ["Settings", "settings", "AI Runtime"],
];
const nav = (page) =>
  page.getByRole("navigation", { name: "Main navigation", exact: true });
async function geometry(page, name) {
  const button = nav(page).getByRole("button", { name, exact: true });
  const data = await button.evaluate((element) => {
    const rail = element.closest("nav"),
      n = rail.getBoundingClientRect(),
      b = element.getBoundingClientRect(),
      span = element.querySelector("span"),
      main = document.querySelector("main").getBoundingClientRect(),
      sidebar = document.querySelector(".sidebar").getBoundingClientRect();
    const text = document.createRange();
    text.selectNodeContents(span);
    const splitWords = [];
    for (const match of span.firstChild.textContent.matchAll(/[A-Za-z]{4,}/g)) {
      const word = document.createRange();
      word.setStart(span.firstChild, match.index);
      word.setEnd(span.firstChild, match.index + match[0].length);
      if (
        [...word.getClientRects()].filter((rect) => rect.width && rect.height)
          .length > 1
      )
        splitWords.push(match[0]);
    }
    const boxes = [...text.getClientRects()]
      .filter((r) => r.width && r.height)
      .map((r) => ({
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
      }));
    return {
      display: getComputedStyle(span).display,
      font: getComputedStyle(span).fontSize,
      button: {
        left: b.left,
        right: b.right,
        top: b.top,
        bottom: b.bottom,
        width: b.width,
        height: b.height,
      },
      nav: {
        left: n.left,
        right: n.right,
        top: n.top,
        bottom: n.bottom,
        clientWidth: rail.clientWidth,
        scrollWidth: rail.scrollWidth,
      },
      sidebar: { right: sidebar.right, bottom: sidebar.bottom },
      main: {
        left: main.left,
        right: main.right,
        top: main.top,
        bottom: main.bottom,
        width: document.querySelector("main").clientWidth,
        scroll: document.querySelector("main").scrollWidth,
      },
      documentWidth: document.documentElement.scrollWidth,
      boxes,
      splitWords,
      centerHit: element.contains(
        document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2),
      ),
    };
  });
  expect(data.display).not.toBe("none");
  expect(data.boxes.length).toBeGreaterThan(0);
  expect(data.splitWords).toEqual([]);
  expect(data.button.height).toBeGreaterThanOrEqual(44);
  expect(data.button.width).toBeGreaterThanOrEqual(44);
  expect(data.button.left).toBeGreaterThanOrEqual(data.nav.left - 1);
  expect(data.button.right).toBeLessThanOrEqual(data.nav.right + 1);
  expect(data.button.top).toBeGreaterThanOrEqual(data.nav.top - 1);
  expect(data.button.bottom).toBeLessThanOrEqual(data.nav.bottom + 1);
  expect(data.nav.top).toBeGreaterThanOrEqual(0);
  expect(data.nav.bottom).toBeLessThanOrEqual(page.viewportSize().height);
  expect(data.sidebar.right).toBeLessThanOrEqual(page.viewportSize().width);
  expect(data.main.left).toBeGreaterThanOrEqual(0);
  expect(data.main.right).toBeLessThanOrEqual(page.viewportSize().width + 1);
  expect(data.main.bottom).toBeLessThanOrEqual(page.viewportSize().height + 1);
  expect(data.documentWidth).toBeLessThanOrEqual(page.viewportSize().width);
  expect(data.centerHit).toBe(true);
  for (const box of data.boxes) {
    expect(box.left).toBeGreaterThanOrEqual(data.button.left - 1);
    expect(box.right).toBeLessThanOrEqual(data.button.right + 1);
    expect(box.top).toBeGreaterThanOrEqual(data.button.top - 1);
    expect(box.bottom).toBeLessThanOrEqual(data.button.bottom + 1);
  }
  if (page.viewportSize().width <= 900)
    expect(data.main.top).toBeGreaterThanOrEqual(data.sidebar.bottom - 1);
  else {
    expect(data.main.left).toBeGreaterThanOrEqual(data.sidebar.right - 1);
    expect(data.nav.scrollWidth).toBeLessThanOrEqual(data.nav.clientWidth + 1);
  }
  return data;
}
async function selected(page, name) {
  const button = nav(page).getByRole("button", { name, exact: true });
  await expect(button).toHaveAttribute("aria-current", "page");
  await expect(nav(page).locator('[aria-current="page"]')).toHaveCount(1);
  await expect
    .poll(() =>
      button.evaluate((element) => {
        const b = element.getBoundingClientRect(),
          r = element.closest("nav").getBoundingClientRect();
        return (
          b.left >= r.left - 1 &&
          b.right <= r.right + 1 &&
          b.top >= r.top - 1 &&
          b.bottom <= r.bottom + 1
        );
      }),
    )
    .toBe(true);
  return geometry(page, name);
}
async function evidence(page, name, data) {
  if (!process.env.NAVIGATION_EVIDENCE_DIR) return;
  await mkdir(process.env.NAVIGATION_EVIDENCE_DIR, { recursive: true });
  await writeFile(
    `${process.env.NAVIGATION_EVIDENCE_DIR}/${name}.json`,
    JSON.stringify(data, null, 2) + "\n",
  );
  await page.screenshot({
    path: `${process.env.NAVIGATION_EVIDENCE_DIR}/${name}.png`,
  });
}

test.describe("actual read-only primary navigation", () => {
  test.use({ hasTouch: true });
  test.skip(!target, "Requires explicit public read-only API");
  test.beforeEach(async ({ page }) => {
    await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
      const url = new URL(route.request().url());
      // These POST routes are existing read queries, not commands.
      const queryPost =
        route.request().method() === "POST" &&
        ["/api/jobs/search", "/api/jobs/search/facets"].includes(url.pathname);
      expect(route.request().method() === "GET" || queryPost).toBe(true);
      // Keep the browser's real cancellation lifecycle for public reads.
      // Dev and loaded pages already use this same explicit public API.
      expect(new URL(target).origin).toBe("http://127.0.0.1:8000");
      await route.continue();
    });
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: "wait" });
  });

  for (const width of [1366, 760, 320])
    for (const scale of [1, 2]) {
      test(`all names, current destinations and native keyboard/touch at ${width}/${scale * 100}%`, async ({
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
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        await page.goto("/#ai");
        await expect(
          page.getByRole("heading", { name: "AI Enrichment", exact: true }),
        ).toBeVisible();
        const direct = await selected(page, "AI Enrichment");
        expect(direct.font).toBe(`${14 * scale}px`);
        await expect(nav(page).getByRole("button")).toHaveCount(9);
        const measurements = [];
        for (const [label, id, heading] of destinations) {
          const button = nav(page).getByRole("button", {
            name: label,
            exact: true,
          });
          await button.focus();
          await expect(button).toBeFocused();
          await page.keyboard.press("Enter");
          await expect(
            page.getByRole("heading", { name: heading, exact: true }).first(),
          ).toBeVisible();
          expect(new URL(page.url()).hash).toBe("#" + id);
          measurements.push({ label, ...(await selected(page, label)) });
          await button.tap();
          expect(new URL(page.url()).hash).toBe("#" + id);
        }
        await page.reload();
        await expect(
          page.getByRole("heading", { name: "AI Runtime", exact: true }),
        ).toBeVisible();
        await selected(page, "Settings");
        await nav(page)
          .getByRole("button", { name: "AI Enrichment", exact: true })
          .click();
        await selected(page, "AI Enrichment");
        await page.goBack();
        await selected(page, "Settings");
        expect(errors).toEqual([]);
        await evidence(page, `names-${width}-${scale * 100}`, {
          direct,
          measurements,
        });
      });
    }

  test("viewport/text reflow reveals current entry and retains content focus, criteria, route and requests", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto("/#offertoday-keywords");
    await expect(
      page
        .getByRole("region", { name: "Keyword catalog", exact: true })
        .locator("tbody tr")
        .first(),
    ).toBeVisible();
    const filter = page.getByRole("textbox", { name: "Filter keywords" });
    await filter.fill("Python");
    await filter.focus();
    await page.getByRole("main").evaluate((el) => {
      el.scrollTop = 30;
    });
    let requests = 0;
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api/")) requests++;
    });
    const hash = new URL(page.url()).hash;
    const history = await page.evaluate(() => window.history.length);
    for (const [width, scale] of [
      [320, 2],
      [760, 2],
      [1366, 2],
      [320, 1],
    ]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate((value) => {
        document.documentElement.style.fontSize = `${value * 16}px`;
      }, scale);
      await selected(page, "OfferToday Keywords");
      await expect(filter).toBeFocused();
      await expect(filter).toHaveValue("Python");
      expect(new URL(page.url()).hash).toBe(hash);
      expect(await page.evaluate(() => window.history.length)).toBe(history);
    }
    expect(requests).toBe(0);
    // User scrolling alone must stay under their control.
    await nav(page).evaluate((el) => {
      el.scrollLeft = 0;
    });
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    expect(await nav(page).evaluate((el) => el.scrollLeft)).toBe(0);
    await evidence(page, "reflow-retained", { requests, hash, history });
  });

  for (const width of [1366, 320])
    test(`dirty Manual guard, skip and saved native Company modal at ${width}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/#add-job");
      await page
        .getByLabel("Job Title", { exact: false })
        .fill("Navigation retained 中文 draft");
      await page.getByLabel("Search Company").fill("Partial Company");
      const prompts = [];
      let accept = false;
      page.on("dialog", async (prompt) => {
        prompts.push(prompt.message());
        if (accept) await prompt.accept();
        else await prompt.dismiss();
      });
      await nav(page)
        .getByRole("button", { name: "Settings", exact: true })
        .click();
      expect(prompts).toHaveLength(1);
      expect(new URL(page.url()).hash).toBe("#add-job");
      await expect(
        nav(page).getByRole("button", { name: "Add Job", exact: true }),
      ).toHaveAttribute("aria-current", "page");
      await expect(page.getByLabel("Job Title", { exact: false })).toHaveValue(
        "Navigation retained 中文 draft",
      );
      await page.getByRole("link", { name: "Skip to main content" }).focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("main")).toBeFocused();
      expect(prompts).toHaveLength(1);
      accept = true;
      await nav(page)
        .getByRole("button", { name: "Companies", exact: true })
        .click();
      expect(prompts).toHaveLength(2);
      await expect(
        page.getByRole("heading", { name: "Companies", exact: true }),
      ).toBeVisible();
      await selected(page, "Companies");
      const opener = page
        .getByRole("region", { name: "Company results" })
        .getByRole("button", { name: /Open details for/ })
        .first();
      await expect(opener).toBeVisible();
      await opener.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      const close = dialog.getByRole("button", {
        name: "Close company details",
      });
      await expect(close).toBeFocused();
      await nav(page)
        .getByRole("button", { name: "Settings", exact: true })
        .evaluate((el) => el.focus());
      expect(
        await dialog.evaluate((el) => el.contains(document.activeElement)),
      ).toBe(true);
      await page.keyboard.press("Tab");
      expect(
        await dialog.evaluate((el) => el.contains(document.activeElement)),
      ).toBe(true);
      await page.keyboard.press("Escape");
      await expect(opener).toBeFocused();
      await selected(page, "Companies");
    });
});

test("named navigation remains usable under unavailable reads, forced colors and reduced motion", async ({
  page,
}) => {
  await page.route(/^https?:\/\/[^/]+\/api\//, (route) =>
    route.fulfill({
      status: 503,
      json: { detail: "Controlled unavailable navigation reads" },
    }),
  );
  await page.setViewportSize({ width: 320, height: 780 });
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  await page.addInitScript(() =>
    document.addEventListener(
      "DOMContentLoaded",
      () => {
        document.documentElement.style.fontSize = "200%";
      },
      { once: true },
    ),
  );
  await page.goto("/#settings");
  await expect(
    page.getByRole("heading", { name: "AI Runtime", exact: true }),
  ).toBeVisible();
  await selected(page, "Settings");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  expect(new URL(page.url()).hash).toBe("#settings");
  for (const [label, id, heading] of destinations) {
    const button = nav(page).getByRole("button", { name: label, exact: true });
    await button.focus();
    await expect(button).toBeFocused();
    expect(
      await button.evaluate(
        (element) => getComputedStyle(element).outlineStyle,
      ),
    ).not.toBe("none");
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", { name: heading, exact: true }).first(),
    ).toBeVisible();
    await selected(page, label);
    expect(new URL(page.url()).hash).toBe("#" + id);
  }
  await evidence(page, "forced-colors-unavailable", {
    current: await geometry(page, "Settings"),
  });
});
