import { test, expect } from '@playwright/test';

test('loaded Company page recovers run reads and retains actual saved outcomes', async ({ page }) => {
  test.skip(process.env.LIVE_BROWSER_CANARY !== '1', 'Requires loaded frontend and prepared Company outcome canary');
  const target = process.env.VITE_PROXY_TARGET;
  const get = async path => (await (await page.request.get(`${target}${path}`)).json());
  const run = await get('/api/companies/enrichment-runs/current');
  expect(run.status).toBe('completed_with_failures');
  const items = await get(`/api/companies/enrichment-runs/${run.id}/items`);
  const failed = items.items.find(item => item.status === 'failed');
  const saved = await get(`/api/companies/${failed.company_id}`);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let posts = 0;
  await page.route(/^https?:\/\/[^/]+\/api\//, async route => {
    if (route.request().method() === 'POST') posts += 1;
    const original = new URL(route.request().url());
    const response = await route.fetch({ url: `${target}${original.pathname}${original.search}` });
    await route.fulfill({ response });
  });
  const currentRoute = '**/api/companies/enrichment-runs/current';
  await page.route(currentRoute, route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Controlled initial read failure' }) }));
  await page.goto('/#companies');
  await expect(page.getByRole('alert')).toContainText('The latest run status is unavailable');
  const panel = page.getByRole('status', { name: 'Latest Company run' });
  await expect(panel).toHaveCount(0);
  await page.unroute(currentRoute);
  await page.getByRole('button', { name: 'Refresh run status', exact: true }).click();
  await expect(panel).toHaveClass(/warning/);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByLabel('Status', { exact: true }).selectOption('all');
  const card = page.getByRole('button', { name: `Open details for ${saved.name}`, exact: true });
  await expect(card).toContainText('Failed');
  const itemRoute = `**/api/companies/enrichment-runs/${run.id}/items{,?*}`;
  await page.route(itemRoute, route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Controlled item read failure' }) }));
  await page.getByRole('button', { name: 'Refresh run status', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Could not read item results');
  await expect(card).toContainText('Failed');
  for (const width of [1366, 760]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(panel).toContainText('2 succeeded, 1 failed');
    await card.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(saved.ai_description);
    await expect(dialog).toContainText(failed.error_message);
    await expect(dialog).toContainText('Previously saved description is still available.');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/company-outcome-loaded-detail-${width}.png`, fullPage: true });
    await page.getByRole('button', { name: 'Close company details', exact: true }).click();
  }
  await page.unroute(itemRoute);
  await page.getByRole('button', { name: 'Refresh run status', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(posts).toBe(0);
  expect(await get(`/api/companies/enrichment-runs/${run.id}`)).toEqual(run);
  expect(await get(`/api/companies/enrichment-runs/${run.id}/items`)).toEqual(items);
  expect(await get(`/api/companies/${failed.company_id}`)).toEqual(saved);
  expect(errors).toEqual([]);
});
