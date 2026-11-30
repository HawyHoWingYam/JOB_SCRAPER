import { expect } from "@playwright/test";
import { test } from "./routeLifecycle";
import fs from "node:fs/promises";
import path from "node:path";

const api = process.env.MANUAL_OWNER_API;
const research = process.env.MANUAL_OWNER_RESEARCH;
const taskA = "00000000-0000-0000-0000-00000000000c";
const taskB = "00000000-0000-0000-0000-00000000000b";
const gate = () => {
  let release;
  const promise = new Promise((resolve) => {
    release = resolve;
  });
  return { promise, release };
};

async function setup(page, routes) {
  if (!api || !research)
    throw new Error("Use the owned manual recovery runner");
  const state = {
    calls: [],
    online: true,
    heldHealth: null,
    heldReuse: null,
    heldCommand: null,
    reuseFailure: false,
    healthHeld: 0,
    healthDone: 0,
    reuseHeld: 0,
    reuseDone: 0,
    commandDone: false,
  };
  await routes.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    state.calls.push({
      path: url.pathname,
      method: request.method(),
      body: request.postDataJSON(),
    });
    if (url.pathname.endsWith("/resume")) {
      if (!state.heldCommand) throw new Error("Unexpected source command");
      await state.heldCommand.promise;
      await route.fulfill({ status: 202, json: { status: "accepted" } });
      state.commandDone = true;
      return;
    }
    if (request.method() !== "GET")
      throw new Error(`Unexpected write ${url.pathname}`);
    const response = await route.fetch({
      url: `${api}${url.pathname}${url.search}`,
      maxRetries: 0,
    });
    return route.fulfill({ response });
  });
  await routes.route(
    (url) => url.port === "47652",
    async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      state.calls.push({
        path: url.pathname,
        method: req.method(),
        body: req.postDataJSON(),
      });
      if (url.pathname === "/health") {
        const held = state.heldHealth,
          online = state.online;
        if (held) {
          state.healthHeld += 1;
          await held.promise;
        }
        await route.fulfill({
          status: online ? 200 : 503,
          json: online
            ? { status: "ok" }
            : { detail: "Current helper offline" },
        });
        if (held) state.healthDone += 1;
        return;
      }
      if (url.pathname === "/manual-actions/reuse-status") {
        const held = state.heldReuse,
          failure = state.reuseFailure;
        if (held) {
          state.reuseHeld += 1;
          await held.promise;
        }
        await route.fulfill({
          status: failure ? 503 : 200,
          json: failure
            ? { detail: "Controlled current connection failed" }
            : { available: Boolean(held), reason: "no_live_browser" },
        });
        if (held) state.reuseDone += 1;
        return;
      }
      throw new Error(`Unexpected helper command ${url.pathname}`);
    },
  );
  return state;
}

const panel = (page) => page.getByTestId("manual-action-recovery");
const fresh = (page) =>
  page.getByRole("button", { name: "Resume with Fresh Profile", exact: true });
const paint = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
async function select(page, id) {
  await page.evaluate((value) => {
    location.hash = `crawl-tasks?task=${value}`;
  }, id);
  await expect(
    page.locator(".crawl-tasks-detail-header .crawl-task-id"),
  ).toHaveText(id);
}
async function snapshot(request) {
  const response = await request.get(`${api}/api/test/manual-owner-state`);
  expect(response.ok()).toBe(true);
  return response.json();
}
async function evidence(
  page,
  request,
  before,
  state,
  testInfo,
  suffix,
  errors,
) {
  const after = await snapshot(request);
  expect(after.tables).toEqual(before.tables);
  expect(Object.keys(after.tables)).toHaveLength(44);
  expect(after.reads.every((read) => read.method === "GET")).toBe(true);
  expect(errors).toEqual([]);
  const id = `${testInfo.project.name}-${suffix}`;
  const open = page.getByRole('button', { name: 'Open Verification Browser', exact: true });
  await expect(open).toBeEnabled();
  await open.scrollIntoViewIfNeeded();
  const geometry = await open.evaluate(button => {
    const rect = button.getBoundingClientRect(), label = button.querySelector('span');
    const main = document.querySelector('main').getBoundingClientRect();
    const range = document.createRange(), brokenWords = [], outside = [];
    const text = label.firstChild;
    for (const word of text.textContent.matchAll(/\S+/g)) {
      range.setStart(text, word.index); range.setEnd(text, word.index + word[0].length);
      const lines = [...range.getClientRects()];
      if (lines.length > 1) brokenWords.push(word[0]);
      if (lines.some(line => line.left < rect.left || line.right > rect.right + 1)) outside.push(word[0]);
    }
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return { x: rect.x, right: rect.right, top: rect.top, bottom: rect.bottom,
      mainX: main.x, mainRight: main.right, viewport: innerWidth, height: innerHeight,
      fontSize: getComputedStyle(label).fontSize, brokenWords, outside,
      hit: hit === button || button.contains(hit) };
  });
  expect(geometry.x).toBeGreaterThanOrEqual(0);
  expect(geometry.right).toBeLessThanOrEqual(geometry.viewport + 1);
  expect(geometry.mainX).toBeGreaterThanOrEqual(0);
  expect(geometry.mainRight).toBeLessThanOrEqual(geometry.viewport + 1);
  expect(geometry.top).toBeGreaterThanOrEqual(0);
  expect(geometry.bottom).toBeLessThanOrEqual(geometry.height);
  expect(geometry.hit).toBe(true);
  expect(geometry.brokenWords).toEqual([]);
  expect(geometry.outside).toEqual([]);
  await fs.writeFile(
    path.join(research, `${id}.json`),
    JSON.stringify({ before, after, calls: state.calls, errors, geometry }, null, 2),
  );
  await page.screenshot({ path: path.join(research, `${id}-action.png`) });
  await panel(page).getByRole('heading').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(research, `${id}-heading.png`) });
}

