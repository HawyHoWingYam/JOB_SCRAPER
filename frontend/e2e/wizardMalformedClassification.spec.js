import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';

const validCatalog = {
  source_site: 'jobsdb',
  classifications: [
    { id: 'jobsdb:6281', label: 'Information Technology', native_id: '6281', active: true },
    { id: 'jobsdb:6363', label: 'Sales', native_id: '6363', active: false },
  ],
};

test('rejects malformed classification active flags before review and recovers by GET', async ({ page, routes }) => {
  let categoryReads = 0;
  let reviewRequests = 0;

  await routes.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (pathname === '/api/source-classifications/jobsdb') {
      categoryReads += 1;
      const body = categoryReads === 1
        ? {
          source_site: 'jobsdb',
          classifications: [{ ...validCatalog.classifications[0], active: 'false' }],
        }
        : validCatalog;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      return;
    }
    if (pathname === '/api/automations/reviews') {
      reviewRequests += 1;
      const requestBody = request.postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          input_fingerprint: JSON.stringify(requestBody.configuration),
          automation_id: null,
          authored_scope: requestBody.configuration.scope,
          resolved_scope: { query_target_count: 1 },
          listing_workload: {
            query_target_count: 1,
            page_depth: requestBody.configuration.listing_settings.page_depth,
            estimated_max_pages: requestBody.configuration.listing_settings.page_depth,
            run_page_cap: requestBody.configuration.listing_settings.run_page_cap,
            system_run_page_cap: 5000,
          },
          detail_preview: null,
          schedule_summary: {
            human_summary: 'Daily at 04:00 · Asia/Hong_Kong',
            next_run_at: null,
            timezone: requestBody.configuration.timezone,
          },
          readiness: { status: 'ready', checked_at: '2026-10-11T00:00:00Z', blocking_errors: [], capabilities: {} },
          warnings: [],
        }),
      });
      return;
    }
    await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ detail: `Unmocked API: ${pathname}` }) });
  });

  await page.goto('/#scheduler/automation/new?source=jobsdb');
  const wizard = page.locator('.task-control-wizard');
  await wizard.getByRole('button', { name: /^Discover listings/ }).click();
  await wizard.getByRole('button', { name: 'Continue', exact: true }).click();

  await expect(wizard.getByRole('alert', { name: 'Source category read' })).toContainText('expected boolean');
  await expect(wizard.getByRole('checkbox')).toHaveCount(0);
  expect(reviewRequests).toBe(0);

  await wizard.getByRole('button', { name: 'Retry loading categories', exact: true }).click();
  await wizard.getByRole('button', { name: 'Selected major categories', exact: true }).click();
  const category = wizard.getByRole('checkbox', { name: 'Information Technology', exact: true });
  await expect(category).toBeVisible();
  await category.check();
  expect(categoryReads).toBe(2);
  await wizard.getByRole('button', { name: 'Continue', exact: true }).click();
  await wizard.getByLabel('Page Depth per Query Target').fill('3');
  await wizard.getByLabel('Run Page Cap', { exact: true }).fill('20');
  await wizard.getByRole('textbox', { name: 'Name', exact: true }).fill('Recovered classification review');
  await wizard.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(wizard.getByRole('heading', { name: 'Work to schedule', exact: true })).toBeVisible();
  expect(reviewRequests).toBe(1);
});
