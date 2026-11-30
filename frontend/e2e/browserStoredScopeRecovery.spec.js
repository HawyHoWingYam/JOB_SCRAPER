import { expect } from '@playwright/test';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { test } from './routeLifecycle';
import { expectWholeWords } from './textGeometryAssertions';

const api = process.env.BROWSER_STORED_SCOPE_API;
const research = process.env.BROWSER_STORED_SCOPE_RESEARCH;
const sessionKey = 'job-browser-applied-scope:v1';
const historyKey = 'job-browser-search-history:v1';
const namedKey = 'job-browser-saved-searches:v1';
const validScope = { layers: [
  { client_id: 'retained-root', text_expression: 'Evidence', structured_filters: {} },
  { client_id: 'retained-refine', text_expression: 'Python', structured_filters: {} },
] };
const badSession = JSON.stringify({ version: 1, retrieval_mode: 'hybrid', scope: { layers: [
  { client_id: 'damaged-root', text_expression: 'Evidence', structured_filters: { source_site: 'unsupported' } },
] } });
const historyRaw = JSON.stringify({ version: 1, entries: [
  { scope: { layers: [null] }, retrieval_mode: 'lexical', submitted_at: '2026-10-10T01:00:00Z' },
  { scope: validScope, retrieval_mode: 'lexical', submitted_at: '2026-10-10T00:00:00Z' },
] });
const namedRaw = JSON.stringify({ version: 1, entries: [{ id: 'retained-name', name: 'Complete review',
  scope: validScope, retrieval_mode: 'lexical', saved_at: '2026-10-10T00:00:00Z',
  date_policy: 'fixed', ordering: 'server_default' }] });

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Stored criteria fail visibly and recover completely at ${width}/${scale * 100}%`, async ({ page, routes }, info) => {
    test.skip(!api, 'Requires a fresh owned PostgreSQL evidence API');
    const get = async path => {
      const response = await page.request.get(`${api}${path}`); expect(response.status()).toBe(200);
      return response.json();
    };
    expect((await get('/health')).service).toBe('job-detail-evidence-smoke-api');
    const before = await get('/api/test/stored-scope-state');
    const reads = [], commands = [], errors = [];
    let failSearch = true;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET' && !['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(url.pathname)) {
        commands.push(url.pathname); await route.abort(); return;
      }
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      const exported = url.pathname === '/api/jobs/search/export';
      const data = exported ? await response.text() : await response.json();
      reads.push({ path: url.pathname, body: request.postData() ? request.postDataJSON() : null,
        data, count: response.headers()['x-export-row-count'] || null });
      if (url.pathname === '/api/jobs/search' && failSearch) {
        await route.fulfill({ status: 503, headers: { 'X-Request-ID': 'stored-criteria-delivery' },
          json: { detail: 'Controlled search delivery failure' } });
      } else await route.fulfill({ response });
    });
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(({ sessionKey, historyKey, namedKey, badSession, historyRaw, namedRaw, scale }) => {
      if (!sessionStorage.getItem('stored-scope-fixture-seeded')) {
        sessionStorage.setItem('stored-scope-fixture-seeded', 'true');
        sessionStorage.setItem(sessionKey, badSession);
        localStorage.setItem(historyKey, historyRaw); localStorage.setItem(namedKey, namedRaw);
      }
      document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${scale * 100}%`; }, { once: true });
    }, { sessionKey, historyKey, namedKey, badSession, historyRaw, namedRaw, scale });
    const input = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
    const notice = page.getByRole('alert', { name: 'Saved search restoration', exact: true });
    const readError = page.getByRole('alert', { name: 'Job results read', exact: true });
    const searches = () => reads.filter(read => read.path === '/api/jobs/search');
    const stored = () => page.evaluate(key => sessionStorage.getItem(key), sessionKey);
    const ready = async count => {
      await expect(input).not.toHaveAttribute('readonly', '');
      await expect(page.locator('.job-card')).toHaveCount(count);
      await expect(page.getByRole('status', { name: 'Refreshing filter counts' })).toHaveCount(0);
      await expect(readError).toHaveCount(0);
    };
    const exportRows = async count => {
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: `Export ${count} results`, exact: true }).click();
      const csv = await readFile(await (await download).path(), 'utf8');
      const exported = reads.filter(read => read.path === '/api/jobs/search/export').at(-1);
      expect(csv).toBe(exported.data); expect(exported.count).toBe(String(count));
      return exported;
    };
    await page.goto('/#jobs');
    await expect(notice).toContainText('have not been applied');
    await expect(readError).toContainText('stored-criteria-delivery');
    expect(searches().at(-1).body.scope).toEqual({ layers: [] });
    expect(searches().at(-1).body.retrieval_mode).toBe('lexical');
    expect(await stored()).toBe(badSession);
    failSearch = false;
    await page.getByRole('button', { name: 'Retry job results', exact: true }).focus(); await page.keyboard.press('Enter');
    await ready(5); await expect(notice).toBeVisible(); expect(await stored()).toBe(badSession);
    const initialExport = await exportRows(5); expect(initialExport.body.scope).toEqual({ layers: [] });
    expect(await stored()).toBe(badSession);
    await expectWholeWords(notice, 5);
    const geometry = await notice.evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth,
      font: getComputedStyle(element).fontSize, main: [document.querySelector('main').scrollWidth, document.querySelector('main').clientWidth] }));
    expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
    expect(geometry.main[0]).toBeLessThanOrEqual(geometry.main[1] + 1); expect(geometry.font).toBe(`${14 * scale}px`);
    if (research && width === 320 && scale === 2) {
      await mkdir(`${research}/screenshots`, { recursive: true }); await notice.scrollIntoViewIfNeeded();
      await notice.screenshot({ path: `${research}/screenshots/${info.project.name}-notice.png` });
    }

    const countBefore = searches().length, hashBefore = new URL(page.url()).hash;
    await page.getByText('Recent searches', { exact: true }).click();
    await expect(page.locator('.recent-searches-count')).toHaveText('1 saved locally');
    await expect(page.locator('.recent-search-item')).toHaveCount(1);
    await page.getByRole('button', { name: /Keyword search.*Text: Evidence.*Text: Python/ }).click();
    const preview = page.getByRole('region', { name: 'Restored search draft', exact: true });
    await expect(preview).toContainText('Layer 2: Text: Python'); await expect(input).toBeFocused();
    const named = page.locator('.saved-searches'); await named.locator('summary').click();
    await named.getByRole('button', { name: /Restore Complete review/ }).click();
    await expect(preview).toContainText('Layer 1: Text: Evidence'); await expect(preview).toContainText('Layer 2: Text: Python');
    expect(searches()).toHaveLength(countBefore); expect(new URL(page.url()).hash).toBe(hashBefore);
    expect(await stored()).toBe(badSession);
    expect(await page.evaluate(key => localStorage.getItem(key), historyKey)).toBe(historyRaw);
    expect(await page.evaluate(key => localStorage.getItem(key), namedKey)).toBe(namedRaw);
    failSearch = true;
    await page.getByRole('button', { name: 'New search', exact: true }).focus(); await page.keyboard.press('Enter');
    await expect(readError).toContainText('stored-criteria-delivery'); await expect(notice).toBeVisible();
    expect(await stored()).toBe(badSession);
    const requested = searches().at(-1).body.scope;
    expect(requested.layers.map(layer => [layer.client_id, layer.text_expression])).toEqual([['retained-root', 'Evidence'], ['retained-refine', 'Python']]);
    await input.fill('Later unapplied Rust'); failSearch = false;
    await page.getByRole('button', { name: 'Retry job results', exact: true }).focus(); await page.keyboard.press('Enter');
    await ready(1); await expect(notice).toHaveCount(0); await expect(input).toHaveValue('Later unapplied Rust');
    expect(searches().at(-1).body.scope).toEqual(requested);
    const accepted = searches().at(-1).data.applied_scope;
    const exported = await exportRows(1); expect(exported.body.scope).toEqual(accepted); expect(exported.data).toContain('evidence-stale,');
    await page.reload(); await ready(1); await expect(notice).toHaveCount(0);
    const session = JSON.parse(await stored());
    expect(searches().at(-1).body.scope).toEqual(session.scope); expect(session.retrieval_mode).toBe('lexical');
    const opener = page.getByRole('button', { name: 'View Evidence Stale Role at Evidence Company', exact: true });
    await opener.click(); await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0); await expect(opener).toBeFocused();
    expect(await page.evaluate(key => localStorage.getItem(key), namedKey)).toBe(namedRaw);

    await page.evaluate(({ key, raw }) => { sessionStorage.setItem(key, raw); window.location.hash = '#jobs?source_site=manual'; }, { key: sessionKey, raw: badSession });
    await ready(1); await expect(notice).toHaveCount(0);
    await expect.poll(() => searches().at(-1).body.scope.layers[0]?.structured_filters.source_site).toBe('manual');
    await expect.poll(async () => JSON.parse(await stored())?.scope.layers[0]?.structured_filters.source_site).toBe('manual');
    expect(searches().at(-1).body.retrieval_mode).toBe('lexical');
    await page.evaluate(({ key, raw }) => { sessionStorage.setItem(key, raw); window.location.hash = '#jobs'; }, { key: sessionKey, raw: badSession });
    await ready(5); await expect(notice).toBeVisible(); expect(await stored()).toBe(badSession);
    await page.getByRole('button', { name: 'New search', exact: true }).click(); await ready(5);
    await expect(notice).toHaveCount(0); expect(await stored()).toBeNull();
    await routes.remove();
    const after = await get('/api/test/stored-scope-state'); expect(after).toEqual(before);
    expect(commands).toEqual([]); expect(errors).toEqual([]);
    if (research) await writeFile(`${research}/native-${info.project.name}-${width}-${scale}.json`, JSON.stringify({ before, after,
      searches: searches().map(read => ({ body: read.body, ids: read.data.jobs.map(job => job.id), total: read.data.total })),
      geometry, commands, errors }, null, 2) + '\n');
  });
}
