import { expect, test } from '@playwright/test';
import { forwardCanaryApi } from './liveCanaryRoutes';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'wait' }); });

async function expectCompanyReflow(page) {
  const geometry = await page.evaluate(() => {
    const main = document.querySelector('main');
    const selectors = ['.companies-hero', '.companies-hero-actions', '.companies-hero-stats', '.companies-filter-row',
      '.companies-web-search-option', '.companies-grid', '.company-card', '.company-card-header', '.pagination', '.pagination-controls', '.pagination-jump'];
    return { client: main.clientWidth, scroll: main.scrollWidth, left: main.scrollLeft,
      elements: selectors.flatMap(selector => Array.from(document.querySelectorAll(selector)).map(element => {
        const rect = element.getBoundingClientRect();
        return { selector, client: element.clientWidth, scroll: element.scrollWidth, x: rect.x, right: rect.right };
      })) };
  });
  expect(geometry.scroll).toBeLessThanOrEqual(geometry.client + 1);
  expect(geometry.left).toBe(0);
  for (const element of geometry.elements) {
    expect(element.scroll, element.selector).toBeLessThanOrEqual(element.client + 1);
    expect(element.x, element.selector).toBeGreaterThanOrEqual(-1);
    expect(element.right, element.selector).toBeLessThanOrEqual(page.viewportSize().width + 1);
  }
  const clipped = await page.locator('.companies-page').evaluate(root => {
    const failures = [];
    for (const element of root.querySelectorAll('h2, h3, .company-card-industry, .company-card-location, .company-status-pill, .pagination-info, .companies-batch-button span, .companies-hero-stats span')) {
      const bounds = element.getBoundingClientRect();
      const range = document.createRange(); range.selectNodeContents(element);
      for (const line of range.getClientRects()) if (line.width && (line.x < bounds.x - 1 || line.right > bounds.right + 1)) failures.push(element.textContent);
    }
    return failures;
  });
  expect(clipped).toEqual([]);
}

async function inspectAndReturn(page, company, draft, failureMessage) {
  const opener = page.getByRole('button', { name: `Open details for ${company.name}`, exact: true });
  const query = page.getByRole('textbox', { name: 'Search companies', exact: true });
  await query.fill(draft);
  await opener.focus(); await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  const close = dialog.getByRole('button', { name: 'Close company details', exact: true });
  await expect(close).toBeFocused();
  await expect(dialog.getByRole('heading', { name: company.name, exact: true })).toBeVisible();
  await expect(dialog.getByText(company.location || 'Location unavailable', { exact: true })).toHaveCount(1);
  await expect(dialog).toContainText(company.company_id);
  await expect(dialog).toContainText(company.ai_description?.trim() || 'No AI description yet. Generate one for this company.');
  if (failureMessage) {
    await expect(dialog).toContainText(failureMessage);
    await expect(dialog).toContainText('Previously saved description is still available.');
  }
  expect(await dialog.locator('.modal-content').evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  for (const key of ['Tab', 'Shift+Tab']) { await page.keyboard.press(key); await expect(close).toBeFocused(); }
  await query.evaluate(element => element.focus());
  expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true);
  await page.screenshot({ path: `/tmp/company-reflow-detail-${page.viewportSize().width}-${await page.evaluate(() => document.documentElement.style.fontSize)}.png` });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0); await expect(opener).toBeFocused();
  await expect(query).toHaveValue(draft);
}

