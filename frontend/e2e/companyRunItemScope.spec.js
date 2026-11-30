import { expect } from '@playwright/test';
import { test } from './routeLifecycle';

const baseApi = process.env.COMPANY_ITEM_SCOPE_API;
for (const width of [1366, 320]) {
  test(`actual populated Company item read scope at ${width}px`, async ({ page, routes }, info) => {
    test.skip(!baseApi, 'Requires four explicitly owned populated Company APIs');
    const origin = new URL(baseApi);
    origin.port = String(Number(origin.port) + (info.project.name === 'loaded' ? 2 : 0) + (width === 320 ? 1 : 0));
    const api = origin.origin, commands = [], reads = [], errors = [];
    const get = async path => {
      const response = await page.request.get(`${api}${path}`);
      expect(response.ok()).toBe(true); return response.json();
    };
    const phase = async running => {
      const response = await page.request.post(`${api}/api/test/company-item-phase`, { data: { running } });
      expect(response.ok()).toBe(true);
    };
    const run = await get('/api/companies/enrichment-runs/current');
    await get('/api/capabilities');
    expect(run.total_items).toBe(5000);
    const first = await get('/api/companies?status=all&page=1&page_size=25');
    const second = await get('/api/companies?status=all&page=2&page_size=25');
    const firstIds = first.items.map(company => company.id).sort(), secondIds = second.items.map(company => company.id).sort();
    const fullResponse = await page.request.get(`${api}/api/companies/enrichment-runs/${run.id}/items`);
    const full = await fullResponse.json(); expect(full.items).toHaveLength(5000);
    const fullBytes = (await fullResponse.body()).length;
    const failed = full.items.find(item => item.status === 'failed' && firstIds.includes(item.company_id));
    const saved = first.items.find(company => company.id === failed.company_id);
    const before = await get('/api/test/company-description-state');
    let failList = false, failItems = false, holdItems = false, arriveOld, releaseOld, completeOld;
    const oldArrived = new Promise(resolve => { arriveOld = resolve; });
    const oldGate = new Promise(resolve => { releaseOld = resolve; });
    const oldDelivered = new Promise(resolve => { completeOld = resolve; });
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET') commands.push(request.method());
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(response.ok()).toBe(true);
      if (url.pathname.endsWith('/items')) {
        const ids = url.searchParams.getAll('company_ids').sort();
        expect(ids.length).toBeGreaterThan(0); expect(ids.length).toBeLessThanOrEqual(25);
        const payload = await response.json();
        expect(payload.items.every(item => ids.includes(item.company_id))).toBe(true);
        expect(payload.items.length).toBeLessThanOrEqual(25);
        reads.push({ ids, count: payload.items.length, bytes: (await response.body()).length, urlBytes: request.url().length });
        if (holdItems) { holdItems = false; arriveOld(); await oldGate; await route.fulfill({ status: 503, json: { detail: 'Obsolete page item failure' } }); completeOld(); return; }
        if (failItems) { await route.fulfill({ status: 503, json: { detail: 'Controlled scoped item failure' } }); return; }
      }
      if (url.pathname === '/api/companies' && failList) {
        failList = false; await route.fulfill({ status: 503, json: { detail: 'Controlled list delivery failure' } }); return;
      }
      await route.fulfill({ response });
    });
    try {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${scale * 100}%`; }, { once: true }), width === 320 ? 2 : 1);
      await page.goto('/#companies');
      await expect(page.getByRole('status', { name: 'Latest Company run' })).toContainText('4500 succeeded, 500 failed');
      await expect(page.getByText('No companies matched the current query.', { exact: true })).toBeVisible();
      expect(reads).toEqual([]);
      await page.getByLabel('Status', { exact: true }).selectOption('all');
      const card = page.getByRole('button', { name: `Open details for ${saved.name}`, exact: true });
      await expect(card).toContainText('Failed');
      expect(reads.at(-1).ids).toEqual(firstIds);
      const input = page.getByRole('textbox', { name: 'Search companies', exact: true });
      await input.fill('Later scoped read draft');
      failList = true;
      await page.getByRole('button', { name: 'Refresh companies', exact: true }).click();
      await expect(page.getByRole('alert', { name: 'Company list read error' })).toContainText('Controlled list delivery failure');
      await card.click();
      await expect(page.getByRole('dialog')).toContainText(saved.ai_description);
      await expect(page.getByRole('dialog')).toContainText(failed.error_message);
      await page.keyboard.press('Escape'); await expect(card).toBeFocused();
      failItems = true;
      await page.getByRole('button', { name: 'Refresh run status', exact: true }).click();
      await expect(page.getByRole('alert')).toContainText('Controlled scoped item failure');
      await expect(card).toContainText('Failed');
      expect(reads.at(-1).ids).toEqual(firstIds);
      await expect(page.getByRole('button', { name: 'Refresh run status', exact: true })).toBeEnabled();
      failItems = false;
      await page.getByRole('button', { name: 'Refresh run status', exact: true }).click();
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(card).toContainText('Failed');
      holdItems = true;
      await page.getByRole('button', { name: 'Refresh run status', exact: true }).click();
      await oldArrived;
      await page.getByRole('button', { name: 'Next', exact: true }).click();
      await expect(page.locator('.companies-result-scope').filter({ hasText: /^Showing:/ })).toContainText('Page 2');
      await expect.poll(() => reads.at(-1)?.ids).toEqual(secondIds);
      releaseOld();
      await oldDelivered;
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(input).toHaveValue('Later scoped read draft');
      await input.fill('Item Company 00010'); await input.press('Enter');
      const filtered = page.getByRole('button', { name: 'Open details for Item Company 00010', exact: true });
      await expect(filtered).toContainText('Failed');
      const filteredId = full.items.find(item => item.position === 10).company_id;
      expect(reads.at(-1).ids).toEqual([filteredId]);
      await input.fill('No item matches'); await input.press('Enter');
      await expect(page.getByText('No companies matched the current query.', { exact: true })).toBeVisible();
      const emptyReads = reads.length;
      await page.getByRole('button', { name: 'Refresh run status', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Refresh run status', exact: true })).toBeEnabled();
      expect(reads).toHaveLength(emptyReads);
      await input.fill(''); await input.press('Enter');
      await expect(card).toContainText('Failed');
      expect(await get('/api/test/company-description-state')).toEqual(before);
      await phase(true);
      await page.getByRole('button', { name: 'Refresh run status', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Open details for Item Company 04999', exact: true })).toContainText('Generating');
      const progressNumber = page.locator('.companies-progress-header strong');
      await expect(progressNumber).toHaveText('100%');
      expect(await progressNumber.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBe(24 * (width === 320 ? 2 : 1));
      const runningSnapshot = await get('/api/test/company-description-state');
      const pollingReads = reads.length;
      await expect.poll(() => reads.length).toBeGreaterThan(pollingReads);
      expect(reads.at(-1).ids).toEqual(firstIds);
      expect(await get('/api/test/company-description-state')).toEqual(runningSnapshot);
      await phase(false);
      await expect(page.getByRole('status', { name: 'Latest Company run' })).toContainText('4500 succeeded, 500 failed');
      await expect(page.locator('.companies-results')).toHaveAttribute('aria-busy', 'false');
      await expect(card).toContainText('Failed');
      await input.fill('Final preserved draft'); await card.focus(); await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog')).toContainText(failed.error_message);
      await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Escape'); await expect(card).toBeFocused();
      await expect(input).toHaveValue('Final preserved draft');
      const main = await page.locator('main').evaluate(element => ({ client: element.clientWidth, scroll: element.scrollWidth }));
      expect(main.scroll).toBeLessThanOrEqual(main.client + 1);
      await page.locator('.companies-progress').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `/tmp/company-items-oct9z-${info.project.name}-${width}.png` });
      expect(commands).toEqual([]); expect(errors).toEqual([]);
      expect(reads.every(read => read.bytes < fullBytes / 100)).toBe(true);
      expect(await get('/api/test/company-description-state')).toEqual(before);
      console.log(JSON.stringify({ project: info.project.name, width, runItems: 5000, fullBytes, itemReads: reads.length,
        maxScopedBytes: Math.max(...reads.map(read => read.bytes)), maxUrlBytes: Math.max(...reads.map(read => read.urlBytes)), main, tables: Object.keys(before).length }));
    } finally { releaseOld(); }
  });
}
