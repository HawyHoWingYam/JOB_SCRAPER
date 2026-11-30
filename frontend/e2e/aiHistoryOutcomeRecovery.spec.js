import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import { expectWholeWords } from './textGeometryAssertions.js';

const api = process.env.AI_HISTORY_OUTCOME_API;
const runId = 'owned-paged-run';

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`AI History rejects mismatched outcomes and recovers exact scope at ${width}/${scale * 100}%`, async ({ page, request, routes }, info) => {
    test.skip(!api, 'Requires owned PostgreSQL AI History API');
    const get = async path => {
      const response = await request.get(`${api}${path}`);
      expect(response.status()).toBe(200); return response.json();
    };
    expect((await get('/health')).service).toBe('ai-run-item-smoke-api');
    const before = await get('/api/test/ai-history-response-state');
    const saved = await get(`/api/ai/runs/${runId}`);
    const itemPath = (page, status) => `/api/ai/runs/${runId}/items?page=${page}&page_size=50${status === 'all' ? '' : `&status=${status}`}`;
    const first = await get(itemPath(1, 'failed'));
    const second = await get(itemPath(2, 'failed'));
    const excluded = await get(itemPath(1, 'excluded'));
    const lastAll = await get(itemPath(3, 'all'));
    expect(saved.job_ids).toHaveLength(124); expect(first.total).toBe(120);
    expect(excluded.items).toHaveLength(3); expect(lastAll.items).toHaveLength(24);
    expect(lastAll.items.filter(item => item.status === 'failed')).toHaveLength(20);
    expect(lastAll.items.filter(item => item.status === 'excluded')).toHaveLength(3);
    expect(lastAll.items.filter(item => item.status === 'completed')).toHaveLength(1);
    const calls = [], commands = [], errors = [], deliveries = [];
    let delivery = 'initial-mismatch', gate, release, held = false;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async (route, req) => {
      const url = new URL(req.url()), path = url.pathname + url.search;
      const captured = delivery, capturedGate = gate;
      calls.push({ path, method: req.method(), phase: captured });
      if (req.method() !== 'GET' && !(req.method() === 'POST' && url.pathname === '/api/ai/pending/preview')) {
        commands.push(path); await route.abort(); return;
      }
      const response = await route.fetch({ url: `${api}${path}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      if (url.pathname !== `/api/ai/runs/${runId}/items`) {
        await route.fulfill({ response }); return;
      }
      const payload = await response.json();
      const selected = url.searchParams.get('status');
      expect(payload.items.length).toBeLessThanOrEqual(50);
      if (selected) expect(payload.items.every(item => item.status === selected)).toBe(true);
      const damaged = selected && captured.endsWith('mismatch') && payload.items.length > 0;
      const originalStatus = payload.items[0]?.status;
      if (damaged) payload.items[0].status = selected === 'failed' ? 'excluded' : 'failed';
      deliveries.push({ path, phase: captured, damaged, originalStatus,
        deliveredStatus: payload.items[0]?.status, total: payload.total, rows: payload.items.length });
      if (captured === 'hold-mismatch' && selected === 'failed') {
        held = true; await capturedGate;
      }
      await route.fulfill(damaged ? { response, json: payload } : { response });
    });
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(value => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${value * 100}%`;
    }, { once: true }), scale);
    await page.addInitScript(() => {
      const originalFetch = window.fetch;
      window.__aiOutcomeReads = [];
      window.fetch = function (input, options) {
        if (window.__observeAIOutcomeReads) {
          const url = new URL(typeof input === 'string' ? input : input.url, window.location.href);
          const record = { path: url.pathname + url.search, aborted: false };
          window.__aiOutcomeReads.push(record);
          const signal = options?.signal || input.signal;
          signal?.addEventListener('abort', () => { record.aborted = true; }, { once: true });
        }
        return originalFetch.call(this, input, options);
      };
    });
    await page.goto(`/#ai?run=${runId}`);
    const history = page.getByRole('region', { name: 'Run history and inspection', exact: true });
    const inspection = history.getByRole('region', { name: `Inspect run ${runId}`, exact: true });
    const rows = inspection.locator('.ai-history-items li');
    const outcome = inspection.getByLabel('Item outcome');
    const alert = inspection.getByRole('alert');
    const command = inspection.getByRole('button', { name: 'Retry this run’s failed jobs (120)', exact: true });
    const refresh = history.getByRole('button', { name: 'Refresh history', exact: true });
    const settled = async () => { await expect(refresh).toBeEnabled(); await expect(inspection.getByRole('status', { name: /^(Loading run|Refreshing run)/ })).toHaveCount(0); };
    const key = async name => { await history.getByRole('button', { name, exact: true }).focus(); await page.keyboard.press('Enter'); };
    const exactRows = async expected => {
      await expect(rows).toHaveCount(expected.items.length);
      await expect(rows.locator('strong')).toHaveText(expected.items.map(item => `Job ${item.job_id}`));
      await expect(rows.locator('span')).toHaveText(expected.items.map(item => `${item.status} · ${item.attempt_count} attempts`));
    };
    const retry = async (expected, path) => {
      delivery = 'valid-retry'; const count = calls.length;
      await key('Retry run items'); await exactRows(expected); await settled();
      await expect(alert).toHaveCount(0);
      expect(calls.slice(count)).toEqual([{ path, method: 'GET', phase: 'valid-retry' }]);
      await expect(command).toBeEnabled();
    };

    await expect(alert).toContainText('Run items are unavailable. Run items response is unavailable.');
    await settled(); await expect(rows).toHaveCount(0); await expect(command).toBeEnabled();
    await expect(inspection.getByText(/120 failed items\./)).toHaveCount(0);
    await expect(inspection.getByText('No items match this outcome.', { exact: true })).toHaveCount(0);
    await expect(inspection.getByRole('heading', { name: `Run details: ${runId}`, exact: true })).toBeFocused();
    await retry(first, itemPath(1, 'failed'));

    delivery = 'next-mismatch'; await key('Next items');
    await expect(alert).toContainText('previous failed items remain visible'); await settled();
    await exactRows(first); await expect(inspection.getByText('Page 1 of 3', { exact: true })).toBeVisible();
    await expect(inspection.getByRole('button', { name: 'Next items' })).toBeDisabled();
    await retry(second, itemPath(2, 'failed'));
    await expect(inspection.getByText('Page 2 of 3', { exact: true })).toBeVisible();

    delivery = 'refresh-mismatch'; await key('Refresh history');
    await expect(alert).toContainText('previous failed items remain visible'); await settled();
    await exactRows(second); await expect(command).toBeEnabled();
    await expect(alert.getByRole('button', { name: 'Copy diagnostic ID' })).toHaveCount(0);
    await expectWholeWords(alert, 5);
    const geometry = await alert.evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth,
      font: getComputedStyle(element).fontSize,
      main: [document.querySelector('main').clientWidth, document.querySelector('main').scrollWidth] }));
    expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
    expect(geometry.main[1]).toBeLessThanOrEqual(geometry.main[0] + 1);
    expect(geometry.font).toBe(`${16 * scale}px`);
    if (width === 320 && scale === 2) await alert.screenshot({ path: info.outputPath('outcome-error.png') });
    await retry(second, itemPath(2, 'failed'));

    delivery = 'excluded-mismatch'; await outcome.selectOption('excluded');
    await expect(alert).toContainText('Run items are unavailable'); await settled();
    await expect(rows).toHaveCount(0); await expect(command).toBeEnabled();
    await expect(inspection.getByText(/3 excluded items\./)).toHaveCount(0);
    await retry(excluded, itemPath(1, 'excluded'));
    await expect(inspection.getByText(/3 excluded items\./)).toBeVisible();

    delivery = 'valid'; await outcome.focus(); await page.keyboard.press('r'); await page.keyboard.press('Enter');
    await expect(outcome).toHaveValue('running');
    await expect(inspection.getByText('No items match this outcome.', { exact: true })).toBeVisible();
    await expect(rows).toHaveCount(0); await settled();
    await outcome.selectOption('all'); await expect(rows).toHaveCount(50); await settled();
    expect(calls.at(-1).path).toBe(itemPath(1, 'all'));
    await key('Next items'); await expect(inspection.getByText('Page 2 of 3', { exact: true })).toBeVisible(); await settled();
    await key('Next items'); await exactRows(lastAll); await settled();
    await expect(inspection.getByText('Page 3 of 3', { exact: true })).toBeVisible();
    await expect(alert).toHaveCount(0);

    gate = new Promise(resolve => { release = resolve; }); delivery = 'hold-mismatch';
    await page.evaluate(() => { window.__observeAIOutcomeReads = true; });
    await outcome.focus();
    try {
      await outcome.selectOption('failed'); await expect.poll(() => held).toBe(true);
      await expect(inspection.getByRole('status', { name: 'Loading run items…', exact: true })).toBeVisible();
      delivery = 'new-excluded'; await outcome.selectOption('excluded');
      await exactRows(excluded); await settled(); await expect(outcome).toBeFocused();
      await expect.poll(() => page.evaluate(path => window.__aiOutcomeReads.find(read => read.path === path),
        itemPath(1, 'failed'))).toEqual({ path: itemPath(1, 'failed'), aborted: true });
    } finally { release(); }
    const cancelledRequest = await page.evaluate(path => window.__aiOutcomeReads.find(read => read.path === path), itemPath(1, 'failed'));
    await routes.remove();
    await exactRows(excluded); await expect(alert).toHaveCount(0); await expect(outcome).toHaveValue('excluded');
    // Re-register a plain actual relay for saved navigation after draining the held owner.
    await routes.route(/^https?:\/\/[^/]+\/api\//, async (route, req) => {
      const url = new URL(req.url()), path = url.pathname + url.search;
      calls.push({ path, method: req.method(), phase: 'navigation' });
      if (req.method() !== 'GET' && !(req.method() === 'POST' && url.pathname === '/api/ai/pending/preview')) {
        commands.push(path); await route.abort(); return;
      }
      const response = await route.fetch({ url: `${api}${path}`, maxRetries: 0 });
      expect(response.status()).toBe(200); await route.fulfill({ response });
    });
    await inspection.getByRole('link', { name: 'Close run details', exact: true }).click();
    await expect(inspection).toHaveCount(0);
    await history.getByRole('link', { name: runId, exact: true }).click();
    await exactRows(excluded); await settled(); await expect(outcome).toHaveValue('excluded');
    await expect(inspection.getByRole('heading', { name: `Run details: ${runId}`, exact: true })).toBeFocused();
    await expect(inspection.locator('code').filter({ hasText: runId })).toHaveText(runId);
    await page.reload(); await exactRows(first); await settled(); await expect(outcome).toHaveValue('failed');
    expect(new URL(page.url()).hash).toBe(`#ai?run=${runId}`);
    await routes.remove();
    const after = await get('/api/test/ai-history-response-state');
    expect(after).toEqual(before); expect(Object.keys(before)).toHaveLength(44);
    expect(await get(`/api/ai/runs/${runId}`)).toEqual(saved);
    expect(commands).toEqual([]); expect(errors).toEqual([]);
    expect(new Set(deliveries.filter(row => row.damaged).map(row => row.phase))).toEqual(new Set([
      'initial-mismatch', 'next-mismatch', 'refresh-mismatch', 'excluded-mismatch', 'hold-mismatch',
    ]));
    console.log(JSON.stringify({ owner: info.project.name, width, scale, before, after, calls, deliveries,
      commands, errors, geometry, cancelledRequest, actualMembership: { all: 124, failed: 120, excluded: 3, completed: 1 }, obsoleteScopePreserved: true }));
  });
}