for (const width of [1366, 760, 320])
  for (const size of ["100%", "200%"]) {
    test(`actual Crawl recovery owns old health, reuse and command results ${width}px ${size}`, async ({
      page,
      routes,
      request,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const before = await snapshot(request);
      const state = await setup(page, routes);
      const health = gate(),
        oldReuse = gate(),
        read = gate(),
        command = gate();
      try {
        state.heldHealth = health;
        await page.goto(`/#crawl-tasks?task=${taskA}`);
        await page.evaluate((value) => {
          document.documentElement.style.fontSize = value;
        }, size);
        await expect(panel(page)).toBeVisible();
        await expect
          .poll(
            () => state.calls.filter((call) => call.path === "/health").length,
          )
          .toBeGreaterThan(0);
        state.online = false;
        state.heldHealth = null;
        await select(page, taskB);
        await expect(
          panel(page).getByText("Host helper is offline", { exact: true }),
        ).toBeVisible();
        health.release();
        await expect.poll(() => state.healthDone).toBe(state.healthHeld);
        await paint(page);
        await expect(
          panel(page).getByText("Host helper is offline", { exact: true }),
        ).toBeVisible();
        expect(
          state.calls.filter(
            (call) => call.path === "/manual-actions/reuse-status",
          ),
        ).toHaveLength(0);

        // Later registrations own new requests; tracked older callbacks stay registered until teardown.
        const next = await setup(page, routes);
        next.heldReuse = oldReuse;
        await select(page, taskA);
        await expect
          .poll(
            () =>
              next.calls.filter(
                (call) => call.path === "/manual-actions/reuse-status",
              ).length,
          )
          .toBeGreaterThan(0);
        next.heldReuse = null;
        await select(page, taskB);
        await expect(
          page.getByRole("button", {
            name: "Open Verification Browser",
            exact: true,
          }),
        ).toBeEnabled();
        oldReuse.release();
        await expect.poll(() => next.reuseDone).toBe(next.reuseHeld);
        await paint(page);
        await expect(
          page.getByRole("button", {
            name: "Open Verification Browser",
            exact: true,
          }),
        ).toBeEnabled();
        expect(
          await page
            .getByRole("button", {
              name: "Resume Task with Open Browser",
              exact: true,
            })
            .count(),
        ).toBe(0);

        const current = await setup(page, routes);
        current.heldReuse = read;
        current.reuseFailure = true;
        current.heldCommand = command;
        await panel(page)
          .getByText("Advanced troubleshooting", { exact: true })
          .click();
        await page
          .getByRole("button", {
            name: "Check Browser Connection",
            exact: true,
          })
          .click();
        await expect
          .poll(
            () =>
              current.calls.filter(
                (call) => call.path === "/manual-actions/reuse-status",
              ).length,
          )
          .toBe(1);
        await fresh(page).evaluate((button) => {
          button.click();
          button.click();
        });
        await expect
          .poll(
            () =>
              current.calls.filter((call) => call.path.endsWith("/resume"))
                .length,
          )
          .toBe(1);
        read.release();
        await expect(panel(page).getByRole("alert")).toHaveText(
          "Controlled current connection failed",
        );
        await expect(fresh(page)).toBeDisabled();
        await expect(
          panel(page).getByText("Resume request in progress...", {
            exact: true,
          }),
        ).toBeVisible();
        const commands = current.calls.filter((call) =>
          call.path.endsWith("/resume"),
        );
        expect(commands).toEqual([
          {
            path: `/api/crawl-jobs/${taskB}/resume`,
            method: "POST",
            body: { strategy: "fresh_profile" },
          },
        ]);
        current.heldReuse = null;
        current.reuseFailure = false;
        await select(page, taskA);
        await expect(fresh(page)).toBeEnabled();
        const oldTaskReads = current.calls.filter((call) =>
          call.path.endsWith(`/tasks/${taskB}`),
        ).length;
        command.release();
        await expect.poll(() => current.commandDone).toBe(true);
        await paint(page);
        expect(
          current.calls.filter((call) => call.path.endsWith(`/tasks/${taskB}`)),
        ).toHaveLength(oldTaskReads);
        await expect(
          panel(page).getByText("Resume with fresh profile requested.", {
            exact: true,
          }),
        ).toHaveCount(0);
        await expect(panel(page).getByRole("alert")).toHaveCount(0);
        await expect(fresh(page)).toBeEnabled();
        state.calls.push(...next.calls, ...current.calls);
        await evidence(
          page,
          request,
          before,
          state,
          testInfo,
          `${width}-${size.slice(0, -1)}`,
          errors,
        );
      } finally {
        health.release();
        oldReuse.release();
        read.release();
        command.release();
      }
    });
  }
