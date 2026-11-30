import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { test } from './routeLifecycle.js';
import { setSettingsTextSize } from './settingsReflowAssertions.js';

const message = 'page exceeds the supported offset for page_size';
const overflowPage = '9223372036854775809';
for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Offset error recovers to real search, detail and CSV at ${width}/${scale * 100}%`, async ({ page, routes }, testInfo) => {
    const api = process.env.PACING_RECOVERY_API;
    test.skip(!api?.includes(':8014'), 'Requires owned offset API/PostgreSQL');
    expect((await (await page.request.get(`${api}/health`)).json()).service).toBe('pagination-offset-smoke-api');
    const before = await (await page.request.get(`${api}/api/test/offset-state`)).json();
    // This is the complete public HTTP matrix. The visible client flow below
    // exercises the loaded Job Browser; other product screens are not claimed.
    for (const [path, key, total] of [
      ['/api/jobs/search', 'jobs', 6], ['/api/companies', 'items', 1],
      ['/api/crawl-jobs/tasks', 'items', 1], ['/api/ai/runs/offset-run/items', 'items', 1],
    ]) {
      const extra = path === '/api/companies' ? '&status=all' : '';
      const invalid = await page.request.get(`${api}${path}?page=${overflowPage}&page_size=20${extra}`);
      expect(invalid.status()).toBe(422);
      const detail = (await invalid.json()).detail;
      expect(detail[0].loc).toEqual(['query', 'page']); expect(detail[0].msg).toContain(message);
      const normal = await page.request.get(`${api}${path}?page=1&page_size=1${extra}`);
      expect(normal.status()).toBe(200);
      const data = await normal.json(); expect(data.total).toBe(total); expect(data[key]).toHaveLength(1);
    }
    const skip = await page.request.get(`${api}/api/jobs?skip=9223372036854775808`);
    expect(skip.status()).toBe(422); expect((await skip.json()).detail[0].loc).toEqual(['query', 'skip']);
    await page.setViewportSize({ width, height: 900 }); await setSettingsTextSize(page, scale);
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      window.offsetCopies = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async value => { window.offsetCopies.push(value); },
      } });
    });
    const reads = [], blocked = [], errors = [];
    let rejectSearch = true;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET' && !['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(url.pathname)) {
        blocked.push(url.pathname); await route.abort(); return;
      }
      const body = request.postData() ? request.postDataJSON() : null;
      // Deliver a real rejected request to the real API. Only the transport
      // page value changes; the UI/client and its error handling are untouched.
      const sent = url.pathname === '/api/jobs/search' && rejectSearch ? { ...body, page: overflowPage } : body;
      const result = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0,
        ...(sent ? { postData: sent } : {}) });
      const entry = { path: url.pathname, status: result.status(), body: sent,
        requestId: request.headers()['x-request-id'], exportRows: result.headers()['x-export-row-count'] };
      if (url.pathname === '/api/jobs/search') entry.result = await result.json();
      expect([200, 422]).toContain(result.status()); reads.push(entry);
      await route.fulfill({ response: result });
    });
    try {
      await page.goto('/#jobs');
      const alert = page.getByRole('alert', { name: 'Job results read', exact: true });
      await expect(alert).toContainText(message);
      await expect(page.locator('.job-card')).toHaveCount(0);
      await expect(page.getByRole('status', { name: 'Empty job results' })).toHaveCount(0);
      const initialReads = reads.filter(value => value.path === '/api/jobs/search');
      // StrictMode creates two initial owners in development, one in build.
      expect(initialReads).toHaveLength(testInfo.project.name === 'development' ? 2 : 1);
      expect(new Set(initialReads.map(value => value.requestId)).size).toBe(initialReads.length);
      const rejected = initialReads.at(-1);
      expect(rejected.status).toBe(422); expect(rejected.body.page).toBe(overflowPage);
      expect(rejected.result.detail[0].loc).toEqual(['body']);
      await expect(alert).toContainText(`Diagnostic ID: ${rejected.requestId}`);
      const countBeforeCopy = reads.length;
      await alert.getByRole('button', { name: 'Copy diagnostic ID' }).focus(); await page.keyboard.press('Enter');
      await expect(alert.getByRole('status')).toHaveText('Copied');
      expect(await page.evaluate(() => window.offsetCopies)).toEqual([rejected.requestId]);
      expect(reads.length).toBe(countBeforeCopy);
      rejectSearch = false;
      const input = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
      await input.fill('Python'); await page.getByRole('button', { name: 'New search', exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('.job-card')).toHaveCount(6); await expect(alert).toHaveCount(0);
      const accepted = reads.filter(value => value.path === '/api/jobs/search').at(-1);
      expect(accepted.result.total).toBe(6); expect(accepted.body.page).toBe(1);
      const exportButton = page.getByRole('button', { name: 'Export 6 results', exact: true });
      await expect(exportButton).toBeEnabled(); await input.fill('Unapplied offset review');
      const opener = page.getByRole('button', { name: 'View wide at Salary evidence company', exact: true });
      await opener.focus(); await page.keyboard.press('Enter');
      const detail = page.getByRole('dialog');
      await expect(detail.getByRole('heading', { name: 'wide', exact: true })).toBeVisible();
      await detail.getByRole('button', { name: 'Close job details', exact: true }).click();
      await expect(opener).toBeFocused(); await expect(input).toHaveValue('Unapplied offset review');
      const downloading = page.waitForEvent('download'); await exportButton.click();
      const csv = await readFile(await (await downloading).path(), 'utf8');
      expect(csv.trim().split(/\r?\n/)).toHaveLength(7);
      for (const title of ['wide', 'zero', 'exact', 'minimum-only', 'maximum-only', 'unknown'])
        expect(csv.split(/\r?\n/).filter(line => line.includes(`,${title},`))).toHaveLength(1);
      expect(csv).not.toContain('salary-deleted'); expect(csv).not.toContain('Unapplied offset review');
      const exported = reads.findLast(value => value.path === '/api/jobs/search/export');
      expect(exported.exportRows).toBe('6'); expect(exported.body.scope).toEqual(accepted.result.applied_scope);
      await page.getByRole('button', { name: 'Discard draft', exact: true }).click();
      await page.reload(); await expect(page.locator('.job-card')).toHaveCount(6);
      await expect(alert).toHaveCount(0); await expect(exportButton).toBeEnabled();
      expect(reads.filter(value => value.path === '/api/jobs/search' && value.status === 422)).toHaveLength(initialReads.length);
      const geometry = await page.locator('main').evaluate(element => ({ width: element.clientWidth,
        scroll: element.scrollWidth, font: getComputedStyle(document.documentElement).fontSize }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1); expect(geometry.font).toBe(`${16 * scale}px`);
      expect(await (await page.request.get(`${api}/api/test/offset-state`)).json()).toEqual(before);
      expect(errors).toEqual([]); expect(blocked).toEqual([]);
    } finally {
      await routes.remove();
    }
  });
}