for (const width of [1366, 760, 320]) {
  test(`actual public Company browsing preserves page filters and detail return at ${width}px`, async ({ page }) => {
    test.skip(!process.env.COMPANY_READ_API, 'Requires explicitly selected read-only public API8000');
    const api = new URL(process.env.COMPANY_READ_API);
    expect(api.hostname).toBe('127.0.0.1'); expect(api.port).toBe('8000');
    const get = async path => { const response = await page.request.get(`${api.origin}${path}`); expect(response.ok()).toBe(true); return response.json(); };
    const initial = await get('/api/companies?status=all&page=1&page_size=25');
    expect(initial.total_pages).toBeGreaterThan(1);
    const reads = []; const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route(/^https?:\/\/[^/]+\/api\//, async route => {
      expect(route.request().method()).toBe('GET'); reads.push(new URL(route.request().url())); await route.continue();
    });
    await page.setViewportSize({ width, height: 900 });
    for (const font of ['100%', '200%']) {
      await page.goto(`/?company-layout=${width}-${font.slice(0, -1)}#companies`);
      await page.getByLabel('Status', { exact: true }).selectOption('all');
      await expect(page.getByRole('button', { name: `Open details for ${initial.items[0].name}`, exact: true })).toBeVisible();
      await page.evaluate(value => { document.documentElement.style.fontSize = value; }, font);
      await expectCompanyReflow(page);
      await page.screenshot({ path: `/tmp/company-reflow-page-${width}-${font}.png` });
      await page.getByRole('button', { name: 'Next', exact: true }).click();
      await expect(page.locator('.pagination-info')).toHaveText(`Page 2 of ${initial.total_pages} (${initial.total.toLocaleString()} companies)`);
      const second = await get('/api/companies?status=all&page=2&page_size=25');
      const selected = second.items[0];
      await expect(page.getByRole('button', { name: `Open details for ${selected.name}`, exact: true })).toBeVisible();
      await expectCompanyReflow(page);
      await inspectAndReturn(page, selected, 'Unapplied Company draft 中文');
      await expect(page.locator('.pagination-info')).toHaveText(`Page 2 of ${initial.total_pages} (${initial.total.toLocaleString()} companies)`);
      await expect(page.getByLabel('Status', { exact: true })).toHaveValue('all');
      const jump = page.getByRole('spinbutton', { name: 'Jump to page', exact: true });
      await jump.fill('1'); await jump.press('Enter');
      await expect(page.locator('.pagination-info')).toHaveText(`Page 1 of ${initial.total_pages} (${initial.total.toLocaleString()} companies)`);
      const query = page.getByRole('textbox', { name: 'Search companies', exact: true });
      await query.fill(initial.items[0].name); await query.press('Enter');
      await expect(page.getByRole('button', { name: `Open details for ${initial.items[0].name}`, exact: true })).toBeVisible();
      expect(reads.some(url => url.pathname === '/api/companies' && url.searchParams.get('q') === initial.items[0].name && url.searchParams.get('page') === '1')).toBe(true);
      await expectCompanyReflow(page);
      await inspectAndReturn(page, initial.items[0], 'Retain second unapplied draft 中文');
      await expect(page.getByLabel('Status', { exact: true })).toHaveValue('all');
      await page.getByRole('button', { name: 'Refresh run status', exact: true }).click();
      await expect(query).toHaveValue('Retain second unapplied draft 中文');
      await expectCompanyReflow(page);
    }
    expect(errors).toEqual([]);
  });
}

test('actual owned saved Company failure and native detail remain readable at320px enlarged forced colors', async ({ page }) => {
  test.skip(process.env.LIVE_BROWSER_CANARY !== '1', 'Requires prepared owned Company outcome API');
  const api = process.env.VITE_PROXY_TARGET;
  const get = async path => { const response = await page.request.get(`${api}${path}`); expect(response.ok()).toBe(true); return response.json(); };
  const run = await get('/api/companies/enrichment-runs/current');
  expect(run.status).toBe('completed_with_failures');
  const items = await get(`/api/companies/enrichment-runs/${run.id}/items`);
  const failed = items.items.find(item => item.status === 'failed');
  const company = await get(`/api/companies/${failed.company_id}`);
  expect(company.location).toContain('香港');
  await forwardCanaryApi(page, api);
  await page.route(/^https?:\/\/[^/]+\/api\//, async route => { expect(route.request().method()).toBe('GET'); await route.fallback(); });
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto('/#companies'); await page.getByLabel('Status', { exact: true }).selectOption('all');
  await expect(page.getByRole('button', { name: `Open details for ${company.name}`, exact: true })).toBeVisible();
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await expectCompanyReflow(page);
  const inspect = async () => {
    await inspectAndReturn(page, company, 'Keep owned Company draft 中文', failed.error_message);
    await expect(page.getByRole('status', { name: 'Latest Company run' })).toContainText('2 succeeded, 1 failed');
  };
  await inspect(); await page.emulateMedia({ forcedColors: 'active' }); await inspect();
  expect(await get(`/api/companies/${failed.company_id}`)).toEqual(company);
  expect(await get(`/api/companies/enrichment-runs/${run.id}`)).toEqual(run);
  expect(await get(`/api/companies/enrichment-runs/${run.id}/items`)).toEqual(items);
});
