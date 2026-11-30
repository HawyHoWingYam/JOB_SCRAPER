import { test, expect } from "@playwright/test";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { forwardCanaryApi } from "./liveCanaryRoutes";

const identity = "offertoday:118000";
const longNotes = `${"Mixed中文-complete-note-".repeat(20)}\nSecond line, kept exactly.`;
const header =
  "classification_id,classification_label,keyword,enabled,notes,last_new_job_ids,last_duplicate_rate,last_run_at";
const quote = (value) => `"${String(value).replaceAll('"', '""')}"`;
const csv = (rows) =>
  `${header}\r\n${rows.map((row) => row.map(quote).join(",")).join("\r\n")}\r\n`;
const row = (
  keyword,
  enabled = "true",
  notes = "",
  label = "Information Technology",
) => [
  identity,
  label,
  keyword,
  enabled,
  notes,
  "999",
  "0.99",
  "2026-10-01T00:00:00Z",
];
const editedCsv = csv([
  row("PYTHON", "false", "Disable Python", "Old classification label"),
  row("SQL", "true", longNotes),
  row("Workflow中文", "true", "New keyword"),
  row("Java", "true", "Unchanged Java notes"),
]);

async function textSize(page, scale) {
  await page.addInitScript((value) => {
    document.addEventListener(
      "DOMContentLoaded",
      () => {
        document.documentElement.style.fontSize = `${16 * value}px`;
      },
      { once: true },
    );
  }, scale);
}

async function bounds(page, scale) {
  const geometry = await page.locator("main").evaluate((main) => {
    const elements = [
      main,
      ...main.querySelectorAll(
        ".keyword-pack-page, .keyword-pack-toolbar, .keyword-pack-preview, .keyword-pack-catalog, .keyword-pack-proposals li",
      ),
    ];
    return elements
      .filter((element) => element.getBoundingClientRect().width > 0)
      .map((element) => ({
        name: element.className,
        client: element.clientWidth,
        scroll: element.scrollWidth,
      }));
  });
  for (const item of geometry)
    expect(item.scroll, item.name).toBeLessThanOrEqual(item.client + 1);
  for (const control of [
    page.getByRole("textbox", { name: "Filter keywords" }),
    page.getByLabel("Upload CSV to preview"),
  ]) {
    const result = await control.evaluate((element) => {
      const panel = element
        .closest(".keyword-pack-toolbar")
        .getBoundingClientRect();
      const rect = element.getBoundingClientRect();
      return {
        font: getComputedStyle(element).fontSize,
        left: rect.left - panel.left,
        right: rect.right - panel.right,
      };
    });
    expect(result.font).toBe(`${14 * scale}px`);
    expect(result.left).toBeGreaterThanOrEqual(0);
    expect(result.right).toBeLessThanOrEqual(1);
  }
  return geometry;
}

async function inspectColumns(page) {
  const region = page.getByRole("region", {
    name: "Keyword catalog",
    exact: true,
  });
  await region.focus();
  await expect(region).toBeFocused();
  expect(
    await region.evaluate((element) => getComputedStyle(element).outlineStyle),
  ).not.toBe("none");
  const scrollable = await region.evaluate(
    (element) => element.scrollWidth > element.clientWidth,
  );
  if (scrollable) {
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(() => region.evaluate((element) => element.scrollLeft))
      .toBeGreaterThan(0);
    await region.evaluate((element) => {
      element.scrollLeft = 0;
    });
  }
  const splitWords = await region
    .locator("th, td:not(:nth-child(4))")
    .evaluateAll((cells) => {
      const split = [];
      for (const cell of cells) {
        const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          for (const match of node.textContent.matchAll(/[A-Za-z]{8,}/g)) {
            const range = document.createRange();
            range.setStart(node, match.index);
            range.setEnd(node, match.index + match[0].length);
            if (
              [...range.getClientRects()].filter(
                (rect) => rect.width && rect.height,
              ).length > 1
            )
              split.push(match[0]);
          }
        }
      }
      return [...new Set(split)];
    });
  expect(splitWords).toEqual([]);
}

