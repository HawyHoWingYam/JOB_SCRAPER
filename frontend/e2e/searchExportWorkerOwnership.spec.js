import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setSettingsTextSize } from './settingsReflowAssertions';

const api = process.env.VITE_PROXY_TARGET;
const research = process.env.SEARCH_OWNERSHIP_RESEARCH;

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`actual search/export worker ownership ${width}/${scale * 100}`, async ({ page, request, routes }, info) => {
    if (!research || !api?.endsWith(':8013')) throw new Error('Use the owned search worker runner');
    const get = async endpoint => {
      const response = await request.get(`${api}${endpoint}`);
      expect(response.ok()).toBe(true);
      return response.json();
    };
    const post = async (endpoint, data = {}) => {
      const response = await request.post(`${api}${endpoint}`, { data });
      expect(response.ok()).toBe(true);
      return response.json();
    };
    const state = () => get('/api/test/search-worker/state');
    const release = () => post('/api/test/search-worker/release');
    const waitFinished = () => expect.poll(async () => (await state()).finished).toBe(true);
    const errors = [], downloads = [], holds = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('download', download => downloads.push(download));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const original = new URL(route.request().url());
      const response = await route.fetch({ url: `${api}${original.pathname}${original.search}`, maxRetries: 0 });
      await route.fulfill({ response });
    });
    await page.setViewportSize({ width, height: 900 });
    await setSettingsTextSize(page, scale);
    const before = await get('/api/test/search-worker/evidence');
    await page.goto('/#jobs?source_site=jobsdb');
    await expect(page.getByRole('article')).toHaveCount(3);
    const input = page.getByPlaceholder('Search Job Description...');
    const newSearch = page.getByRole('button', { name: 'New search', exact: true });

    const checkHold = async heldPath => {
      await expect.poll(async () => (await state()).entered).toBe(true);
      const during = await state();
      const ping = await get('/api/test/search-worker/ping');
      expect(during.expired).toBe(false);
      expect(during.released).toBe(false);
      expect(during.finished).toBe(false);
      expect(during.sql_thread).not.toBe(ping.thread);
      expect(during.loop_thread).toBe(ping.thread);
      const independent = await get('/api/jobs?limit=2');
      expect(independent).toHaveLength(2);
      holds.push({ path: heldPath, during, ping, independentCount: independent.length });
    };

    // Current UI stays usable while the actual old search SQL is held.
    await input.fill('Python');
    await post('/api/test/search-worker/hold', { path: '/api/jobs/search' });
    try {
      await newSearch.click();
      await checkHold('/api/jobs/search');
      await expect(page.getByRole('article')).toHaveCount(3);
      await expect(page.getByRole('button', { name: 'Export 3 results', exact: true })).toBeDisabled();
      await page.evaluate(() => { window.location.hash = '#jobs?source_site=manual'; });
      await expect(page.getByRole('status', { name: 'Empty job results', exact: true })).toBeVisible();
    } finally {
      await release();
      await waitFinished();
    }
    await expect(page.getByRole('article')).toHaveCount(0);
    await expect(page).toHaveURL(/source_site=manual/);
    await page.evaluate(() => { window.location.hash = '#jobs?source_site=jobsdb'; });
    await expect(page.getByRole('article')).toHaveCount(3);
    await input.fill('Python');
    await newSearch.click();
    await expect(page.getByRole('article')).toHaveCount(2);

    // New committed results cancel the old export; its completed SQL is silent.
    await post('/api/test/search-worker/hold', { path: '/api/jobs/search/export' });
    try {
      await page.getByRole('button', { name: 'Export 2 results', exact: true }).click();
      await checkHold('/api/jobs/search/export');
      await expect(page.getByRole('status', { name: 'CSV export', exact: true })).toHaveText('Preparing CSV…');
      await input.fill('Rust');
      await newSearch.click();
      await expect(page.getByRole('article')).toHaveCount(1);
      await expect(page.getByRole('article')).toContainText('Worker Role 1');
    } finally {
      await release();
      await waitFinished();
    }
    // Draining actual relay callbacks establishes that obsolete delivery ended.
    await routes.remove();
    expect(downloads).toHaveLength(0);

    // Reinstall the drained relay for current download and internal reads.
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const original = new URL(route.request().url());
      const response = await route.fetch({ url: `${api}${original.pathname}${original.search}`, maxRetries: 0 });
      await route.fulfill({ response });
    });
    const downloadReady = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export 1 results', exact: true }).click();
    const download = await downloadReady;
    const csv = await readFile(await download.path(), 'utf8');
    expect(download.suggestedFilename()).toBe('job-search-export.csv');
    expect(csv).toContain('Worker Role 1');
    expect(csv).toContain('Worker Company 中文');
    expect(csv).toContain('"Saved Company 中文,\n""quoted"""');
    expect(csv).toContain('Rust response');
    await expect(page.getByRole('status', { name: 'CSV export', exact: true })).toHaveText('CSV prepared: 1 rows; download requested.');
    expect(downloads).toHaveLength(1);
    await page.reload();
    await expect(page.getByRole('article')).toHaveCount(1);
    await expect(page.getByRole('article')).toContainText('Worker Role 1');

    for (const heldPath of ['/api/internal/jobs/search', '/api/internal/jobs/search/export']) {
      await post('/api/test/search-worker/hold', { path: heldPath });
      try {
        await page.evaluate(heldPath => {
          window.ownedInternalRead = fetch(heldPath, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ scope: { layers: [] }, retrieval_mode: 'lexical', include_facets: false }),
          }).then(async response => ({ status: response.status, text: await response.text(), count: response.headers.get('x-export-row-count') }));
        }, heldPath);
        await checkHold(heldPath);
        await expect(page.getByRole('article')).toContainText('Worker Role 1');
      } finally {
        await release();
        await waitFinished();
      }
      const response = await page.evaluate(() => window.ownedInternalRead);
      expect(response.status).toBe(200);
      if (heldPath.endsWith('export')) expect(response.count).toBe('3');
      else expect(JSON.parse(response.text).total).toBe(3);
    }
    await routes.remove();
    const after = await get('/api/test/search-worker/evidence');
    expect(after.snapshot).toEqual(before.snapshot);
    const exports = after.requests.slice(before.requests.length).filter(row => row.path === '/api/jobs/search/export');
    expect(exports).toHaveLength(2);
    expect(exports.map(row => row.body.scope.layers.at(-1).text_expression)).toEqual(['Python', 'Rust']);
    expect(exports.every(row => row.method === 'POST' && row.body.retrieval_mode === 'lexical')).toBe(true);
    expect(errors).toEqual([]);
    const bounds = await page.locator('.app-main').evaluate(main => ({ client: main.clientWidth, scroll: main.scrollWidth }));
    expect(bounds.scroll).toBeLessThanOrEqual(bounds.client + 1);
    const key = `search-${info.project.name}-${width}-${scale * 100}`;
    await writeFile(path.join(research, `${key}.json`), JSON.stringify({ holds, exports, errors, bounds,
      downloads: downloads.length, unchangedTables: Object.keys(before.snapshot).length }, null, 2));
    await page.screenshot({ path: path.join(research, `${key}.png`), fullPage: true });
  });
}
