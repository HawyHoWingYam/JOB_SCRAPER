import { expect } from '@playwright/test';
import { test } from './routeLifecycle';

const api = process.env.CRAWL_OWNED_READ_API;
const taskId = '00000000-0000-0000-0000-00000000000c';
const retainedId = '00000000-0000-0000-0000-00000000000b';
const failedId = '00000000-0000-0000-0000-00000000000a';

for (const [width, scale] of [[1366, 1], [1366, 2], [760, 1], [760, 2], [320, 1], [320, 2]]) {
  test(`owned Crawl list/detail/audit recovery at ${width}px ${scale * 100}%`, async ({ page, request, routes }) => {
    test.skip(!api, 'Requires explicitly selected owned Crawl read API.');
    expect(new URL(api).origin).toBe('http://127.0.0.1:8076');
    const before = await (await request.get(`${api}/api/test/crawl-read-state`)).json();
    const detail = await (await request.get(`${api}/api/crawl-jobs/tasks/${taskId}`)).json();
    expect(detail.run.authority.authority_kind).toBe('dispatch_plan');
    expect(detail.run.authority.plan_state).toBe('consumed');
    expect(detail.issue).toBeNull();
    const reads = [], commands = [], errors = [], releases = [];
    let phase = 'ready', gate = Promise.resolve(), release;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const url = new URL(route.request().url());
      if (route.request().method() !== 'GET') {
        commands.push(url.pathname); await route.abort(); return;
      }
      reads.push(url.pathname + url.search);
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      if (url.pathname === '/api/crawl-jobs/tasks') {
        const delivery = phase, ownedGate = gate;
        await ownedGate;
        if (delivery === 'failure') {
          await route.fulfill({ status: 503, json: { detail: 'Controlled Crawl list delivery unavailable.' } });
          return;
        }
      }
      await route.fulfill({ response });
    });
    try {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = `${16 * scale}px`;
      }, { once: true }), scale);
      await page.goto(`/#crawl-tasks?task=${taskId}&source=jobsdb`);
      const rows = page.locator('.crawl-task-row');
      const refresh = page.locator('.crawl-tasks-refresh');
      const panel = page.locator('.crawl-tasks-detail');
      await expect(rows).toHaveCount(10);
      await expect(page.getByText('Page 1 of 2', { exact: true })).toBeVisible();
      await expect(refresh).toHaveAttribute('aria-busy', 'false');
      await expect(panel.getByRole('heading', { name: 'Task Details', exact: true })).toBeVisible();
      await expect(panel.locator('.crawl-task-id')).toHaveText(taskId);
      await expect(panel.getByRole('heading', { name: 'Issue', exact: true })).toHaveCount(0);
      await expect(rows.first().locator('.crawl-task-issue')).toHaveCount(0);
      const saved = await rows.locator('.crawl-task-id').allTextContents();
      await panel.getByRole('button', { name: 'Audit events', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Audit events', exact: true })).toBeVisible();
      const events = page.locator('.crawl-task-events li');
      await expect(events).toHaveCount(6);
      await expect(events.last().locator('strong')).toHaveText('crawl.completed');
      await expect(events.last().locator('p')).toContainText('#6');
      await events.last().getByText('Event details', { exact: true }).click();
      await expect(events.last().locator('pre')).toContainText('Read fixture event 6');
      await page.reload();
      await expect(events).toHaveCount(6);
      await expect(events.last().locator('p')).toContainText('#6');
      await page.getByRole('button', { name: 'Back to task details', exact: true }).click();
      await expect(panel.locator('.crawl-task-id')).toHaveText(taskId);
      await expect(refresh).toHaveAttribute('aria-busy', 'false');

      phase = 'failure';
      gate = new Promise(resolve => { release = resolve; releases.push(resolve); });
      await refresh.focus(); await page.keyboard.press('Enter');
      await expect(refresh).toHaveAttribute('aria-busy', 'true');
      expect(await rows.locator('.crawl-task-id').allTextContents()).toEqual(saved);
      await expect(refresh).toBeFocused();
      release();
      await expect(page.getByRole('alert').filter({ hasText: 'Controlled Crawl list delivery unavailable.' })).toBeVisible();
      await expect(refresh).toHaveAttribute('aria-busy', 'false');
      expect(await rows.locator('.crawl-task-id').allTextContents()).toEqual(saved);
      phase = 'ready';
      await refresh.focus(); await page.keyboard.press('Enter');
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(refresh).toHaveAttribute('aria-busy', 'false');
      await expect(panel.locator('.crawl-task-id')).toHaveText(taskId);
      await page.reload();
      await expect(rows).toHaveCount(10);
      await expect(panel.locator('.crawl-task-id')).toHaveText(taskId);
      await expect(page.getByRole('combobox', { name: 'Source Site', exact: true })).toHaveValue('jobsdb');
      await expect(panel.getByRole('heading', { name: 'Issue', exact: true })).toHaveCount(0);
      await page.getByTestId(`crawl-task-row-${retainedId}`).click();
      await expect(panel.locator('.crawl-task-id')).toHaveText(retainedId);
      await expect(panel.getByRole('heading', { name: 'Issue', exact: true })).toBeVisible();
      await expect(panel.locator('.crawl-tasks-detail-block > p').filter({ hasText: 'Retained detail write failure' })).toHaveText('infrastructure_failure · Retained detail write failure');
      await expect(panel).not.toContainText('Normal completion notice');
      await expect(page.getByTestId(`crawl-task-row-${retainedId}`)).toContainText('Retained detail write failure');
      await panel.getByRole('button', { name: 'Audit events', exact: true }).click();
      await expect(events).toHaveCount(6);
      await events.last().getByText('Event details', { exact: true }).click();
      await expect(events.last().locator('pre')).toContainText('Normal completion notice');
      await page.getByRole('button', { name: 'Back to task details', exact: true }).click();
      await expect(panel.locator('.crawl-task-id')).toHaveText(retainedId);
      await page.reload();
      await expect(panel.getByRole('heading', { name: 'Issue', exact: true })).toBeVisible();
      await expect(panel).toContainText('Retained detail write failure');
      const retainedIssue = panel.locator('.crawl-tasks-detail-block > p').filter({ hasText: 'Retained detail write failure' });
      await retainedIssue.scrollIntoViewIfNeeded();
      await expect(retainedIssue).toBeInViewport({ ratio: 1 });
      const geometry = await page.locator('.app-main').evaluate(main => ({ width: main.clientWidth, scroll: main.scrollWidth }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
      await page.screenshot({ path: `/tmp/job-scraper-crawl-issue-${test.info().project.name}-${width}-${scale}.png`, fullPage: true });
      await page.getByTestId(`crawl-task-row-${failedId}`).click();
      await expect(panel.locator('.crawl-task-id')).toHaveText(failedId);
      await expect(panel).toContainText('Database connection interrupted');
      await expect(panel).not.toContainText('Terminal failure notice');
      const board = await (await request.get(`${api}/api/task-control-board?source_site=jobsdb`)).json();
      expect(board.needs_attention.filter(item => item.entity_kind === 'run').map(item => [item.entity_id, item.summary])).toEqual([[failedId, 'Database connection interrupted']]);
      await page.getByTestId(`crawl-task-row-${taskId}`).click();
      await expect(panel.locator('.crawl-task-id')).toHaveText(taskId);
      await expect(panel.getByRole('heading', { name: 'Issue', exact: true })).toHaveCount(0);
      expect(reads.some(path => path === `/api/crawl-jobs/tasks/${taskId}`)).toBe(true);
      expect(reads.some(path => path.startsWith(`/api/crawl-jobs/${taskId}/events`))).toBe(true);
      expect(commands).toEqual([]); expect(errors).toEqual([]);
      await routes.remove();
      expect(await (await request.get(`${api}/api/test/crawl-read-state`)).json()).toEqual(before);
      await page.screenshot({ path: `/tmp/job-scraper-crawl-read-${test.info().project.name}-${width}-${scale}.png`, fullPage: true });
      console.log(JSON.stringify({ width, scale, rows: saved.length, authority: detail.run.authority.authority_kind,
        reads: reads.length, commands, geometry }));
    } finally {
      releases.forEach(resolve => resolve());
    }
  });
}
