import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import { expectWholeWords } from './textGeometryAssertions.js';

const api = process.env.AI_HISTORY_PARENT_API;
const primary = 'owned-paged-run', alternate = 'owned-other-run';
const itemPath = (run, page = 1, outcome = 'failed') => `/api/ai/runs/${run}/items?page=${page}&page_size=50${outcome === 'all' ? '' : `&status=${outcome}`}`;

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`AI History validates item parents through native recovery at ${width}/${scale * 100}%`, async ({ page, request, routes }, info) => {
    test.skip(!api, 'Requires owned PostgreSQL parent-run API');
    const get = async path => {
      const response = await request.get(`${api}${path}`);
      expect(response.status()).toBe(200); return response.json();
    };
    const before = await get('/api/test/ai-history-response-state');
    const first = await get(itemPath(primary)), second = await get(itemPath(primary, 2));
    const other = await get(itemPath(alternate));
    const excluded = await get(itemPath(primary, 1, 'excluded'));
    expect(first.items.every(item => item.run_id === primary)).toBe(true);
    expect(other.items.every(item => item.run_id === alternate)).toBe(true);
    expect(other.items.some(item => first.items.some(original => original.job_id === item.job_id))).toBe(false);
    const calls = [], commands = [], errors = [], deliveries = [];
    let phase = 'initial-foreign', gate, release, held = false;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async (route, req) => {
      const url = new URL(req.url()), path = url.pathname + url.search;
      const captured = phase, capturedGate = gate;
      calls.push({ path, method: req.method(), phase: captured });
      if (req.method() !== 'GET' && !(req.method() === 'POST' && url.pathname === '/api/ai/pending/preview')) {
        commands.push(path); await route.abort(); return;
      }
      const response = await route.fetch({ url: `${api}${path}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      const match = url.pathname.match(/^\/api\/ai\/runs\/(owned-paged-run|owned-other-run)\/items$/);
      if (!match || !captured.endsWith('foreign')) { await route.fulfill({ response }); return; }
      const actual = await response.json();
      const foreignRun = match[1] === primary ? alternate : primary;
      const foreignResponse = await route.fetch({ url: `${api}/api/ai/runs/${foreignRun}/items${url.search}`, maxRetries: 0 });
      expect(foreignResponse.status()).toBe(200);
      const foreign = await foreignResponse.json();
      expect(foreign.items.length).toBeGreaterThan(0);
      for (const key of ['page', 'page_size', 'total', 'total_pages']) expect(foreign[key]).toBe(actual[key]);
      expect(foreign.items.every(item => item.run_id === foreignRun)).toBe(true);
      // A single conflicting row must reject the whole page; later phases send a whole foreign page.
      const delivered = captured === 'initial-foreign'
        ? { ...actual, items: [foreign.items[0], ...actual.items.slice(1)] } : foreign;
      deliveries.push({ phase: captured, path, expectedRun: match[1], deliveredRun: foreignRun, rows: delivered.items.length });
      if (captured === 'held-foreign') { held = true; await capturedGate; }
      await route.fulfill({ response, json: delivered });
    });
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(value => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${value * 100}%`;
    }, { once: true }), scale);
    await page.addInitScript(() => {
      const fetch = window.fetch; window.__parentReads = [];
      window.fetch = function (input, options) {
        const path = new URL(typeof input === 'string' ? input : input.url, location.href);
        if (window.__observeParents && path.pathname.endsWith('/items')) {
          const read = { path: path.pathname + path.search, aborted: false };
          window.__parentReads.push(read);
          (options?.signal || input.signal)?.addEventListener('abort', () => { read.aborted = true; }, { once: true });
        }
        return fetch.call(this, input, options);
      };
    });
    await page.goto(`/#ai?run=${primary}`);
    const history = page.getByRole('region', { name: 'Run history and inspection', exact: true });
    let selected = primary;
    const inspection = () => history.getByRole('region', { name: `Inspect run ${selected}`, exact: true });
    const rows = () => inspection().locator('.ai-history-items li');
    const alert = () => inspection().getByRole('alert');
    const settled = async () => {
      await expect(history.getByRole('button', { name: 'Refresh history', exact: true })).toBeEnabled();
      await expect(inspection().getByRole('status', { name: /^(Loading run|Refreshing run)/ })).toHaveCount(0);
      await expect(inspection().getByRole('button', { name: 'Retry this run’s failed jobs (120)' })).toBeEnabled();
    };
    const exactRows = async result => {
      await expect(rows()).toHaveCount(result.items.length);
      await expect(rows().locator('strong')).toHaveText(result.items.map(item => `Job ${item.job_id}`));
    };
    const key = async name => { await history.getByRole('button', { name, exact: true }).focus(); await page.keyboard.press('Enter'); };
    const retry = async (expected, path) => {
      phase = 'valid'; const count = calls.length;
      await key('Retry run items'); await exactRows(expected); await settled();
      await expect(alert()).toHaveCount(0);
      expect(calls.slice(count)).toEqual([{ path, method: 'GET', phase: 'valid' }]);
    };
    await expect(alert()).toContainText('Run items are unavailable. Run items response is unavailable.');
    await settled(); await expect(rows()).toHaveCount(0);
    await expect(inspection().getByText('No items match this outcome.', { exact: true })).toHaveCount(0);
    await retry(first, itemPath(primary));

    phase = 'next-foreign'; await key('Next items');
    await expect(alert()).toContainText('previous failed items remain visible'); await settled();
    await exactRows(first); await expect(inspection().getByText('Page 1 of 3', { exact: true })).toBeVisible();
    await expect(inspection().getByRole('button', { name: 'Next items' })).toBeDisabled();
    await retry(second, itemPath(primary, 2));

    phase = 'refresh-foreign'; await key('Refresh history');
    await expect(alert()).toContainText('previous failed items remain visible'); await settled(); await exactRows(second);
    await expectWholeWords(alert(), 5);
    await expect(alert().getByRole('button', { name: 'Copy diagnostic ID' })).toHaveCount(0);
    const geometry = await alert().evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth,
      font: getComputedStyle(element).fontSize, main: [document.querySelector('main').clientWidth, document.querySelector('main').scrollWidth] }));
    expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
    expect(geometry.main[1]).toBeLessThanOrEqual(geometry.main[0] + 1);
    expect(geometry.font).toBe(`${16 * scale}px`);
    if (width === 320 && scale === 2) await alert().screenshot({ path: info.outputPath('parent-error.png') });
    await retry(second, itemPath(primary, 2));

    phase = 'selection-foreign'; selected = alternate;
    await history.getByRole('link', { name: alternate, exact: true }).click();
    await expect(alert()).toContainText('Run items are unavailable'); await settled(); await expect(rows()).toHaveCount(0);
    await expect(inspection().getByRole('heading', { name: `Run details: ${alternate}`, exact: true })).toBeFocused();
    await retry(other, itemPath(alternate));

    gate = new Promise(resolve => { release = resolve; }); phase = 'held-foreign';
    await page.evaluate(() => { window.__observeParents = true; });
    try {
      await key('Next items'); await expect.poll(() => held).toBe(true);
      await exactRows(other);
      phase = 'valid'; selected = primary;
      await history.getByRole('link', { name: primary, exact: true }).click();
      await exactRows(first); await settled();
      await expect.poll(() => page.evaluate(path => window.__parentReads.find(read => read.path === path), itemPath(alternate, 2)))
        .toEqual({ path: itemPath(alternate, 2), aborted: true });
    } finally { release(); }
    await routes.remove(); await exactRows(first); await expect(alert()).toHaveCount(0);
    await routes.route(/^https?:\/\/[^/]+\/api\//, async (route, req) => {
      const url = new URL(req.url());
      if (req.method() !== 'GET' && !(req.method() === 'POST' && url.pathname === '/api/ai/pending/preview')) {
        commands.push(url.pathname); await route.abort(); return;
      }
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(response.status()).toBe(200); await route.fulfill({ response });
    });
    await inspection().getByLabel('Item outcome').selectOption('excluded'); await exactRows(excluded); await settled();
    await inspection().getByLabel('Item outcome').selectOption('running');
    await expect(inspection().getByText('No items match this outcome.', { exact: true })).toBeVisible(); await settled();
    await history.getByRole('link', { name: 'owned-empty-run', exact: true }).click(); selected = 'owned-empty-run';
    await expect(inspection().getByText('No items match this outcome.', { exact: true })).toBeVisible();
    await history.getByRole('link', { name: primary, exact: true }).click(); selected = primary;
    await inspection().getByRole('link', { name: 'Close run details', exact: true }).click();
    await history.getByRole('link', { name: primary, exact: true }).click();
    await page.reload(); await exactRows(first); await settled();
    expect(new URL(page.url()).hash).toBe(`#ai?run=${primary}`);
    await routes.remove();
    const after = await get('/api/test/ai-history-response-state');
    expect(Object.keys(before)).toHaveLength(44); expect(after).toEqual(before);
    expect(commands).toEqual([]); expect(errors).toEqual([]);
    expect(new Set(deliveries.map(row => row.phase))).toEqual(new Set([
      'initial-foreign', 'next-foreign', 'refresh-foreign', 'selection-foreign', 'held-foreign',
    ]));
    console.log(JSON.stringify({ owner: info.project.name, width, scale, before, after, calls, deliveries, commands, errors, geometry }));
  });
}