async function upload(page, content, keyboard = false) {
  const file = {
    name: "keywords.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(content),
  };
  if (keyboard) {
    await page.getByLabel("Upload CSV to preview").focus();
    const chooser = page.waitForEvent("filechooser");
    await page.keyboard.press("Enter");
    await (await chooser).setFiles(file);
  } else {
    await page.getByLabel("Upload CSV to preview").setInputFiles(file);
  }
  return page.getByRole("region", { name: "CSV preview", exact: true });
}

async function snapshot(page, target) {
  const response = await page.request.get(`${target}/__test/snapshot`);
  expect(response.ok()).toBe(true);
  return response.json();
}

async function evidence(page, kind, width, scale, geometry) {
  if (!process.env.KEYWORD_EVIDENCE_DIR) return;
  const directory = process.env.KEYWORD_EVIDENCE_DIR;
  await mkdir(directory, { recursive: true });
  await writeFile(
    `${directory}/${kind}-${width}-${scale * 100}.json`,
    `${JSON.stringify(geometry, null, 2)}\n`,
  );
  await page
    .locator(
      kind === "review"
        ? ".keyword-pack-proposals li"
        : ".keyword-pack-toolbar",
    )
    .first()
    .scrollIntoViewIfNeeded();
  await page.screenshot({
    path: `${directory}/${kind}-${width}-${scale * 100}.png`,
    fullPage: false,
  });
}

