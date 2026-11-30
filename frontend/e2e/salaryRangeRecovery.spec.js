import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { test } from './routeLifecycle.js';
import { setSettingsTextSize } from './settingsReflowAssertions.js';

const message = 'salary_min must be less than or equal to salary_max';
const sessionKey = 'job-browser-applied-scope:v1';
for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Salary scope error recovers to real search, detail and CSV at ${width}/${scale * 100}%`, async ({ page, routes }, testInfo) => {
    const api = process.env.PACING_RECOVERY_API;
    test.skip(!api?.includes(':8014'), 'Requires owned salary API/PostgreSQL');
    expect((await (await page.request.get(`${api}/health`)).json()).service).toBe('salary-range-smoke-api');
    const before = await (await page.request.get(`${api}/api/test/salary-state`)).json();
    const invalid = { version: 1, scope: { layers: [
      { client_id: 'prior', text_expression: '', structured_filters: { salary_min: 0 } },
      { client_id: 'inverted', text_expression: '', structured_filters: { salary_min: 90000, salary_max: 30000 } },
    ] } };
    await page.setViewportSize({ width, height: 900 }); await setSettingsTextSize(page, scale);
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(({ sessionKey, invalid }) => {
      if (!sessionStorage.getItem(sessionKey)) sessionStorage.setItem(sessionKey, JSON.stringify(invalid));
      window.salaryCopies = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async value => { window.salaryCopies.push(value); },
      } });
    }, { sessionKey, invalid });
    const reads = [], blocked = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET' && !['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(url.pathname)) {
        blocked.push(url.pathname); await route.abort(); return;
      }
      const result = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      const entry = { path: url.pathname, status: result.status(), body: request.postData() ? request.postDataJSON() : null,
        requestId: request.headers()['x-request-id'], exportRows: result.headers()['x-export-row-count'] };
      if (url.pathname === '/api/jobs/search') entry.result = await result.json();
      expect([200, 422]).toContain(result.status()); reads.push(entry);
      await route.fulfill({ response: result });
    });
    try {
      await page.goto('/#jobs');
      const alert = page.getByRole('alert', { name: 'Job results read', exact: true });
      await expect(alert).toContainText(message);
      await expect(page.getByRole('article')).toHaveCount(0);
      await expect(page.getByRole('status', { name: 'Empty job results' })).toHaveCount(0);
      const initialReads = reads.filter(value => value.path === '/api/jobs/search');
      // Development StrictMode replaces its mount read; it is a separate owner,
      // not an automatic retry. The production build performs one initial read.
      expect(initialReads).toHaveLength(testInfo.project.name === 'development' ? 2 : 1);
      expect(new Set(initialReads.map(value => value.requestId)).size).toBe(initialReads.length);
      const rejected = initialReads.at(-1);
      expect(rejected.status).toBe(422);
      expect(rejected.body.scope.layers[1].structured_filters).toMatchObject({ salary_min: '90000', salary_max: '30000' });
      expect(rejected.result.detail[0].loc).toEqual(['body', 'scope', 'layers', 1, 'structured_filters']);
      await expect(alert).toContainText(`Diagnostic ID: ${rejected.requestId}`);
      expect(await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)), sessionKey)).toEqual(invalid);
      const countBeforeCopy = reads.length;
      await alert.getByRole('button', { name: 'Copy diagnostic ID' }).focus(); await page.keyboard.press('Enter');
      await expect(alert.getByRole('status')).toHaveText('Copied');
      expect(await page.evaluate(() => window.salaryCopies)).toEqual([rejected.requestId]);
      expect(reads.length).toBe(countBeforeCopy);
      const input = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
      await input.fill('Python'); await page.getByRole('button', { name: 'New search', exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('.job-card')).toHaveCount(6);
      await expect(alert).toHaveCount(0); await expect(input).toHaveValue('');
      const exportButton = page.getByRole('button', { name: 'Export 6 results', exact: true });
      await expect(exportButton).toBeEnabled();
      const accepted = reads.filter(value => value.path === '/api/jobs/search').at(-1);
      expect(accepted.status).toBe(200); expect(accepted.result.total).toBe(6);
      expect(accepted.result.applied_scope.layers).toHaveLength(1);
      const stored = await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)), sessionKey);
      expect(stored.scope).toEqual(accepted.body.scope);
      await input.fill('Unapplied salary review');
      const opener = page.getByRole('button', { name: 'View wide at Salary evidence company', exact: true });
      await opener.focus(); await page.keyboard.press('Enter');
      const detail = page.getByRole('dialog');
      await expect(detail.getByRole('heading', { name: 'wide', exact: true })).toBeVisible();
      await expect(detail).toContainText('HKD 20,000–100,000');
      await detail.getByRole('button', { name: 'Close job details', exact: true }).click();
      await expect(opener).toBeFocused(); await expect(input).toHaveValue('Unapplied salary review');
      const downloading = page.waitForEvent('download'); await exportButton.click();
      const csv = await readFile(await (await downloading).path(), 'utf8');
      const lines = csv.trim().split(/\r?\n/);
      expect(lines).toHaveLength(7);
      for (const title of ['wide', 'zero', 'exact', 'minimum-only', 'maximum-only', 'unknown'])
        expect(lines.filter(line => line.includes(`,${title},`))).toHaveLength(1);
      expect(csv).not.toContain('salary-deleted'); expect(csv).not.toContain('Unapplied salary review');
      const exported = reads.findLast(value => value.path === '/api/jobs/search/export');
      expect(exported.status).toBe(200); expect(exported.exportRows).toBe('6');
      expect(exported.body.scope).toEqual(accepted.result.applied_scope);
      await page.getByRole('button', { name: 'Discard draft', exact: true }).click();
      await page.reload(); await expect(page.locator('.job-card')).toHaveCount(6);
      await expect(alert).toHaveCount(0); await expect(exportButton).toBeEnabled();
      expect(reads.filter(value => value.path === '/api/jobs/search' && value.status === 422)).toHaveLength(initialReads.length);
      const geometry = await page.locator('main').evaluate(element => ({ width: element.clientWidth,
        scroll: element.scrollWidth, font: getComputedStyle(document.documentElement).fontSize }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1); expect(geometry.font).toBe(`${16 * scale}px`);
      expect(await (await page.request.get(`${api}/api/test/salary-state`)).json()).toEqual(before);
      expect(errors).toEqual([]); expect(blocked).toEqual([]);
    } finally {
      await routes.remove();
    }
  });
}
