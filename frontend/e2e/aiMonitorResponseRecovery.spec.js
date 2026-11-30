import { expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { test } from './routeLifecycle';
import { expectWholeWords } from './textGeometryAssertions';

const api = process.env.AI_MONITOR_RESPONSE_API;
const research = process.env.AI_MONITOR_RESPONSE_RESEARCH;
const runId = 'owned-paged-run';
const persisted = { filters: { source_sites: ['jobsdb'], source_classification_ids: [],
  source_subclassification_ids: [], posted_date_from: '', posted_date_to: '' }, limit: 50 };

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Damaged AI monitor records recover with independent history at ${width}/${scale * 100}%`, async ({ page, request, routes }, info) => {
    test.skip(!api, 'Requires fresh owned PostgreSQL AI monitor API');
    const get = async path => {
      const response = await request.get(`${api}${path}`); expect(response.status()).toBe(200); return response.json();
    };
    const before = await get('/api/test/ai-monitor-response-state');
    const original = await get('/api/ai/runs?monitor=true');
    expect(original.runs).toHaveLength(2);
    const calls = [], commands = [], errors = [], states = [];
    let damage = null;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const req = route.request(), url = new URL(req.url()), path = url.pathname + url.search;
      calls.push({ path, method: req.method(), body: req.postDataJSON() });
      if (req.method() !== 'GET' && !(req.method() === 'POST' && url.pathname === '/api/ai/pending/preview')) {
        commands.push(path); await route.abort(); return;
      }
      const response = await route.fetch({ url: `${api}${path}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      if (url.searchParams.get('monitor') !== 'true' || !damage) { await route.fulfill({ response }); return; }
      const payload = await response.json();
      const run = payload.runs.find(row => row.id === runId);
      if (damage === 'null-row' || damage === 'initial') payload.runs.push(null);
      if (damage === 'count') run.total_items = null;
      if (damage === 'status') run.status = 'waiting';
      if (damage === 'duplicate') payload.runs[1].id = payload.runs[0].id;
      if (damage === 'title') run.last_failed_job_title = { title: 'unusable' };
      if (damage === 'gate') run.pending_gate_crawl_job_status = {};
      if (damage === 'exclusions') run.excluded_details = [null];
      if (damage === 'progress') run.pending_gate_progress = { settled_items: '0' };
      if (damage === 'empty') payload.runs = [];
      await route.fulfill({ response, json: payload });
    });
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(({ persisted, scale }) => {
      localStorage.setItem('ai-enrichment-filtered-run:v1', JSON.stringify(persisted));
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = `${scale * 100}%`;
      }, { once: true });
    }, { persisted, scale });
    await page.goto(`/#ai?run=${runId}`);
    const refresh = page.locator('.ai-console-refresh');
    const status = page.getByLabel('Run monitor read status', { exact: true });
    const cards = page.getByTestId('run-monitor-card');
    const inspection = page.getByRole('region', { name: `Inspect run ${runId}`, exact: true });
    const historyRetry = inspection.getByRole('button', { name: 'Retry this run’s failed jobs (120)', exact: true });
    const monitorRetry = page.getByRole('button', { name: 'Retry failed jobs (120)', exact: true });
    const launch = page.getByRole('button', { name: /^Run \d+ filtered jobs$/ });
    const keyRefresh = async () => { await refresh.focus(); await page.keyboard.press('Enter'); };
    const settled = async () => { await expect(refresh).toHaveAttribute('aria-busy', 'false'); };
    await expect(status).toContainText('Current'); await settled();
    await expect(inspection.locator('.ai-history-items li')).toHaveCount(50);
    await expect(historyRetry).toBeEnabled(); await expect(monitorRetry).toBeEnabled();
    await expect(launch).toBeEnabled();
    const acceptedCards = await cards.allTextContents();
    const acceptedItems = await inspection.locator('.ai-history-items').innerText();
    const stored = await page.evaluate(() => localStorage.getItem('ai-enrichment-filtered-run:v1'));
    let geometry;
    for (const bad of ['null-row', 'count', 'status', 'duplicate', 'title', 'gate', 'exclusions', 'progress']) {
      const lastUpdate = await status.locator('small').innerText();
      const selectedReads = calls.filter(call => call.path.startsWith(`/api/ai/runs/${runId}`)).length;
      damage = bad; await keyRefresh();
      const alert = page.getByRole('alert').filter({ hasText: 'Run monitor response is unavailable' });
      await expect(alert).toBeVisible(); await settled();
      await expect(status).toContainText('Stale');
      await expect(status.locator('small')).toContainText(lastUpdate.trim());
      expect(await cards.allTextContents()).toEqual(acceptedCards);
      expect(await inspection.locator('.ai-history-items').innerText()).toBe(acceptedItems);
      await expect(page.getByLabel('AI overview read status', { exact: true })).toContainText('Current');
      await expect(monitorRetry).toBeDisabled(); await expect(launch).toBeDisabled();
      await expect(historyRetry).toBeEnabled(); await expect(refresh).toBeFocused();
      await expectWholeWords(alert, 5);
      geometry = await alert.evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth,
        font: getComputedStyle(element).fontSize,
        main: [document.querySelector('main').clientWidth, document.querySelector('main').scrollWidth] }));
      expect(geometry.font).toBe(`${14 * scale}px`);
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
      expect(geometry.main[1]).toBeLessThanOrEqual(geometry.main[0] + 1);
      states.push({ damage: bad, lastUpdate, geometry });
      if (research && bad === 'exclusions' && width === 320 && scale === 2) {
        await mkdir(`${research}/screenshots`, { recursive: true }); await alert.scrollIntoViewIfNeeded();
        await alert.screenshot({ path: `${research}/screenshots/${info.project.name}-monitor-error.png` });
      }
      const start = calls.length; damage = null; await keyRefresh();
      await expect(alert).toHaveCount(0); await settled();
      await expect(status).toContainText('Current'); await expect(monitorRetry).toBeEnabled();
      await expect(launch).toBeEnabled(); await expect(historyRetry).toBeEnabled();
      expect(calls.slice(start).map(call => call.path).sort()).toEqual([
        '/api/ai/overview?include_excluded_job_ids=false',
        '/api/ai/runs?monitor=true&include_excluded_job_ids=false',
      ]);
      expect(calls.filter(call => call.path.startsWith(`/api/ai/runs/${runId}`))).toHaveLength(selectedReads);
      expect(await page.evaluate(() => localStorage.getItem('ai-enrichment-filtered-run:v1'))).toBe(stored);
      expect(new URL(page.url()).hash).toBe(`#ai?run=${runId}`);
    }
    damage = 'empty'; await keyRefresh(); await settled();
    await expect(status).toContainText('Current');
    await expect(page.getByText('No persisted run available in this monitor slot.', { exact: true })).toHaveCount(2);
    await expect(historyRetry).toBeEnabled();
    damage = 'initial'; await page.reload();
    await expect(status).toContainText('Unavailable'); await settled();
    await expect(page.getByText('Run data is unavailable. Retry the AI console read.', { exact: true })).toHaveCount(2);
    await expect(launch).toBeDisabled(); await expect(historyRetry).toBeEnabled();
    damage = null; await keyRefresh(); await settled();
    await expect(status).toContainText('Current'); await expect(monitorRetry).toBeEnabled();
    expect(await cards.allTextContents()).toEqual(acceptedCards);
    await inspection.getByRole('link', { name: 'Close run details', exact: true }).click();
    await expect(inspection).toHaveCount(0);
    await cards.filter({ hasText: runId }).getByRole('link', { name: 'Inspect run outcomes', exact: true }).click();
    await expect(inspection.locator('.ai-history-items li')).toHaveCount(50);
    await expect(inspection.getByRole('heading', { name: `Run details: ${runId}`, exact: true })).toBeFocused();
    await routes.remove();
    const after = await get('/api/test/ai-monitor-response-state'); expect(after).toEqual(before);
    expect(Object.keys(before)).toHaveLength(44); expect(commands).toEqual([]); expect(errors).toEqual([]);
    expect(await get('/api/ai/runs?monitor=true')).toEqual(original);
    if (research) await writeFile(`${research}/monitor-native-${info.project.name}-${width}-${scale}.json`,
      JSON.stringify({ before, after, calls, commands, errors, geometry, states, stored }, null, 2) + '\n');
  });
}
