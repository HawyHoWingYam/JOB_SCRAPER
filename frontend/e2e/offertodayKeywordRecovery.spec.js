import { test, expect } from "@playwright/test";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { forwardCanaryApi } from "./liveCanaryRoutes";

const target = process.env.KEYWORD_CANARY_API_URL;
const content =
  "classification_id,classification_label,keyword,enabled,notes,last_new_job_ids,last_duplicate_rate,last_run_at\r\noffertoday:118000,Information Technology,Go,true,Recovered authored note,,,\r\n";
function deferred() {
  let resolve;
  const promise = new Promise((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}
const table = (page) =>
  page.getByRole("region", { name: "Keyword catalog", exact: true });
const readState = (page) =>
  page.getByRole("region", { name: "Catalog read state", exact: true });
async function actual(route) {
  const url = new URL(route.request().url());
  const response = await route.fetch({
    url: `${target}${url.pathname}${url.search}`,
    maxRetries: 0,
  });
  expect(response.ok()).toBe(true);
  return response;
}
async function state(page) {
  const response = await page.request.get(`${target}/__test/snapshot`);
  expect(response.ok()).toBe(true);
  return response.json();
}
async function upload(page) {
  await page.getByLabel("Upload CSV to preview").setInputFiles({
    name: "recovery.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(content),
  });
  const preview = page.getByRole("region", {
    name: "CSV preview",
    exact: true,
  });
  await expect(preview).toContainText("Recovered authored note");
  return preview;
}
async function dimensions(page) {
  const geometry = await page.locator("main").evaluate((main) =>
    [
      main,
      ...main.querySelectorAll(
        ".keyword-pack-page, .keyword-pack-toolbar, .keyword-pack-catalog, .keyword-pack-preview",
      ),
    ].map((element) => ({
      name: element.className,
      client: element.clientWidth,
      scroll: element.scrollWidth,
    })),
  );
  for (const item of geometry)
    expect(item.scroll, item.name).toBeLessThanOrEqual(item.client + 1);
  return geometry;
}
async function evidence(page, name, details) {
  if (!process.env.KEYWORD_EVIDENCE_DIR) return;
  const directory = process.env.KEYWORD_EVIDENCE_DIR;
  await mkdir(directory, { recursive: true });
  await writeFile(
    `${directory}/${name}.json`,
    `${JSON.stringify(details, null, 2)}\n`,
  );
  await page.screenshot({ path: `${directory}/${name}.png` });
}
async function settle(page) {
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
}

test.describe("actual PostgreSQL keyword request recovery", () => {
  test.skip(!target, "Set KEYWORD_CANARY_API_URL to an owned keyword canary");
  test.beforeEach(async ({ page }) => {
    const health = await page.request.get(`${target}/health`);
    expect(health.ok()).toBe(true);
    expect((await health.json()).owned_database).toBe(
      "keyword_review_browser_test",
    );
    expect((await page.request.post(`${target}/__test/reset`)).ok()).toBe(true);
    await forwardCanaryApi(page, target);
  });

  for (const [width, scale] of [
    [1366, 1],
    [320, 2],
  ]) {
    test(`accepted confirm survives failed read and recovers by GET at ${width}/${scale * 100}%`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(
        (value) =>
          document.addEventListener(
            "DOMContentLoaded",
            () => {
              document.documentElement.style.fontSize = `${16 * value}px`;
            },
            { once: true },
          ),
        scale,
      );
      let confirmed = false,
        failRead = true,
        commands = 0,
        reads = 0;
      await page.route(
        "**/api/offertoday-keyword-packs/csv/confirm",
        async (route) => {
          commands += 1;
          const response = await actual(route);
          confirmed = true;
          await route.fulfill({ response });
        },
      );
      await page.route("**/api/offertoday-keyword-packs", async (route) => {
        reads += 1;
        const response = await actual(route);
        return confirmed && failRead
          ? route.fulfill({
              status: 503,
              json: { detail: "Controlled post-confirm read failure" },
            })
          : route.fulfill({ response });
      });
      await page.goto("/#offertoday-keywords");
      await expect(table(page).locator("tbody tr")).toHaveCount(4);
      const initialReads = reads;
      await page.getByRole("textbox", { name: "Filter keywords" }).fill("Go");
      await upload(page);
      expect((await state(page)).logs).toHaveLength(0);
      await page.getByRole("button", { name: "Confirm and apply" }).click();
      await expect(
        page.getByText("Keyword changes applied successfully.", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(readState(page).getByRole("alert")).toContainText(
        "Controlled post-confirm read failure",
      );
      await expect(readState(page)).toContainText(
        "last successfully loaded catalog; it may be out of date",
      );
      await expect(
        page.getByText(
          "No matching keywords in the last successfully loaded catalog.",
          { exact: true },
        ),
      ).toBeVisible();
      expect(commands).toBe(1);
      expect(reads).toBe(initialReads + 1);
      const saved = await state(page);
      expect(saved.items).toHaveLength(5);
      expect(saved.logs).toHaveLength(1);
      await evidence(page, `accepted-read-recovery-${width}-${scale * 100}`, {
        geometry: await dimensions(page),
        commands,
        reads,
        saved,
      });
      failRead = false;
      await page
        .getByRole("button", { name: "Retry catalog read", exact: true })
        .click();
      await expect(
        table(page).getByRole("cell", { name: "Go", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("textbox", { name: "Filter keywords" }),
      ).toHaveValue("Go");
      await expect(readState(page).getByRole("alert")).toHaveCount(0);
      await expect(
        page.getByText("Keyword changes applied successfully.", {
          exact: true,
        }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Refresh catalog", exact: true })
        .click();
      await expect.poll(() => reads).toBe(initialReads + 3);
      expect(commands).toBe(1);
      expect((await state(page)).logs).toHaveLength(1);
    });

    test(`initial read failure stays unknown and exit suppresses pending CSV at ${width}/${scale * 100}%`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(
        (value) =>
          document.addEventListener(
            "DOMContentLoaded",
            () => {
              document.documentElement.style.fontSize = `${16 * value}px`;
            },
            { once: true },
          ),
        scale,
      );
      const held = deferred(),
        reached = deferred(),
        released = deferred();
      const downloads = [];
      page.on("download", (download) =>
        downloads.push(download.suggestedFilename()),
      );
      await page.route("**/api/offertoday-keyword-packs", async (route) => {
        await actual(route);
        await route.fulfill({
          status: 503,
          json: { detail: "Controlled initial read failure" },
        });
      });
      await page.route("**/api/offertoday-keyword-packs/csv", async (route) => {
        const response = await actual(route);
        reached.resolve();
        await held.promise;
        try {
          await route.fulfill({ response });
        } finally {
          released.resolve();
        }
      });
      await page.goto("/#offertoday-keywords");
      await expect(readState(page).getByRole("alert")).toContainText(
        "Controlled initial read failure",
      );
      await page
        .getByRole("button", { name: "Download CSV", exact: true })
        .click();
      await reached.promise;
      await expect(
        page.getByRole("button", { name: "Preparing CSV…", exact: true }),
      ).toBeDisabled();
      await expect(
        page.getByRole("button", { name: "Cancel download", exact: true }),
      ).toBeVisible();
      await expect(readState(page).getByRole("alert")).toContainText(
        "Controlled initial read failure",
      );
      await expect(
        page.getByText("No matching keywords. Try a different filter.", {
          exact: true,
        }),
      ).toHaveCount(0);
      await evidence(page, `initial-unknown-${width}-${scale * 100}`, {
        geometry: await dimensions(page),
      });
      await page
        .locator(".sidebar")
        .getByRole("button", { name: "Companies", exact: true })
        .click();
      await expect(
        page.getByRole("heading", { name: "Companies", exact: true }),
      ).toBeVisible();
      held.resolve();
      await released.promise;
      await settle(page);
      expect(downloads).toEqual([]);
      expect((await state(page)).logs).toHaveLength(0);
    });

    test(`cancel and retry save only the current real CSV at ${width}/${scale * 100}%`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(
        (value) =>
          document.addEventListener(
            "DOMContentLoaded",
            () => {
              document.documentElement.style.fontSize = `${16 * value}px`;
            },
            { once: true },
          ),
        scale,
      );
      const held = deferred(),
        reached = deferred(),
        released = deferred();
      let csvRequests = 0;
      const downloads = [];
      page.on("download", (download) =>
        downloads.push(download.suggestedFilename()),
      );
      await page.route("**/api/offertoday-keyword-packs/csv", async (route) => {
        csvRequests += 1;
        const first = csvRequests === 1;
        const response = await actual(route);
        if (first) {
          reached.resolve();
          await held.promise;
        }
        try {
          await route.fulfill({ response });
        } finally {
          if (first) released.resolve();
        }
      });
      await page.goto("/#offertoday-keywords");
      await expect(table(page).locator("tbody tr")).toHaveCount(4);
      await page
        .getByRole("button", { name: "Download CSV", exact: true })
        .click();
      await reached.promise;
      await page
        .getByRole("button", { name: "Cancel download", exact: true })
        .click();
      await expect(
        page.getByRole("region", { name: "CSV download" }),
      ).toContainText("CSV download cancelled.");
      const currentDownload = page.waitForEvent("download");
      await page
        .getByRole("button", { name: "Download CSV", exact: true })
        .click();
      const downloaded = await currentDownload;
      expect(downloaded.suggestedFilename()).toBe(
        "offertoday-keyword-packs.csv",
      );
      expect(await downloaded.failure()).toBeNull();
      const bytes = await readFile(await downloaded.path(), "utf8");
      expect(bytes).toContain(
        "classification_id,classification_label,keyword,enabled,notes,last_new_job_ids,last_duplicate_rate,last_run_at",
      );
      expect(bytes).toContain("Original Python notes");
      await expect(
        page.getByRole("region", { name: "CSV download" }),
      ).toContainText("CSV prepared; browser download requested.");
      held.resolve();
      await released.promise;
      await settle(page);
      expect(downloads).toEqual(["offertoday-keyword-packs.csv"]);
      expect(csvRequests).toBe(2);
      expect((await state(page)).logs).toHaveLength(0);
    });
  }

  test("a timed-out actual CSV can be retried without saving its late response", async ({
    page,
  }) => {
    const held = deferred(),
      reached = deferred();
    let requests = 0;
    const downloads = [];
    page.on("download", (download) =>
      downloads.push(download.suggestedFilename()),
    );
    await page.route("**/api/offertoday-keyword-packs/csv", async (route) => {
      const response = await actual(route);
      requests += 1;
      if (requests === 1) {
        reached.resolve();
        await held.promise;
      }
      await route.fulfill({ response });
    });
    await page.goto("/#offertoday-keywords");
    await expect(table(page).locator("tbody tr")).toHaveCount(4);
    await page.clock.install();
    await page
      .getByRole("button", { name: "Download CSV", exact: true })
      .click();
    await reached.promise;
    await page.clock.runFor(60_001);
    await expect(
      page.getByRole("region", { name: "CSV download" }).getByRole("alert"),
    ).toContainText("timed out after 60 seconds");
    await expect(table(page).locator("tbody tr")).toHaveCount(4);
    held.resolve();
    const next = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Retry CSV download", exact: true })
      .click();
    await next;
    expect(downloads).toEqual(["offertoday-keyword-packs.csv"]);
    expect(requests).toBe(2);
  });

  test("late old catalog cannot replace the accepted-command catalog", async ({
    page,
  }) => {
    const held = deferred(),
      reached = deferred();
    let reads = 0,
      confirmed = false,
      obsoleteReads = 0,
      releasedReads = 0;
    await page.route(
      "**/api/offertoday-keyword-packs/csv/confirm",
      async (route) => {
        const response = await actual(route);
        confirmed = true;
        await route.fulfill({ response });
      },
    );
    await page.route("**/api/offertoday-keyword-packs", async (route) => {
      reads += 1;
      const obsolete = !confirmed;
      const response = await actual(route);
      if (obsolete) {
        obsoleteReads += 1;
        reached.resolve();
        await held.promise;
      }
      try {
        await route.fulfill({ response });
      } finally {
        if (obsolete) releasedReads += 1;
      }
    });
    await page.goto("/#offertoday-keywords");
    await reached.promise;
    await upload(page);
    await page.getByRole("button", { name: "Confirm and apply" }).click();
    await expect(table(page).locator("tbody tr")).toHaveCount(5);
    held.resolve();
    await expect.poll(() => releasedReads).toBe(obsoleteReads);
    await settle(page);
    await expect(
      table(page).getByRole("cell", { name: "Go", exact: true }),
    ).toBeVisible();
    expect(reads).toBe(obsoleteReads + 1);
    expect((await state(page)).logs).toHaveLength(1);
  });

  for (const outcome of ["lost", "malformed", "mismatched"]) {
    test(`unknown ${outcome} receipt preserves proposals and recovers actual committed catalog without command replay`, async ({
      page,
    }) => {
      let commands = 0;
      await page.route(
        "**/api/offertoday-keyword-packs/csv/confirm",
        async (route) => {
          commands += 1;
          const response = await actual(route);
          if (outcome === "lost") return route.abort("failed");
          return route.fulfill({
            status: 200,
            json:
              outcome === "malformed"
                ? {}
                : {
                    ...(await response.json()),
                    csv_hash: "wrong-receipt-hash",
                  },
          });
        },
      );
      await page.goto("/#offertoday-keywords");
      await expect(table(page).locator("tbody tr")).toHaveCount(4);
      await upload(page);
      await page.getByRole("button", { name: "Confirm and apply" }).click();
      await expect(page.getByRole("alert")).toContainText(
        "Changes may have been applied",
      );
      await expect(
        page.getByRole("region", { name: "CSV preview", exact: true }),
      ).toContainText("Recovered authored note");
      await expect(
        page.getByRole("button", { name: "Confirm and apply" }),
      ).toBeDisabled();
      await expect(
        page.getByText("Keyword changes applied successfully.", {
          exact: true,
        }),
      ).toHaveCount(0);
      const saved = await state(page);
      expect(saved.items).toHaveLength(5);
      expect(saved.logs).toHaveLength(1);
      expect(saved.reviews).toHaveLength(1);
      expect(saved.reviews[0].consumed).toBe(true);
      await page
        .getByRole("button", { name: "Check current catalog", exact: true })
        .click();
      await expect(
        table(page).getByRole("cell", { name: "Go", exact: true }),
      ).toBeVisible();
      await upload(page);
      await expect(
        page.getByRole("region", { name: "CSV preview", exact: true }),
      ).toContainText("No catalog changes");
      await expect(
        page.getByRole("button", { name: "Confirm and apply" }),
      ).toBeDisabled();
      expect(commands).toBe(1);
      const recovered = await state(page);
      expect(recovered.logs).toHaveLength(1);
      expect(recovered.reviews).toHaveLength(2);
      expect(
        recovered.reviews.filter((review) => review.consumed),
      ).toHaveLength(1);
      await evidence(page, `unknown-${outcome}`, {
        commands,
        saved,
        recovered,
      });
    });
  }

  test("accepted catalog changes cancel an older pending CSV", async ({
    page,
  }) => {
    const held = deferred(),
      reached = deferred(),
      released = deferred();
    const downloads = [];
    page.on("download", (download) =>
      downloads.push(download.suggestedFilename()),
    );
    await page.route("**/api/offertoday-keyword-packs/csv", async (route) => {
      const response = await actual(route);
      reached.resolve();
      await held.promise;
      try {
        await route.fulfill({ response });
      } finally {
        released.resolve();
      }
    });
    await page.goto("/#offertoday-keywords");
    await expect(table(page).locator("tbody tr")).toHaveCount(4);
    await page
      .getByRole("button", { name: "Download CSV", exact: true })
      .click();
    await reached.promise;
    await upload(page);
    await page.getByRole("button", { name: "Confirm and apply" }).click();
    await expect(table(page).locator("tbody tr")).toHaveCount(5);
    await expect(
      page.getByRole("region", { name: "CSV download" }),
    ).toContainText("catalog may have changed");
    held.resolve();
    await released.promise;
    await settle(page);
    expect(downloads).toEqual([]);
    expect((await state(page)).logs).toHaveLength(1);
  });
});
