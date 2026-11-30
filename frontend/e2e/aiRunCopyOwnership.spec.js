import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const api = process.env.AI_RUN_COPY_API;
const artifacts = process.env.AI_RUN_COPY_EVIDENCE_DIR;
const first = '00000000-0000-4000-8000-000000000169';
const second = '00000000-0000-4000-8000-000000000168';
const layouts = [[1366, 1], [1366, 2], [760, 1], [760, 2], [320, 1], [320, 2]];

async function open({ page, context, request, routes }, info, width = 1366, scale = 1, forced = false) {
  if (!api || !artifacts) throw Error('Use the owned AI run copy runner');
  await mkdir(artifacts, { recursive: true });
  const get = async endpoint => {
    const response = await request.get(api + endpoint); expect(response.status()).toBe(200); return response.json();
  };
  const before = await get('/api/test/run-copy-state'); expect(Object.keys(before)).toHaveLength(44);
  const calls = [], errors = [];
  let replace = false;
  page.on('pageerror', error => errors.push(error.message));
  await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
    const req = route.request(), url = new URL(req.url()), endpoint = url.pathname + url.search;
    calls.push({ method: req.method(), endpoint });
    if (req.method() !== 'GET') throw Error('UUID copy must not issue an API command');
    const response = await route.fetch({ url: api + endpoint, maxRetries: 0 });
    expect(response.status()).toBe(200);
    if (replace && url.pathname === '/api/ai/runs' && url.searchParams.get('monitor') === 'true') {
      const body = await response.json();
      await route.fulfill({ response, json: { ...body, runs: body.runs.filter(run => run.id !== first) } });
    } else await route.fulfill({ response });
  });
  const cdp = await context.newCDPSession(page);
  const { arguments: args } = await cdp.send('Browser.getBrowserCommandLine');
  const browser = { version: await cdp.send('Browser.getVersion'),
    binary: path.basename(args[0]), headless: args.some(value => value.startsWith('--headless')) };
  await cdp.detach();
  expect(browser.binary).toBe('chrome-headless-shell'); expect(browser.headless).toBe(true);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width, height: 900 });
  if (forced) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await page.addInitScript(value => {
    document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${16 * value}px`; }, { once: true });
    const clipboard = navigator.clipboard;
    const nativeWrite = clipboard.writeText.bind(clipboard), nativeRead = clipboard.readText.bind(clipboard);
    const fault = { kind: 'success', calls: [], settled: 0, release: null, reject: null,
      read: nativeRead, nativeWrite };
    const writeText = async value => {
      fault.calls.push(value);
      try {
        if (fault.kind === 'reject') throw Error('Controlled private clipboard denial');
        if (fault.kind === 'hold') await new Promise((resolve, reject) => {
          fault.release = resolve; fault.reject = reject;
        });
        await nativeWrite(value);
      } finally { fault.settled += 1; }
    };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, get() {
      if (fault.kind === 'getter') throw Error('Controlled private clipboard getter');
      if (fault.kind === 'missing') return undefined;
      if (fault.kind === 'method') return {};
      if (fault.kind === 'noncallable') return { writeText: 1 };
      return { writeText };
    } });
    window.__runCopy = fault;
  }, scale);
  await page.goto('/#ai');
  const card = id => page.getByTestId('run-monitor-card').filter({ hasText: id });
  const button = id => page.getByRole('button', { name: `Copy run UUID ${id}`, exact: true });
  const status = id => card(id).getByRole('status', { name: `Run UUID copy ${id}`, exact: true });
  const refresh = page.getByRole('button', { name: 'Refresh AI console', exact: true });
  await expect(button(first)).toBeVisible(); await expect(button(second)).toBeVisible();
  await expect(refresh).toHaveAttribute('aria-busy', 'false');
  await expect(page.getByRole('region', { name: 'Run history and inspection' }).getByRole('link', { name: first, exact: true })).toBeVisible();
  const filename = `${info.project.name}-${info.title.replace(/[^a-zA-Z0-9]+/g, '-')}`;
  const states = [];
  const capture = async label => {
    await button(first).scrollIntoViewIfNeeded();
    const geometry = await card(first).evaluate(element => {
      const copy = element.querySelector('button[aria-label^="Copy run UUID"]');
      const message = element.querySelector('[role="status"]');
      const rect = copy.getBoundingClientRect();
      return { main: [document.querySelector('main').clientWidth, document.querySelector('main').scrollWidth],
        card: [element.clientWidth, element.scrollWidth], button: { width: rect.width, height: rect.height },
        uuidFont: getComputedStyle(element.querySelector('.ai-run-id')).fontSize,
        message: message && { text: message.textContent, font: getComputedStyle(message).fontSize },
        focused: document.activeElement?.getAttribute('aria-label'),
        rootFont: getComputedStyle(document.documentElement).fontSize };
    });
    states.push({ label, geometry });
    await page.screenshot({ path: path.join(artifacts, `${filename}-${label}.png`) });
    return geometry;
  };
  const finish = async () => {
    expect(errors).toEqual([]); expect(calls.every(call => call.method === 'GET')).toBe(true);
    const after = await get('/api/test/run-copy-state'); expect(after).toEqual(before);
    await writeFile(path.join(artifacts, `${filename}-result.json`), JSON.stringify({
      browser, width, scale, forced, before, after, calls, errors, states,
      clipboardCalls: await page.evaluate(() => window.__runCopy.calls),
    }, null, 2));
  };
  return { page, card, button, status, refresh, calls, capture, finish,
    replace() { replace = true; },
    fault: kind => page.evaluate(value => { window.__runCopy.kind = value; }, kind),
    count: () => page.evaluate(() => window.__runCopy.calls.length),
    read: () => page.evaluate(() => window.__runCopy.read()),
    settle: outcome => page.evaluate(value => {
      if (value === 'resolve') window.__runCopy.release();
      else window.__runCopy.reject(Error('Controlled old clipboard rejection'));
    }, outcome) };
}

for (const kind of ['missing', 'duplicate', 'local failure']) {
  test(`UUID copy baseline ${kind}`, async ({ page, context, request, routes }, info) => {
    const f = await open({ page, context, request, routes }, info);
    await f.fault(kind === 'missing' ? 'missing' : kind === 'duplicate' ? 'hold' : 'reject');
    await f.button(first).focus(); await f.page.keyboard.press('Enter');
    try {
      if (kind === 'duplicate') {
        await f.page.keyboard.press('Enter'); await f.page.keyboard.press('Space');
        await f.button(first).evaluate(element => { element.click(); element.click(); });
        await f.capture('pending'); expect(await f.count()).toBe(1);
        await expect(f.button(first)).toHaveAttribute('aria-busy', 'true');
      } else {
        await f.capture('failure');
        await expect(f.status(first)).toContainText('Unable to copy the run UUID. Select and copy the UUID shown above.');
        await expect(f.page.getByText(`Copied run UUID ${first}.`, { exact: true })).toHaveCount(0);
      }
      await f.finish();
    } finally { if (kind === 'duplicate') await f.settle('reject'); }
  });
}

for (const [width, scale, forced = false] of [...layouts, [320, 2, true]]) {
  test(`UUID copy workflow ${width}px ${scale * 100}%${forced ? ' forced' : ''}`, async ({ page, context, request, routes }, info) => {
    const f = await open({ page, context, request, routes }, info, width, scale, forced);
    const initialCalls = f.calls.length;
    await f.button(first).focus(); await f.page.keyboard.press('Enter');
    await expect(f.status(first)).toHaveText(`Copied run UUID ${first}.`);
    expect(await f.read()).toBe(first); expect(f.calls).toHaveLength(initialCalls);
    await expect(f.button(first)).toBeFocused();
    const geometry = await f.capture('copied');
    expect(geometry.button.width).toBeGreaterThanOrEqual(44); expect(geometry.button.height).toBeGreaterThanOrEqual(44);
    expect(geometry.uuidFont).toBe(`${14 * scale}px`); expect(geometry.message.font).toBe(`${14 * scale}px`);
    expect(geometry.main[1]).toBeLessThanOrEqual(geometry.main[0] + 1);
    expect(geometry.card[1]).toBeLessThanOrEqual(geometry.card[0] + 1);
    const selectedText = await f.card(first).locator('.ai-run-id').evaluate(element => {
      const range = document.createRange(); range.selectNodeContents(element);
      const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
      const value = selection.toString(); selection.removeAllRanges(); return value;
    });
    expect(selectedText).toBe(first);
    await f.card(first).getByRole('link', { name: 'Inspect run outcomes', exact: true }).click();
    const inspection = f.page.getByRole('region', { name: `Inspect run ${first}`, exact: true });
    await expect(inspection.getByRole('heading', { name: `Run details: ${first}`, exact: true })).toBeFocused();
    await expect(inspection.locator('.ai-inspection-identity code')).toHaveText(first);
    await expect(inspection).toContainText('0 selected');
    await inspection.getByRole('link', { name: 'Close run details', exact: true }).click();
    await f.refresh.click(); await expect(f.refresh).toHaveAttribute('aria-busy', 'false');
    await expect(f.status(first)).toHaveText(`Copied run UUID ${first}.`);
    await f.page.reload(); await expect(f.button(first)).toBeVisible(); await expect(f.status(first)).toHaveCount(0);
    await f.page.goto(`/#ai?run=${second}`);
    const returned = f.page.getByRole('region', { name: `Inspect run ${second}`, exact: true });
    await expect(returned.locator('.ai-inspection-identity code')).toHaveText(second);
    await returned.getByRole('link', { name: 'Close run details', exact: true }).click();
    await expect(f.button(first)).toBeVisible(); await expect(f.status(first)).toHaveCount(0);
    await f.button(second).click(); await expect(f.status(second)).toHaveText(`Copied run UUID ${second}.`);
    expect(await f.read()).toBe(second); await expect(f.status(first)).toHaveCount(0);
    await f.finish();
  });
}

