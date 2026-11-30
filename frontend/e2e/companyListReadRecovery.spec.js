import { expect, test } from '@playwright/test';
import { forwardCanaryApi } from './liveCanaryRoutes';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'wait' }); });

async function get(page, origin, path) {
  const response = await page.request.get(`${origin}${path}`);
  expect(response.ok()).toBe(true);
  return response.json();
}

async function expectRows(page, payload) {
  await expect.poll(() => page.locator('.company-card').evaluateAll(cards => cards.map(card => card.getAttribute('aria-label'))))
    .toEqual(payload.items.map(company => `Open details for ${company.name}`));
}

async function expectBounds(page) {
  const bounds = await page.evaluate(() => {
    const main = document.querySelector('main');
    const modal = document.querySelector('dialog[open] .modal-content');
    return { main: [main.scrollWidth, main.clientWidth], modal: modal ? [modal.scrollWidth, modal.clientWidth] : null };
  });
  expect(bounds.main[0]).toBeLessThanOrEqual(bounds.main[1] + 1);
  if (bounds.modal) expect(bounds.modal[0]).toBeLessThanOrEqual(bounds.modal[1] + 1);
}

for (const width of [1366, 760, 320]) {
  test(`actual Company reads retain scope and explicit recovery at ${width}px`, async ({ page }) => {
    test.skip(!process.env.COMPANY_READ_API, 'Requires explicitly selected public read-only API');
    const origin = process.env.COMPANY_READ_API;
    expect(new URL(origin).port).toBe('8000');
    const initial = await get(page, origin, '/api/companies?status=ready&page=1&page_size=25');
    const second = await get(page, origin, '/api/companies?status=ready&page=2&page_size=25');
    expect(initial.items).toHaveLength(25);
    const requests = []; const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let failList = false;
    await page.route(/^https?:\/\/[^/]+\/api\//, async route => {
      expect(route.request().method()).toBe('GET');
      const url = new URL(route.request().url()); requests.push(url);
      if (url.pathname === '/api/companies' && failList) {
        const actual = await route.fetch({ maxRetries: 0 }); expect(actual.ok()).toBe(true);
        await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Controlled Company list delivery unavailable' }) });
      } else await route.continue();
    });
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/#companies');
    await page.getByLabel('Status', { exact: true }).selectOption('ready');
    await expectRows(page, initial);
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    const query = page.getByRole('textbox', { name: 'Search companies', exact: true });
    failList = true;
    await page.getByRole('button', { name: 'Refresh companies', exact: true }).click();
    await expect(page.getByRole('alert', { name: 'Company list read error' })).toContainText('last loaded');
    await expectRows(page, initial);
    await expect(page.getByText(/^Showing:/)).toContainText('AI Ready · All company names · Page 1');
    await expectBounds(page);
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByText(/^Requested:/)).toContainText('Page 2');
    await expectRows(page, initial);
    await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
    failList = false;
    await page.getByRole('button', { name: 'Retry company list', exact: true }).click();
    await expectRows(page, second);
    await expect(page.getByText(/^Showing:/)).toContainText('Page 2');
    await expect(page.getByText(/^Requested:/)).toHaveCount(0);

    failList = true;
    await page.getByLabel('Status', { exact: true }).selectOption('all');
    await expect(page.getByText(/^Requested:/)).toContainText('All · All company names · Page 1');
    const applied = initial.items[0].name.trim().slice(0, 6);
    await query.fill(applied); await query.press('Enter');
    await expect(page.getByText(/^Requested:/)).toContainText(`Name contains “${applied}”`);
    await expect(page.getByRole('button', { name: 'Retry company list', exact: true })).toBeEnabled();
    await expectRows(page, second);
    await page.getByText(/^Showing:/).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `/tmp/company-list-retained-${width}.png` });
    await query.fill('Unapplied Company search draft');
    const found = await get(page, origin, `/api/companies?status=all&page=1&page_size=25&q=${encodeURIComponent(applied)}`);
    failList = false;
    await page.getByRole('button', { name: 'Retry company list', exact: true }).click();
    await expectRows(page, found);
    await expect(query).toHaveValue('Unapplied Company search draft');
    await expect(page.getByText(/^Showing:/)).toContainText(`All · Name contains “${applied}” · Page 1`);
    const lastList = requests.filter(url => url.pathname === '/api/companies').at(-1);
    expect(lastList.searchParams.get('q')).toBe(applied); expect(lastList.searchParams.get('status')).toBe('all');
    await page.locator('.company-card').first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(found.items[0].company_id);
    await expectBounds(page);
    await page.keyboard.press('Escape');
    await expect(query).toHaveValue('Unapplied Company search draft');

    await query.fill('Company-list-empty-e636326e'); await query.press('Enter');
    await expect(page.getByText('No companies matched the current query.', { exact: true })).toBeVisible();
    await expect(page.locator('.company-card')).toHaveCount(0);
    await expect(page.locator('.companies-hero-stats > div').first()).toContainText('0');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expectBounds(page);
    await page.screenshot({ path: `/tmp/company-list-read-recovery-${width}.png`, fullPage: true });
    expect(errors).toEqual([]);
  });
}

