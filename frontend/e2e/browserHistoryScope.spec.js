import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { test } from './routeLifecycle';

const api = process.env.BROWSER_HISTORY_API;
const key = 'job-browser-search-history:v1';
const evidenceDir = process.env.NAMED_STORAGE_LEGACY_EVIDENCE_DIR || '/tmp';
for (const { width, scale } of [{ width: 1366, scale: 1 }, { width: 320, scale: 2 }]) {
  test(`actual restored history retains all criteria and retry at ${width}px ${scale * 100}%`, async ({ page, routes }, info) => {
    test.skip(!api, 'Requires explicit owned evidence API');
    expect((await (await page.request.get(`${api}/health`)).json()).service).toBe('job-detail-evidence-smoke-api');
    const state = async () => (await page.request.get(`${api}/api/test/evidence-state`)).json();
    const before = await state();
    const reads = [], commands = [], errors = [];
    let failSearch = false;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET' && !['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(url.pathname)) {
        commands.push(url.pathname); await route.abort(); return;
      }
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      reads.push({ path: url.pathname, body: request.postData() ? request.postDataJSON() : null,
        result: url.pathname === '/api/jobs/search' ? await response.json() : null });
      if (url.pathname === '/api/jobs/search' && failSearch) {
        failSearch = false;
        await route.fulfill({ status: 503, headers: { 'X-Request-ID': 'req-history-scope-native' }, json: { detail: 'Controlled history delivery failure' } });
      } else await route.fulfill({ response });
    });
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(({ key, scale }) => {
      const scope = ids => ({ layers: [
        { client_id: ids[0], text_expression: 'Evidence', structured_filters: { location: 'Hong Kong' } },
        { client_id: ids[1], text_expression: 'Python', structured_filters: {} },
      ] });
      localStorage.setItem(key, JSON.stringify({ version: 1, entries: [
        { scope: scope(['meaning-root', 'meaning-refine']), retrieval_mode: 'semantic', submitted_at: '2026-10-09T03:00:00.000Z' },
        { scope: scope(['latest-root', 'latest-refine']), retrieval_mode: 'lexical', submitted_at: '2026-10-09T02:00:00.000Z' },
        { scope: scope(['old-root', 'old-refine']), retrieval_mode: 'lexical', submitted_at: '2026-10-09T01:00:00.000Z' },
        { scope: { layers: [] }, retrieval_mode: 'lexical', submitted_at: '2026-10-09T00:00:00.000Z' },
      ] }));
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = `${scale * 100}%`;
      }, { once: true });
    }, { key, scale });
    const input = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
    const preview = page.getByRole('region', { name: 'Restored search draft', exact: true });
    const searches = () => reads.filter(read => read.path === '/api/jobs/search');
    const ready = async count => {
      await expect(input).not.toHaveAttribute('readonly', '');
      await expect(page.locator('.job-card')).toHaveCount(count);
      await expect(page.getByRole('status', { name: 'Refreshing filter counts' })).toHaveCount(0);
    };
    await page.goto('/#jobs'); await ready(5);
    await page.getByText('Recent searches', { exact: true }).click();
    await expect(page.locator('.recent-searches-count')).toHaveText('3 saved locally');
    const initialReads = searches().length;
    const hash = new URL(page.url()).hash;
    const session = await page.evaluate(() => sessionStorage.getItem('job-browser-applied-scope:v1'));
    await page.getByRole('button', { name: /Meaning search.*Text: Evidence.*Text: Python/ }).click();
    await expect(preview).toContainText('Layer 2: Text: Python');
    await expect(preview).toContainText('Location: Hong Kong');
    await expect(page.getByRole('button', { name: 'New search', exact: true })).toBeDisabled();
    await page.getByLabel('Search mode', { exact: true }).selectOption('lexical');
    await input.fill('posting');
    await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('manual');
    await page.getByRole('button', { name: 'Last 7 days', exact: true }).click();
    await expect(preview).toContainText('Posted from:');
    await page.getByRole('button', { name: 'Reset filters', exact: true }).click();
    await expect(preview).toContainText('Layer 1: Text: posting');
    await expect(preview).toContainText('Layer 2: Text: Python');
    await expect(page.getByRole('button', { name: 'Narrow current results', exact: true })).toBeDisabled();
    expect(searches()).toHaveLength(initialReads);
    expect(new URL(page.url()).hash).toBe(hash);
    expect(await page.evaluate(() => sessionStorage.getItem('job-browser-applied-scope:v1'))).toBe(session);
    const geometry = await preview.evaluate(region => {
      const main = document.querySelector('#main-content'), rect = region.getBoundingClientRect();
      return { mainWidth: main.clientWidth, mainScroll: main.scrollWidth, previewWidth: rect.width,
        previewScroll: region.scrollWidth, previewClient: region.clientWidth };
    });
    expect(geometry.mainScroll).toBeLessThanOrEqual(geometry.mainWidth + 1);
    expect(geometry.previewScroll).toBeLessThanOrEqual(geometry.previewClient + 1);
    await preview.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${evidenceDir}/browser-history-oct9r-${info.project.name}-${width}.png` });
    failSearch = true;
    await page.getByRole('button', { name: 'New search', exact: true }).focus(); await page.keyboard.press('Enter');
    await expect(page.getByRole('alert', { name: 'Job results read', exact: true })).toContainText('req-history-scope-native');
    const original = searches().at(-1).body.scope;
    expect(original.layers.map(layer => [layer.client_id, layer.text_expression])).toEqual([
      ['meaning-root', 'posting'], ['meaning-refine', 'Python'],
    ]);
    await input.fill('Evidence');
    await page.getByRole('button', { name: 'Retry job results', exact: true }).focus(); await page.keyboard.press('Enter');
    await ready(1);
    await expect(page.getByRole('alert', { name: 'Job results read', exact: true })).toHaveCount(0);
    expect(searches().at(-1).body.scope).toEqual(original);
    await expect(preview).toContainText('Layer 1: Text: Evidence');
    await expect(preview).toContainText('Layer 2: Text: Python');
    const accepted = searches().at(-1).result.applied_scope;
    const download = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export 1 results', exact: true }).click();
    const csv = await readFile(await (await download).path(), 'utf8');
    expect(csv).toContain('evidence-stale,'); expect(csv.trim().split('\n')).toHaveLength(2);
    expect(reads.find(read => read.path === '/api/jobs/search/export').body.scope).toEqual(accepted);
    await page.getByRole('button', { name: 'New search', exact: true }).click(); await ready(1);
    await expect(preview).toHaveCount(0);
    await page.getByRole('group', { name: 'Layer 1', exact: true }).getByRole('button', { name: 'Remove layer' }).click(); await ready(1);
    expect(searches().at(-1).body.scope.layers[0].client_id).toBe('meaning-refine');
    await input.fill('Python'); await page.getByRole('button', { name: 'New search', exact: true }).click(); await ready(1);
    const stored = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).entries, key);
    const singles = stored.filter(entry => entry.retrieval_mode === 'lexical' && entry.scope.layers.length === 1 && entry.scope.layers[0].text_expression === 'Python');
    expect(singles).toHaveLength(1); expect(singles[0].scope.layers[0].client_id).toBe('root');
    const opener = page.getByRole('button', { name: 'View Evidence Stale Role at Evidence Company', exact: true });
    await opener.click(); await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Close job details' }).click(); await expect(opener).toBeFocused();
    await page.getByRole('button', { name: 'Clear all layers', exact: true }).click(); await ready(5);
    const calls = searches().length;
    await page.getByRole('button', { name: /Keyword search.*All jobs/ }).click();
    await expect(preview).toContainText('All jobs');
    await page.getByRole('button', { name: 'Discard draft', exact: true }).focus(); await page.keyboard.press('Enter');
    await expect(input).toBeFocused(); await expect(preview).toHaveCount(0);
    expect(searches()).toHaveLength(calls);
    expect((await state()).snapshot).toEqual(before.snapshot);
    expect((await state()).manual_requests).toEqual(before.manual_requests);
    expect(commands).toEqual([]); expect(errors).toEqual([]);
    console.log(JSON.stringify({ width, scale, geometry, searches: searches().length, singleHistoryEntries: singles.length }));
  });
}
