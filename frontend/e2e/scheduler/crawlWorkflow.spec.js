import { test, expect } from '@playwright/test';
import { interceptScheduler } from './fixtures';
import { interceptCrawl } from './crawlFixtures';

for (const width of [1366, 1440, 760]) {
  test(`Crawl task context, audit retry and cancellation acknowledgement at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await interceptScheduler(page);
    const { requests, allowEvents, acknowledgeCancellation } = await interceptCrawl(page);
    await page.goto('/#crawl-tasks?task=linked-task&status=running&source=jobsdb&page=2');
    await expect(page.getByRole('heading', { name: 'Task Details', exact: true })).toBeVisible();
    await expect(page.getByText('This task is outside the current list page or filters.')).toBeVisible();
    await page.getByRole('button', { name: 'Audit events', exact: true }).click();
    await expect(page).toHaveURL(/view=events/);
    await expect(page.getByRole('button', { name: 'Retry events' })).toBeVisible();
    allowEvents();
    await page.getByRole('button', { name: 'Retry events' }).click();
    await expect(page.getByText('crawl.started', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Audit events', exact: true })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Status', exact: true })).toHaveValue('running');
    await page.getByRole('button', { name: 'Back to task details' }).click();
    await expect(page).toHaveURL(/page=2/);
    await page.getByRole('button', { name: 'Cancel Crawl Job', exact: true }).click();
    await page.getByRole('button', { name: 'Request cancellation', exact: true }).click();
    await expect(page.getByText('Cancellation requested. Waiting for backend')).toBeVisible();
    acknowledgeCancellation();
    await expect(page.locator('.crawl-tasks-detail dd').filter({ hasText: /^cancelled$/ })).toBeVisible();
    expect(requests.filter(request => request.path.endsWith('/cancel'))).toHaveLength(1);
    expect(errors).toEqual([]);
    await page.locator('.app-main').evaluate(element => { element.scrollTop = 0; });
    await page.screenshot({ path: `/tmp/job-scraper-crawl-${width}.png`, fullPage: true });
  });
}

test('Scheduler View logs opens the exact task audit view', async ({ page }) => {
  await interceptScheduler(page);
  const { allowEvents } = await interceptCrawl(page);
  await page.goto('/#scheduler');
  await page.getByRole('button', { name: 'View logs', exact: true }).click();
  await expect(page).toHaveURL(/task=task-1&view=events/);
  await expect(page.getByRole('heading', { name: 'Audit events', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry events' })).toBeVisible();
    allowEvents();
    await page.getByRole('button', { name: 'Retry events' }).click();
  await expect(page.getByText('crawl.started', { exact: true })).toBeVisible();
});

for (const width of [1366, 760]) {
  test(`Crawl pagination recovers shrinking and empty totals at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await interceptScheduler(page);
    const { allowEvents, setTaskTotal } = await interceptCrawl(page);
    allowEvents();
    await page.goto('/#crawl-tasks?task=linked-task&view=events&status=running&source=jobsdb&page=3');
    await expect(page.getByText('Page 3 of 3', { exact: true })).toBeVisible();
    await expect(page.getByText('crawl.started', { exact: true })).toBeVisible();
    setTaskTotal(20);
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(page.getByText('Page 2 of 2', { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/page=2/);
    await expect(page).toHaveURL(/task=linked-task/);
    await expect(page).toHaveURL(/view=events/);
    await expect(page.getByText('No tasks match these filters.', { exact: true })).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('Page 2 of 2', { exact: true })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Status', exact: true })).toHaveValue('running');
    await expect(page.getByRole('combobox', { name: 'Source Site', exact: true })).toHaveValue('jobsdb');
    await expect(page.getByText('crawl.started', { exact: true })).toBeVisible();
    setTaskTotal(0);
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(page.getByText('Page 1 of 1', { exact: true })).toBeVisible();
    await expect(page.getByText('No tasks match these filters.', { exact: true })).toBeVisible();
    expect(new URL(page.url()).hash).not.toContain('page=');
    await expect(page.getByRole('heading', { name: 'Audit events', exact: true })).toBeVisible();
    expect(errors).toEqual([]);
    await page.screenshot({ path: `/tmp/job-scraper-crawl-pagination-${width}.png`, fullPage: true });
  });
}

test('A same-turn audit navigation survives a retained shrinking response', async ({ page }) => {
  await interceptScheduler(page);
  const { allowEvents } = await interceptCrawl(page, { total: 20 });
  allowEvents();
  await page.addInitScript(() => {
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const response = await originalFetch(...args);
      const url = new URL(String(args[0]), window.location.origin);
      if (url.pathname === '/api/crawl-jobs/tasks' && url.searchParams.get('page') === '3') {
        const payload = await response.json();
        return new Promise(resolve => {
          window.releaseCrawlListRead = () => resolve(new Response(JSON.stringify(payload), {
            status: response.status, headers: { 'Content-Type': 'application/json' },
          }));
        });
      }
      return response;
    };
  });
  await page.goto('/#crawl-tasks?task=linked-task&page=3');
  await page.waitForFunction(() => typeof window.releaseCrawlListRead === 'function');
  await page.evaluate(() => {
    window.location.hash = '#crawl-tasks?task=new-task&view=events&page=3';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    window.releaseCrawlListRead();
  });
  await expect(page.getByText('Page 2 of 2', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/task=new-task/);
  await expect(page).toHaveURL(/view=events/);
  await expect(page.getByRole('heading', { name: 'Audit events', exact: true })).toBeVisible();
});