test('actual initial Company read failure remains unknown until explicit successful retry', async ({ page }) => {
  test.skip(!process.env.COMPANY_READ_API, 'Requires explicitly selected public read-only API');
  let failed = true;
  await page.route(/^https?:\/\/[^/]+\/api\//, async route => {
    expect(route.request().method()).toBe('GET');
    const url = new URL(route.request().url());
    if (url.pathname === '/api/companies' && failed) {
      const actual = await route.fetch({ maxRetries: 0 }); expect(actual.ok()).toBe(true);
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Controlled initial Company list delivery unavailable' }) });
    } else await route.continue();
  });
  await page.goto('/#companies');
  await expect(page.getByRole('alert', { name: 'Company list read error' })).toContainText('unavailable');
  await expect(page.locator('.companies-hero-stats > div').first()).toContainText('—');
  await expect(page.getByText('No companies matched the current query.', { exact: true })).toHaveCount(0);
  failed = false;
  await page.getByRole('button', { name: 'Retry company list', exact: true }).click();
  const actual = await get(page, process.env.COMPANY_READ_API, '/api/companies?status=pending&page=1&page_size=25');
  await expectRows(page, actual);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('actual saved Company modal survives background list failure and contains explicit GET retry', async ({ page }) => {
  test.skip(process.env.LIVE_BROWSER_CANARY !== '1', 'Requires actual prepared Company outcome canary');
  const origin = process.env.VITE_PROXY_TARGET;
  const run = await get(page, origin, '/api/companies/enrichment-runs/current');
  const items = await get(page, origin, `/api/companies/enrichment-runs/${run.id}/items`);
  const failed = items.items.find(item => item.status === 'failed'); expect(failed).toBeTruthy();
  const saved = await get(page, origin, `/api/companies/${failed.company_id}`);
  const calls = await get(page, origin, '/api/test/company-retry');
  const errors = []; const methods = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (/^https?:\/\/[^/]+\/api\//.test(request.url())) methods.push(request.method()); });
  await forwardCanaryApi(page, origin);
  await page.goto('/#companies');
  await page.getByLabel('Status', { exact: true }).selectOption('all');
  const card = page.getByRole('button', { name: `Open details for ${saved.name}`, exact: true });
  await expect(card).toBeVisible();
  for (const mode of [{ width: 1366, font: '100%', forcedColors: 'none' }, { width: 760, font: '200%', forcedColors: 'none' },
    { width: 320, font: '200%', forcedColors: 'none' }, { width: 320, font: '200%', forcedColors: 'active' }]) {
    await page.setViewportSize({ width: mode.width, height: 900 }); await page.emulateMedia({ forcedColors: mode.forcedColors });
    await page.evaluate(font => { document.documentElement.style.fontSize = font; }, mode.font);
    let releaseRun; let releaseList;
    const runGate = new Promise(resolve => { releaseRun = resolve; });
    const listGate = new Promise(resolve => { releaseList = resolve; });
    const runRoute = `**/api/companies/enrichment-runs/${run.id}`;
    const listRoute = /\/api\/companies\?/;
    let deliverFailure = true;
    await page.route(runRoute, async route => {
      const actual = await route.fetch({ url: `${origin}/api/companies/enrichment-runs/${run.id}`, maxRetries: 0 });
      await runGate; await route.fulfill({ response: actual });
    });
    await page.route(listRoute, async route => {
      const url = new URL(route.request().url());
      const actual = await route.fetch({ url: `${origin}${url.pathname}${url.search}`, maxRetries: 0 });
      await listGate;
      if (deliverFailure) await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Controlled background Company list delivery unavailable' }) });
      else await route.fulfill({ response: actual });
    });
    try {
      await page.getByRole('button', { name: 'Refresh run status', exact: true }).click();
      await card.click();
      const dialog = page.getByRole('dialog'); const originalDialog = await dialog.elementHandle();
      releaseRun();
      await expect(dialog.getByRole('status')).toContainText('Last loaded details remain available');
      await expect(dialog).toContainText(saved.ai_description);
      releaseList();
      await expect(dialog.getByRole('alert').filter({ hasText: 'Controlled background' })).toContainText('last loaded Company details');
      expect(await dialog.evaluate((element, prior) => element === prior, originalDialog)).toBe(true);
      const retry = dialog.getByRole('button', { name: 'Retry company list', exact: true });
      await retry.focus();
      const textFits = await retry.evaluate(element => {
        const bounds = element.getBoundingClientRect();
        const range = document.createRange(); range.selectNodeContents(element);
        return [...range.getClientRects()].every(line => line.x >= bounds.x - 1 && line.right <= bounds.right + 1);
      });
      expect(textFits).toBe(true);
      await page.screenshot({ path: `/tmp/company-list-modal-${mode.width}-${mode.forcedColors}.png` });
      await page.keyboard.press('Tab');
      await expect(dialog.getByRole('button', { name: 'Close company details', exact: true })).toBeFocused();
      await page.getByLabel('Search companies').evaluate(element => element.focus());
      expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true);
      await expectBounds(page);
      deliverFailure = false;
      await retry.click();
      await expect(dialog.locator('.company-list-read-notice')).toHaveCount(0);
      await expect(dialog).toContainText(saved.ai_description);
      await expect(dialog).toContainText(failed.error_message);
      expect(await dialog.evaluate((element, prior) => element === prior, originalDialog)).toBe(true);
      await page.keyboard.press('Escape'); await expect(card).toBeFocused();
    } finally {
      releaseRun(); releaseList(); await page.unroute(runRoute); await page.unroute(listRoute);
    }
  }
  expect(methods.every(method => method === 'GET')).toBe(true); expect(errors).toEqual([]);
  expect(await get(page, origin, `/api/companies/${failed.company_id}`)).toEqual(saved);
  expect(await get(page, origin, `/api/companies/enrichment-runs/${run.id}`)).toEqual(run);
  expect(await get(page, origin, `/api/companies/enrichment-runs/${run.id}/items`)).toEqual(items);
  expect(await get(page, origin, '/api/test/company-retry')).toEqual(calls);
});