for (const kind of ['missing', 'method', 'noncallable', 'getter', 'reject']) for (const [width, scale] of [[1366, 1], [320, 2]]) {
  test(`UUID copy failure ${kind} ${width}px ${scale * 100}%`, async ({ page, context, request, routes }, info) => {
    const f = await open({ page, context, request, routes }, info, width, scale);
    await f.fault(kind); const prior = f.calls.length;
    await f.button(first).focus(); await f.page.keyboard.press('Space');
    await expect(f.status(first)).toContainText('Unable to copy the run UUID. Select and copy the UUID shown above.');
    await expect(f.status(first)).not.toContainText('private'); await expect(f.status(second)).toHaveCount(0);
    await expect(f.button(first)).toBeFocused(); expect(f.calls).toHaveLength(prior);
    const geometry = await f.capture('failure');
    expect(geometry.card[1]).toBeLessThanOrEqual(geometry.card[0] + 1);
    await f.fault('hold'); await f.button(first).click();
    try {
      await expect(f.button(first)).toHaveAttribute('aria-busy', 'true');
      await expect(f.button(first)).toHaveAttribute('aria-disabled', 'true');
      expect(await f.button(first).evaluate(element => element.disabled)).toBe(false);
      const count = await f.count();
      await f.button(first).evaluate(element => { element.click(); element.click(); });
      await f.page.keyboard.press('Enter'); await f.page.keyboard.press('Space'); expect(await f.count()).toBe(count);
      await f.refresh.focus(); await f.settle('resolve');
      await expect(f.status(first)).toHaveText(`Copied run UUID ${first}.`);
      expect(await f.read()).toBe(first); await expect(f.refresh).toBeFocused();
      expect(f.calls).toHaveLength(prior); await f.finish();
    } finally { await f.settle('reject'); }
  });
}

for (const outcome of ['resolve', 'reject']) for (const [width, scale] of [[1366, 1], [320, 2]]) {
  test(`UUID copy late ${outcome} ${width}px ${scale * 100}%`, async ({ page, context, request, routes }, info) => {
    const f = await open({ page, context, request, routes }, info, width, scale);
    await f.fault('hold'); await f.button(first).click();
    try {
      await expect(f.button(first)).toHaveAttribute('aria-busy', 'true');
      f.replace(); await f.refresh.click();
      await expect(f.button(first)).toHaveCount(0); await f.button(second).focus();
      await f.settle(outcome);
      await expect.poll(() => f.page.evaluate(() => window.__runCopy.settled)).toBe(1);
      await expect(f.button(second)).toBeFocused(); await expect(f.status(second)).toHaveCount(0);
      await expect(f.page.getByText(`Copied run UUID ${first}.`, { exact: true })).toHaveCount(0);
      await expect(f.page.getByText('Unable to copy the run UUID.', { exact: true })).toHaveCount(0);
      await f.fault('success'); await f.button(second).click();
      await expect(f.status(second)).toHaveText(`Copied run UUID ${second}.`); expect(await f.read()).toBe(second);
      await f.finish();
    } finally { await f.settle('reject'); }
  });
}