for (const width of [1366, 760, 320])
  for (const scale of [1, 2]) {
    test(`keyword actual read-only catalog and keyboard at ${width}/${scale * 100}%`, async ({
      page,
    }) => {
      test.skip(
        !process.env.KEYWORD_READONLY_API_URL,
        "Explicit populated read-only API required",
      );
      const beforeResponse = await page.request.get(
        `${process.env.KEYWORD_READONLY_API_URL}/api/offertoday-keyword-packs`,
      );
      expect(beforeResponse.ok()).toBe(true);
      const before = await beforeResponse.json();
      const mutations = [];
      await page.route(/^https?:\/\/[^/]+\/api\//, (route) => {
        if (route.request().method() !== "GET") {
          mutations.push(route.request().method());
          return route.fulfill({
            status: 405,
            json: { detail: "Read-only verification" },
          });
        }
        return route.continue();
      });
      await page.setViewportSize({ width, height: 900 });
      await textSize(page, scale);
      await page.goto("/#offertoday-keywords");
      const region = page.getByRole("region", {
        name: "Keyword catalog",
        exact: true,
      });
      await expect(region.locator("tbody tr")).toHaveCount(before.items.length);
      const filter = page.getByRole("textbox", { name: "Filter keywords" });
      await filter.focus();
      await page.keyboard.type("impossible-keyword-unique-no-match");
      await expect(
        page.getByText("No matching keywords. Try a different filter."),
      ).toBeVisible();
      await filter.clear();
      await expect(region.locator("tbody tr")).toHaveCount(before.items.length);
      await inspectColumns(page);
      const geometry = await bounds(page, scale);
      await evidence(page, "readonly", width, scale, geometry);
      const after = await page.request.get(
        `${process.env.KEYWORD_READONLY_API_URL}/api/offertoday-keyword-packs`,
      );
      expect(await after.json()).toEqual(before);
      expect(mutations).toEqual([]);
    });

    test(`keyword actual PostgreSQL download-review-confirm-reload at ${width}/${scale * 100}%`, async ({
      page,
    }) => {
      test.skip(
        !process.env.KEYWORD_CANARY_API_URL,
        "Exact owned PostgreSQL canary required",
      );
      const target = process.env.KEYWORD_CANARY_API_URL;
      expect(
        (await (await page.request.get(`${target}/health`)).json())
          .owned_database,
      ).toBe("keyword_review_browser_test");
      expect((await page.request.post(`${target}/__test/reset`)).ok()).toBe(
        true,
      );
      const before = await snapshot(page, target);
      await forwardCanaryApi(page, target);
      const errors = [];
      const commands = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("request", (request) => {
        if (new URL(request.url()).pathname.endsWith("/csv/confirm"))
          commands.push(request.postDataJSON());
      });
      await page.setViewportSize({ width, height: 900 });
      await textSize(page, scale);
      await page.goto("/#offertoday-keywords");
      await expect(
        page
          .getByRole("region", { name: "Keyword catalog" })
          .locator("tbody tr"),
      ).toHaveCount(4);
      await bounds(page, scale);
      const downloadPromise = page.waitForEvent("download");
      await page
        .getByRole("button", { name: "Download CSV", exact: true })
        .focus();
      await page.keyboard.press("Enter");
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toBe("offertoday-keyword-packs.csv");
      const downloaded = await readFile(await download.path(), "utf8");
      expect(downloaded.split("\r\n")[0]).toBe(header);
      expect(downloaded).toContain("Original Python notes");
      const readPreview = page.waitForResponse((response) =>
        new URL(response.url()).pathname.endsWith("/csv/preview"),
      );
      const previewRegion = await upload(page, editedCsv, true);
      const actualPreview = await (await readPreview).json();
      expect(actualPreview.valid).toBe(true);
      expect(actualPreview.diff.map((item) => item.action)).toEqual([
        "disable",
        "update",
        "add",
        "unchanged",
      ]);
      await expect(previewRegion).toContainText("3 changes will be applied");
      for (const item of actualPreview.diff.filter(
        (item) => item.action !== "unchanged",
      )) {
        await expect(previewRegion).toContainText(item.keyword);
        await expect(previewRegion).toContainText(item.notes);
        await expect(previewRegion).toContainText(`Row ${item.row}`);
      }
      await expect(previewRegion).toContainText("Old classification label");
      await expect(previewRegion).toContainText(
        "Enabled keywords: 4 → 4 (change: 0)",
      );
      const proposed = await snapshot(page, target);
      expect(proposed.items).toEqual(before.items);
      expect(proposed.logs).toEqual([]);
      expect(proposed.reviews).toHaveLength(1);
      expect(proposed.reviews[0].consumed).toBe(false);
      expect(commands).toEqual([]);
      const geometry = await bounds(page, scale);
      await evidence(page, "review", width, scale, geometry);
      const summary = previewRegion.locator("summary");
      await summary.focus();
      await page.keyboard.press("Enter");
      await expect(
        previewRegion.getByRole("heading", {
          name: `Row ${actualPreview.diff.find((item) => item.action === "unchanged").row} · Unchanged`,
        }),
      ).toBeVisible();
      await bounds(page, scale);
      await previewRegion
        .getByRole("button", { name: "Confirm and apply" })
        .focus();
      await page.keyboard.press("Enter");
      await expect(
        page
          .getByRole("status")
          .filter({ hasText: "Keyword changes applied successfully." }),
      ).toBeVisible();
      expect(commands).toEqual([
        {
          confirmation_token: actualPreview.confirmation_token,
          csv_hash: actualPreview.csv_hash,
        },
      ]);
      const applied = await snapshot(page, target);
      const entries = Object.fromEntries(
        applied.items.map((item) => [item.normalized_keyword, item]),
      );
      expect(applied.logs).toEqual([
        { added: 1, updated: 1, disabled: 1, csv_hash: actualPreview.csv_hash },
      ]);
      expect(applied.reviews[0].consumed).toBe(true);
      expect(entries.python.enabled).toBe(false);
      expect(entries.sql.notes).toBe(longNotes);
      expect(entries["workflow中文"].enabled).toBe(true);
      for (const key of ["rust", "java"])
        expect(entries[key]).toEqual(
          before.items.find((item) => item.normalized_keyword === key),
        );
      for (const key of ["python", "sql"])
        for (const field of [
          "last_new_job_ids",
          "last_duplicate_rate",
          "last_run_at",
        ])
          expect(entries[key][field]).toEqual(
            before.items.find((item) => item.normalized_keyword === key)[field],
          );
      const replay = await page.request.post(
        `${target}/api/offertoday-keyword-packs/csv/confirm`,
        { data: commands[0] },
      );
      expect(replay.status()).toBe(409);
      expect((await replay.json()).detail.code).toBe(
        "KEYWORD_CSV_REVIEW_STALE",
      );
      expect(await snapshot(page, target)).toEqual(applied);
      await page.reload();
      const catalog = page.getByRole("region", { name: "Keyword catalog" });
      await expect(catalog.locator("tbody tr")).toHaveCount(5);
      await expect(catalog).toContainText(longNotes);
      await inspectColumns(page);
      await bounds(page, scale);
      expect(errors).toEqual([]);
    });
  }

