import { expect } from '@playwright/test';
import { writeFile, mkdir } from 'node:fs/promises';
import { test } from './routeLifecycle';
import { expectWholeWords } from './textGeometryAssertions';

const api = process.env.AI_HISTORY_RESPONSE_API;
const research = process.env.AI_HISTORY_RESPONSE_RESEARCH;
const runId = 'owned-paged-run';

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Damaged AI history records recover without losing context at ${width}/${scale * 100}%`, async ({ page, request, routes }, info) => {
    test.skip(!api, 'Requires fresh owned PostgreSQL AI history API');
    const get = async path => {
      const response = await request.get(`${api}${path}`); expect(response.status()).toBe(200); return response.json();
    };
    expect((await get('/health')).service).toBe('ai-run-item-smoke-api');
    const before = await get('/api/test/ai-history-response-state');
    const original = await get(`/api/ai/runs/${runId}?include_job_ids=false`);
    const calls = [], commands = [], errors = [];
    let damage = null;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const req = route.request(), url = new URL(req.url());
      const path = url.pathname + url.search; calls.push(path);
      if (req.method() !== 'GET' && !(req.method() === 'POST' && url.pathname === '/api/ai/pending/preview')) {
        commands.push(path); await route.abort(); return;
      }
      const response = await route.fetch({ url: `${api}${path}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      const payload = await response.json();
      const owner = url.pathname === '/api/ai/runs' && url.searchParams.get('limit') === '20' ? 'history'
        : url.pathname === `/api/ai/runs/${runId}` ? 'details'
          : url.pathname === `/api/ai/runs/${runId}/items` ? 'items' : null;
      if (owner === 'history' && damage === 'history') payload.runs[0] = null;
      if (owner === 'history' && damage === 'duplicate-history') payload.runs[1].id = payload.runs[0].id;
      if (owner === 'details' && damage === 'details') payload.cancelled_items = null;
      if (owner === 'details' && damage === 'gate') payload.pending_gate_reason = { reason: 'wrong shape' };
      if (owner === 'items' && damage === 'items') payload.items[0] = null;
      if (owner === 'items' && damage === 'duplicate-items') payload.items[1].id = payload.items[0].id;
      if (owner && damage) await route.fulfill({ response, json: payload });
      else await route.fulfill({ response });
    });
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(value => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${value * 100}%`;
    }, { once: true }), scale);
    await page.goto(`/#ai?run=${runId}`);
    const history = page.getByRole('region', { name: 'Run history and inspection', exact: true });
    const inspection = history.getByRole('region', { name: `Inspect run ${runId}`, exact: true });
    const rows = inspection.locator('.ai-history-items li');
    const command = inspection.getByRole('button', { name: 'Retry this run’s failed jobs (120)', exact: true });
    const refresh = history.getByRole('button', { name: 'Refresh history', exact: true });
    const settled = async () => { await expect(refresh).toBeEnabled(); await expect(inspection.getByRole('status', { name: /^(Loading run|Refreshing run)/ })).toHaveCount(0); };
    const key = async name => { await history.getByRole('button', { name, exact: true }).focus(); await page.keyboard.press('Enter'); };
    await expect(rows).toHaveCount(50); await settled(); await expect(command).toBeEnabled();
    const first = await rows.locator('strong').allTextContents();
    const originalHistory = await history.locator('.ai-history-list').innerText();
    for (const bad of ['history', 'duplicate-history', 'details', 'gate']) {
      damage = bad; await key('Refresh history');
      const isHistory = bad.includes('history');
      const alert = history.getByRole('alert').filter({ hasText: isHistory ? 'Run history response is unavailable' : 'Run details response is unavailable' });
      await expect(alert).toBeVisible(); await settled();
      await expect(history.getByRole('alert')).toHaveCount(1);
      expect(await history.locator('.ai-history-list').innerText()).toBe(originalHistory);
      expect(await rows.locator('strong').allTextContents()).toEqual(first);
      await expect(inspection.getByText(/124 selected/)).toContainText('0 cancelled');
      if (isHistory) await expect(command).toBeEnabled(); else await expect(command).toBeDisabled();
      await expect(alert.getByRole('button', { name: 'Copy diagnostic ID' })).toHaveCount(0);
      await expectWholeWords(alert, 5);
      const historyReads = calls.filter(path => path.startsWith('/api/ai/runs?limit=')).length;
      damage = null; await key(isHistory ? 'Refresh history' : 'Retry run details');
      await settled(); await expect(history.getByRole('alert')).toHaveCount(0); await expect(command).toBeEnabled();
      if (!isHistory) expect(calls.filter(path => path.startsWith('/api/ai/runs?limit='))).toHaveLength(historyReads);
    }

    damage = 'items'; await inspection.getByRole('button', { name: 'Next items', exact: true }).click();
    const itemAlert = inspection.getByRole('alert'); await expect(itemAlert).toContainText('Run items response is unavailable');
    await settled(); await expect(inspection.getByText('Page 1 of 3', { exact: true })).toBeVisible();
    expect(await rows.locator('strong').allTextContents()).toEqual(first); await expect(command).toBeEnabled();
    await expect(inspection.getByRole('button', { name: 'Next items' })).toBeDisabled();
    const nonItemReads = calls.filter(path => !path.includes('/items')).length;
    damage = null; await key('Retry run items');
    await expect(inspection.getByText('Page 2 of 3', { exact: true })).toBeVisible(); await settled();
    await expect(itemAlert).toHaveCount(0); expect(calls.filter(path => !path.includes('/items'))).toHaveLength(nonItemReads);
    expect(calls.at(-1)).toBe(`/api/ai/runs/${runId}/items?page=2&page_size=50&status=failed`);
    const second = await rows.locator('strong').allTextContents(); expect(second.some(id => first.includes(id))).toBe(false);
    damage = 'duplicate-items'; await key('Refresh history');
    await expect(itemAlert).toContainText('previous failed items remain visible'); await settled();
    await expect(inspection.getByText('Page 2 of 3', { exact: true })).toBeVisible();
    expect(await rows.locator('strong').allTextContents()).toEqual(second);
    const geometry = await itemAlert.evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth,
      font: getComputedStyle(element).fontSize, main: [document.querySelector('main').clientWidth, document.querySelector('main').scrollWidth] }));
    expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
    expect(geometry.main[1]).toBeLessThanOrEqual(geometry.main[0] + 1); expect(geometry.font).toBe(`${16 * scale}px`);
    await expectWholeWords(itemAlert, 5);
    if (research && width === 320 && scale === 2) {
      await mkdir(`${research}/screenshots`, { recursive: true }); await itemAlert.scrollIntoViewIfNeeded();
      await itemAlert.screenshot({ path: `${research}/screenshots/${info.project.name}-items-error.png` });
    }
    damage = null; await key('Retry run items'); await expect(itemAlert).toHaveCount(0); await settled();
    expect(await rows.locator('strong').allTextContents()).toEqual(second);
    await inspection.getByLabel('Item outcome').selectOption('running');
    await expect(inspection.getByText('No items match this outcome.', { exact: true })).toBeVisible();
    await inspection.getByRole('link', { name: 'Close run details', exact: true }).click();
    await expect(inspection).toHaveCount(0);
    await history.getByRole('link', { name: runId, exact: true }).click();
    await expect(inspection.getByText('No items match this outcome.', { exact: true })).toBeVisible();
    await expect(inspection.getByLabel('Item outcome')).toHaveValue('running');
    await expect(inspection.getByRole('heading', { name: `Run details: ${runId}`, exact: true })).toBeFocused();
    await page.reload(); await expect(rows).toHaveCount(50); await settled();
    await expect(command).toBeEnabled(); expect(new URL(page.url()).hash).toBe(`#ai?run=${runId}`);
    await routes.remove();
    const after = await get('/api/test/ai-history-response-state'); expect(after).toEqual(before);
    expect(Object.keys(before)).toHaveLength(44); expect(commands).toEqual([]); expect(errors).toEqual([]);
    expect(await get(`/api/ai/runs/${runId}?include_job_ids=false`)).toEqual(original);
    if (research) await writeFile(`${research}/native-${info.project.name}-${width}-${scale}.json`,
      JSON.stringify({ before, after, calls, commands, errors, geometry }, null, 2) + '\n');
  });
}
