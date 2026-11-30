import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const api = process.env.KEYWORD_NAVIGATION_API;
const evidence = process.env.KEYWORD_NAVIGATION_EVIDENCE_DIR;

for (const outcome of ['success', 'failure']) for (const width of [1366, 760, 320]) for (const scale of [100, 200]) {
  test('keyword navigation ' + outcome + ' ' + width + 'px ' + scale + '%', async ({ page, routes }, info) => {
    test.skip(!api, 'Requires owned PostgreSQL keyword-navigation harness.');
    const stem = info.project.name + '-' + outcome + '-' + width + '-' + scale;
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 200) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(next => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = (16 * next / 100) + 'px';
    }, { once: true }), scale);
    const reads = [], errors = [], downloads = [], failedDownloads = [], moduleURLs = [], catalogRequests = [];
    let releaseCSV, releaseModule, markDelivered, holdNext = true, oldPrepared = false;
    const csvGate = new Promise(resolve => { releaseCSV = resolve; });
    const moduleGate = new Promise(resolve => { releaseModule = resolve; });
    const delivered = new Promise(resolve => { markDelivered = resolve; });
    page.on('pageerror', error => errors.push(error.message));
    page.on('download', download => downloads.push(download.suggestedFilename()));
    page.on('request', request => {
      if (new URL(request.url()).pathname === '/api/offertoday-keyword-packs')
        catalogRequests.push(request.url());
    });
    page.on('requestfailed', request => {
      if (new URL(request.url()).pathname === '/api/offertoday-keyword-packs/csv')
        failedDownloads.push(request.failure()?.errorText);
    });
    await routes.route(url => url.pathname.endsWith('/src/components/jobs/AddJobPage.jsx') || /\/assets\/AddJobPage-[^/]+\.js$/.test(url.pathname), async route => {
      moduleURLs.push(route.request().url());
      await moduleGate; await route.continue();
    });
    await routes.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), pathname = new URL(request.url()).pathname;
      expect(request.method()).toBe('GET');
      const response = await route.fetch({ maxRetries: 0 });
      expect(response.status()).toBe(200);
      const record = { pathname, method: request.method(), status: response.status(),
        result: pathname === '/api/offertoday-keyword-packs' ? await response.json() : null,
        csv: pathname === '/api/offertoday-keyword-packs/csv' ? await response.text() : null };
      reads.push(record);
      if (pathname === '/api/offertoday-keyword-packs/csv' && holdNext) {
        holdNext = false; oldPrepared = true;
        await csvGate;
        record.delivered = outcome === 'success' ? 200 : 503;
        if (outcome === 'failure') await route.fulfill({ status: 503, json: { detail: 'Obsolete keyword CSV delivery failure' } });
        else await route.fulfill({ response });
        markDelivered();
      } else await route.fulfill({ response });
    });
    const state = async () => (await (await page.request.get(api + '/api/test/keyword-navigation-state')).json());
    const before = await state(); expect(Object.keys(before.snapshot)).toHaveLength(44);
    try {
      await page.goto('/#offertoday-keywords');
      await expect(page.getByRole('cell', { name: 'Python', exact: true })).toBeVisible();
      const catalogs = () => reads.filter(row => row.pathname === '/api/offertoday-keyword-packs');
      const initialCatalog = catalogs().at(-1).result;
      expect(initialCatalog.items).toHaveLength(4);
      const initialReadCount = catalogRequests.length;
      await page.getByRole('textbox', { name: 'Filter keywords' }).fill('SQL');
      await expect(page.getByRole('cell', { name: 'Python', exact: true })).toHaveCount(0);
      await expect(page.getByRole('cell', { name: 'SQL', exact: true })).toBeVisible();
      expect(catalogRequests).toHaveLength(initialReadCount);
      await page.getByRole('button', { name: 'Download CSV', exact: true }).click();
      await expect.poll(() => oldPrepared).toBe(true);
      await page.locator('.sidebar').getByRole('button', { name: 'Add Job', exact: true }).click();
      await expect(page).toHaveURL(/#add-job$/); await expect.poll(() => moduleURLs.length).toBe(1);
      await expect(page.locator('.keyword-pack-page')).toHaveCount(1);
      await expect(page.getByRole('status', { name: 'Loading view', exact: true })).toBeVisible();
      await expect.poll(() => failedDownloads.length).toBe(1);
      expect(failedDownloads[0]).toContain('ERR_ABORTED');
      releaseCSV(); await delivered;
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      expect(downloads).toEqual([]);
      await expect(page.locator('.keyword-pack-page [aria-label="CSV download"]')).toHaveCount(0);
      const cancelledFilter = await page.locator('#keyword-pack-filter').inputValue();
      expect(cancelledFilter).toBe('SQL');
      expect(catalogRequests).toHaveLength(initialReadCount);
      if (evidence) {
        await mkdir(evidence, { recursive: true });
        await page.screenshot({ path: path.join(evidence, stem + '-pending.png') });
      }
      releaseModule();
      await expect(page.getByRole('heading', { name: 'Add Job', exact: true })).toBeVisible();
      await page.getByLabel('Job Title *', { exact: true }).fill('Keyword navigation retained draft 你好');
      page.once('dialog', dialog => dialog.dismiss());
      await page.locator('.sidebar').getByRole('button', { name: 'OfferToday Keywords', exact: true }).click();
      await expect(page).toHaveURL(/#add-job$/);
      await expect(page.getByLabel('Job Title *', { exact: true })).toHaveValue('Keyword navigation retained draft 你好');
      page.once('dialog', dialog => dialog.accept());
      await page.locator('.sidebar').getByRole('button', { name: 'OfferToday Keywords', exact: true }).click();
      await expect(page).toHaveURL(/#offertoday-keywords$/);
      await expect(page.getByRole('cell', { name: 'Java中文', exact: true })).toBeVisible();
      await expect(page.getByRole('region', { name: 'CSV download', exact: true })).toHaveCount(0);
      const returnedCatalog = catalogs().at(-1).result;
      expect(returnedCatalog).toEqual(initialCatalog);
      const event = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download CSV', exact: true }).click();
      const csv = await readFile(await (await event).path(), 'utf8');
      await expect(page.getByRole('region', { name: 'CSV download', exact: true })).toContainText('CSV prepared; browser download requested.');
      expect(downloads).toEqual(['offertoday-keyword-packs.csv']);
      const exports = reads.filter(row => row.pathname === '/api/offertoday-keyword-packs/csv');
      expect(exports).toHaveLength(2); expect(csv).toBe(exports[0].csv); expect(csv).toBe(exports[1].csv);
      expect(csv).toContain('Java中文'); expect(csv).toContain('""quoted""');
      await page.reload(); await expect(page.getByRole('cell', { name: 'Python', exact: true })).toBeVisible();
      await expect(page.getByRole('region', { name: 'CSV download', exact: true })).toHaveCount(0);
      const after = await state(); expect(after).toEqual(before); expect(errors).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (evidence) {
        await writeFile(path.join(evidence, stem + '.json'), JSON.stringify({ before, after, reads, errors, downloads, failedDownloads, moduleURLs,
          initialCatalog, returnedCatalog, cancelledFilter, catalogRequests, initialReadCount, retainedDOMDuringNavigation: true }, null, 2));
        await writeFile(path.join(evidence, stem + '.csv'), csv);
        await page.screenshot({ path: path.join(evidence, stem + '.png'), fullPage: true });
      }
    } finally {
      releaseCSV(); releaseModule();
    }
  });
}