test("actual no-op and invalid CSV leave authored catalog and audit log untouched", async ({
  page,
}) => {
  test.skip(
    !process.env.KEYWORD_CANARY_API_URL,
    "Exact owned PostgreSQL canary required",
  );
  const target = process.env.KEYWORD_CANARY_API_URL;
  expect((await page.request.post(`${target}/__test/reset`)).ok()).toBe(true);
  const before = await snapshot(page, target);
  await forwardCanaryApi(page, target);
  await page.setViewportSize({ width: 320, height: 900 });
  await textSize(page, 2);
  await page.goto("/#offertoday-keywords");
  const exported = await (
    await page.request.get(`${target}/api/offertoday-keyword-packs/csv`)
  ).text();
  const region = await upload(page, exported);
  await expect(region).toContainText("No catalog changes");
  await expect(
    region.getByRole("button", { name: "Confirm and apply" }),
  ).toBeDisabled();
  const unchanged = await snapshot(page, target);
  expect(unchanged.items).toEqual(before.items);
  expect(unchanged.logs).toEqual([]);
  await upload(page, csv([row("Go"), row("  go  ")]));
  await expect(region).toContainText("Row 3: Keyword duplicates another row");
  await expect(
    region.getByRole("button", { name: "Confirm and apply" }),
  ).toBeDisabled();
  const invalid = await snapshot(page, target);
  expect(invalid).toEqual(unchanged);
  await bounds(page, 2);
});

test("actual stale PostgreSQL review blocks reuse and recovers with an explicit fresh upload", async ({
  page,
}) => {
  test.skip(
    !process.env.KEYWORD_CANARY_API_URL,
    "Exact owned PostgreSQL canary required",
  );
  const target = process.env.KEYWORD_CANARY_API_URL;
  expect((await page.request.post(`${target}/__test/reset`)).ok()).toBe(true);
  await forwardCanaryApi(page, target);
  await page.setViewportSize({ width: 320, height: 900 });
  await textSize(page, 2);
  await page.goto("/#offertoday-keywords");
  const region = await upload(page, editedCsv);
  await expect(region).toContainText("3 changes will be applied");
  expect((await page.request.post(`${target}/__test/change`)).ok()).toBe(true);
  const changed = await snapshot(page, target);
  await region.getByRole("button", { name: "Confirm and apply" }).click();
  await expect(page.getByRole("alert")).toContainText("Upload the CSV again");
  await expect(
    region.getByRole("button", { name: "Confirm and apply" }),
  ).toBeDisabled();
  await expect(region).toContainText(longNotes);
  expect(await snapshot(page, target)).toEqual(changed);
  await upload(page, editedCsv);
  await expect(
    region.getByRole("button", { name: "Confirm and apply" }),
  ).toBeEnabled();
  await region.getByRole("button", { name: "Confirm and apply" }).click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Keyword changes applied successfully." }),
  ).toBeVisible();
  expect((await snapshot(page, target)).logs).toHaveLength(1);
  await bounds(page, 2);
});
