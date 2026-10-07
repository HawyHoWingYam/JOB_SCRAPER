import { expect, test } from '@playwright/test';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'wait' }); });

for (const width of [1366, 760]) {
  test(`actual persisted Crawl task reads and audit return remain usable at ${width}px`, async ({ page }) => {
    test.skip(!process.env.CRAWL_READ_API, 'Requires explicitly selected readonly local API');
    const api = new URL(process.env.CRAWL_READ_API);
    expect(api.hostname).toBe('127.0.0.1');
    expect(api.port).toBe('8000');
    const response = await page.request.get(`${api.origin}/api/crawl-jobs/tasks?page=1&page_size=10`);
    expect(response.ok()).toBe(true);
    const list = await response.json();
    expect(list.items.length).toBeGreaterThan(0);
    const id = list.items[0].crawl_job_id;
    const direct = await page.request.get(`${api.origin}/api/crawl-jobs/tasks/${id}`);
    expect(direct.ok()).toBe(true);
    const detail = await direct.json();
    const reads = [];
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request();
      expect(request.method()).toBe('GET');
      const url = new URL(request.url());
      expect(url.pathname.startsWith('/api/crawl-jobs/')).toBe(true);
      reads.push(url.pathname);
      // The loaded frontend proxy targets the actual backend-api:8000.
      // Preserve the browser request lifecycle, including React cancellation.
      await route.continue();
    });
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/#crawl-tasks?task=${id}`);
    const panel = page.locator('.crawl-tasks-detail');
    await expect(panel.getByRole('heading', { name: 'Task Details', exact: true })).toBeVisible();
    await expect(panel.locator('.crawl-task-id')).toHaveText(id);
    await expect(panel.locator('.crawl-tasks-detail-grid').first().locator('dd').nth(1)).toHaveText(detail.run.source_site);
    await expect(panel.getByRole('heading', { name: 'Immutable authority', exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'Audit events', exact: true }).click();
    await expect(page).toHaveURL(/view=events/);
    await expect(page.getByRole('heading', { name: 'Audit events', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Back to task details', exact: true }).click();
    await expect(panel.locator('.crawl-task-id')).toHaveText(id);
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(panel.getByRole('heading', { name: 'Task Details', exact: true })).toBeVisible();
    expect(reads).toContain(`/api/crawl-jobs/tasks/${id}`);
    expect(reads).toContain(`/api/crawl-jobs/${id}/events`);
    expect(errors).toEqual([]);
  });
}
