import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const api = process.env.EXPORT_NAVIGATION_NATIVE_API;
const evidence = process.env.EXPORT_NAVIGATION_EVIDENCE_DIR;
const sessionKey = 'job-browser-applied-scope:v1';

for (const outcome of ['success', 'failure']) for (const width of [1366, 760, 320]) for (const scale of [100, 200]) {
  test(`export navigation ${outcome} ${width}px ${scale}%`, async ({ page, routes }, info) => {
    test.skip(!api, 'Requires owned PostgreSQL export-navigation harness.');
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 200) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(next => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${16 * next / 100}px`;
    }, { once: true }), scale);
    const reads = [], errors = [], downloads = [], failedExports = [], moduleURLs = [];
    let releaseCSV, releaseModule, markDelivered, holdNext = true, oldPrepared = false;
    const csvGate = new Promise(resolve => { releaseCSV = resolve; });
    const moduleGate = new Promise(resolve => { releaseModule = resolve; });
    const delivered = new Promise(resolve => { markDelivered = resolve; });
    page.on('pageerror', error => errors.push(error.message));
    page.on('download', download => downloads.push(download.suggestedFilename()));
    page.on('requestfailed', request => {
      if (new URL(request.url()).pathname === '/api/jobs/search/export') failedExports.push(request.failure()?.errorText);
    });
    await routes.route(url => url.pathname.endsWith('/src/components/jobs/AddJobPage.jsx') || /\/assets\/AddJobPage-[^/]+\.js$/.test(url.pathname), async route => {
      moduleURLs.push(route.request().url());
      await moduleGate; await route.continue();
    });
    await routes.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), pathname = new URL(request.url()).pathname;
      expect(request.method() === 'GET' || (request.method() === 'POST' && ['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(pathname))).toBe(true);
      const response = await route.fetch({ maxRetries: 0 });
      expect(response.status()).toBe(200);
      const record = { pathname, method: request.method(), body: request.postDataJSON(), status: response.status(),
        result: pathname === '/api/jobs/search' ? await response.json() : null,
        csv: pathname === '/api/jobs/search/export' ? await response.text() : null,
        rowCount: response.headers()['x-export-row-count'] || null };
      reads.push(record);
      if (pathname === '/api/jobs/search/export' && holdNext) {
        holdNext = false; oldPrepared = true;
        await csvGate;
        record.delivered = outcome === 'success' ? 200 : 503;
        if (outcome === 'failure') await route.fulfill({ status: 503, json: { detail: 'Obsolete CSV delivery failure' } });
        else await route.fulfill({ response });
        markDelivered();
      } else await route.fulfill({ response });
    });
    const state = async () => (await (await page.request.get(`${api}/api/test/export-navigation-state`)).json());
    const before = await state(); expect(Object.keys(before.snapshot)).toHaveLength(44);
    try {
      await page.goto('/#jobs');
      await expect(page.getByRole('button', { name: 'Export 28 results', exact: true })).toBeEnabled();
      await expect(page.getByRole('status', { name: 'Refreshing filter counts', exact: true })).toHaveCount(0);
      const session = await page.evaluate(key => sessionStorage.getItem(key), sessionKey);
      await page.getByRole('textbox', { name: 'Search Job Description', exact: true }).fill('Unapplied navigation draft');
      await page.getByRole('button', { name: 'Export 28 results', exact: true }).click();
      await expect.poll(() => oldPrepared).toBe(true);
      await page.locator('.sidebar').getByRole('button', { name: 'Add Job', exact: true }).click();
      await expect(page).toHaveURL(/#add-job$/); await expect.poll(() => moduleURLs.length).toBe(1);
      // The destination has not committed; outgoing Browser still owns DOM.
      await expect(page.locator('.job-browser-view')).toHaveCount(1);
      await expect(page.getByRole('status', { name: 'Loading view', exact: true })).toBeVisible();
      await expect.poll(() => failedExports.length).toBe(1);
      expect(failedExports[0]).toContain('ERR_ABORTED');
      releaseCSV(); await delivered;
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      expect(downloads).toEqual([]);
      await expect(page.locator('[role="alert"][aria-label="CSV export"]')).toHaveCount(0);
      const cancelledFeedback = await page.locator('[role="status"][aria-label="CSV export"]').allTextContents();
      // Suspense may retain the pre-navigation pending DOM. It must never
      // acquire a completed/error outcome from the cancelled delivery.
      expect(cancelledFeedback.every(text => text === 'Preparing CSV…')).toBe(true);
      expect(await page.evaluate(key => sessionStorage.getItem(key), sessionKey)).toBe(session);
      if (evidence) {
        await mkdir(evidence, { recursive: true });
        await page.screenshot({ path: path.join(evidence, `${info.project.name}-${outcome}-${width}-${scale}-pending.png`) });
      }
      releaseModule();
      await expect(page.getByRole('heading', { name: 'Add Job', exact: true })).toBeVisible();
      await page.getByLabel('Job Title *', { exact: true }).fill('Navigation retained draft 你好');
      page.once('dialog', dialog => dialog.dismiss());
      await page.locator('.sidebar').getByRole('button', { name: 'Job Browser', exact: true }).click();
      await expect(page).toHaveURL(/#add-job$/);
      await expect(page.getByLabel('Job Title *', { exact: true })).toHaveValue('Navigation retained draft 你好');
      page.once('dialog', dialog => dialog.accept());
      await page.locator('.sidebar').getByRole('button', { name: 'Job Browser', exact: true }).click();
      await expect(page).toHaveURL(/#jobs$/);
      await expect(page.getByRole('button', { name: 'Export 28 results', exact: true })).toBeEnabled();
      await expect(page.getByRole('alert', { name: 'CSV export', exact: true })).toHaveCount(0);
      await expect(page.getByRole('status', { name: 'CSV export', exact: true })).toHaveCount(0);
      const event = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export 28 results', exact: true }).click();
      const csv = await readFile(await (await event).path(), 'utf8');
      await expect(page.getByRole('status', { name: 'CSV export', exact: true })).toContainText('CSV prepared: 28 rows; download requested.');
      expect(downloads).toEqual(['job-search-export.csv']);
      const exports = reads.filter(row => row.pathname === '/api/jobs/search/export');
      expect(exports).toHaveLength(2); expect(exports[0].body).toEqual(exports[1].body);
      expect(exports[1].rowCount).toBe('28'); expect(csv).toBe(exports[1].csv);
      expect(reads.filter(row => row.pathname === '/api/jobs/search').at(-1).result.total).toBe(28);
      const opener = page.getByRole('button', { name: /^View Calendar .* at Calendar Company$/ }).first();
      await opener.click(); await expect(page.getByRole('dialog')).toBeVisible(); await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0); await expect(opener).toBeFocused();
      await page.reload(); await expect(page.getByRole('button', { name: 'Export 28 results', exact: true })).toBeEnabled();
      const after = await state(); expect(after).toEqual(before); expect(errors).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (evidence) {
        const stem = `${info.project.name}-${outcome}-${width}-${scale}`;
        await writeFile(path.join(evidence, `${stem}.json`), JSON.stringify({ before, after, reads, errors, downloads, failedExports, moduleURLs, session, cancelledFeedback, retainedDOMDuringNavigation: true }, null, 2));
        await writeFile(path.join(evidence, `${stem}.csv`), csv);
        await page.screenshot({ path: path.join(evidence, `${stem}.png`), fullPage: true });
      }
    } finally {
      releaseCSV(); releaseModule();
    }
  });
}
