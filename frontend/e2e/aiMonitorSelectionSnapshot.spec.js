import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import { mkdir, writeFile } from 'node:fs/promises';
import { expectWholeWords } from './textGeometryAssertions';

const api = process.env.AI_MONITOR_SNAPSHOT_API;
const evidence = process.env.AI_MONITOR_SNAPSHOT_EVIDENCE;
const moving = 'monitor-moving', previous = 'monitor-previous';
const persisted = { filters: { source_sites: ['jobsdb'], source_classification_ids: [],
  source_subclassification_ids: [], posted_date_from: '', posted_date_to: '' }, limit: 50 };

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`actual concurrent Monitor completion stays current and recovers at ${width}/${scale * 100}%`, async ({ page, request, routes }, info) => {
    test.skip(!api, 'Requires explicitly owned PostgreSQL Monitor transition API.');
    const get = async path => {
      const response = await request.get(`${api}${path}`); expect(response.status()).toBe(200); return response.json();
    };
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(({ scale, persisted }) => {
      localStorage.setItem('ai-enrichment-filtered-run:v1', JSON.stringify(persisted));
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = `${scale * 100}%`;
      }, { once: true });
    }, { scale, persisted });
    let mode = 'actual', release, gate;
    const calls = [], commands = [], errors = [], delivered = [], states = [];
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async (route, req) => {
      const url = new URL(req.url()), path = url.pathname + url.search;
      const delivery = mode; calls.push({ path, method: req.method(), delivery });
      if (req.method() !== 'GET' && !(req.method() === 'POST' && url.pathname === '/api/ai/pending/preview')) {
        commands.push(path); await route.fulfill({ status: 405, json: { detail: 'Read-only Monitor check' } }); return;
      }
      const response = await route.fetch({ url: `${api}${path}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      if (url.searchParams.get('monitor') === 'true') {
        const payload = await response.json();
        delivered.push({ delivery, payload });
        expect(payload.runs.map(run => run.id)).toEqual([moving, previous]);
        expect(new Set(payload.runs.map(run => run.id)).size).toBe(2);
        if (delivery === 'held-failure') await gate;
        if (delivery.includes('failure')) {
          await route.fulfill({ status: 503, json: { detail: 'Controlled Monitor delivery failure' } }); return;
        }
      }
      await route.fulfill({ response });
    });
    const status = page.getByLabel('Run monitor read status', { exact: true });
    const refresh = page.locator('.ai-console-refresh');
    const cards = page.getByTestId('run-monitor-card');
    const inspection = page.getByRole('region', { name: `Inspect run ${moving}`, exact: true });
    async function settled() {
      await expect(refresh).toHaveAttribute('aria-busy', 'false');
      await expect(status).toContainText('Current');
      expect(await cards.locator('.ai-run-id').allTextContents()).toEqual([moving, previous]);
    }
    async function record(phase) {
      const bounds = await page.locator('main').evaluate(main => ({
        client: main.clientWidth, scroll: main.scrollWidth, document: document.documentElement.scrollWidth, viewport: innerWidth,
      }));
      expect(bounds.scroll).toBeLessThanOrEqual(bounds.client + 1);
      expect(bounds.document).toBeLessThanOrEqual(width);
      states.push({ phase, bounds, ids: await cards.locator('.ai-run-id').allTextContents(), status: await status.textContent() });
    }
    await get('/api/test/monitor-arm');
    const before = await get('/api/test/monitor-state');
    expect(before.moving.status).toBe('running');
    try {
      await page.goto(`/#ai?run=${moving}`); await settled();
      await expect(inspection.getByRole('heading', { name: `Run details: ${moving}`, exact: true })).toBeVisible();
      const afterTransition = await get('/api/test/monitor-state');
      expect(afterTransition.commits).toEqual([{ id: moving, status: 'completed', after_reader_statement: true }]);
      expect(afterTransition.moving).toEqual({ id: moving, status: 'completed', completed_at: '2026-10-10T12:00:00' });
      expect(Object.keys(before.tables)).toHaveLength(44);
      for (const table of Object.keys(before.tables).filter(table => table !== 'enrichment_runs')) {
        expect(afterTransition.tables[table]).toEqual(before.tables[table]);
      }
      expect(afterTransition.tables.enrichment_runs.rows).toBe(before.tables.enrichment_runs.rows);
      expect(afterTransition.tables.enrichment_runs.sha256).not.toBe(before.tables.enrichment_runs.sha256);
      expect(delivered.some(item => item.payload.runs[0].status === 'running')).toBe(true);
      await refresh.focus(); await page.keyboard.press('Enter'); await settled();
      await expect(cards.filter({ hasText: moving }).locator('.ai-run-status-badge')).toHaveText('completed');
      expect(delivered.at(-1).payload.runs[0].status).toBe('completed');
      await record('completed-current');
      gate = new Promise(resolve => { release = resolve; }); mode = 'held-failure';
      await refresh.focus(); await page.keyboard.press('Enter');
      await expect(status).toContainText('Refreshing'); await record('retained-pending');
      release(); await expect(status).toContainText('Stale');
      await expect(refresh).toHaveAttribute('aria-busy', 'false');
      await expect(page.getByRole('button', { name: 'Retry AI console', exact: true })).toBeFocused();
      await expectWholeWords(page.getByRole('alert').filter({ hasText: 'Controlled Monitor delivery failure' }), 5);
      await record('retained-failure');
      mode = 'actual'; await page.keyboard.press('Enter'); await settled();
      await expect(inspection).toBeVisible();
      expect(new URL(page.url()).hash).toBe(`#ai?run=${moving}`);
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('ai-enrichment-filtered-run:v1')))).toEqual(persisted);
      await page.reload(); await settled();
      await expect(inspection).toBeVisible(); await record('reloaded');
      await routes.remove();
      const after = await get('/api/test/monitor-state');
      expect(after).toEqual(afterTransition);
      expect(commands).toEqual([]); expect(errors).toEqual([]);
      if (evidence) {
        await mkdir(evidence, { recursive: true });
        const stem = `${info.project.name}-${width}-${scale}`;
        await writeFile(`${evidence}/${stem}.json`, JSON.stringify({ before, afterTransition, after, delivered, calls, states, commands, errors }, null, 2) + '\n');
        if (width === 320 && scale === 2) await page.screenshot({ path: `${evidence}/${stem}.png` });
      }
    } finally { release?.(); }
  });
}
