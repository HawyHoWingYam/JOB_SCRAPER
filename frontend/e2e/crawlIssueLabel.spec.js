import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { board } from './scheduler/fixtures';
import { listingTask, normalizedTaskDetail } from './scheduler/crawlFixtures';

for (const [width, scale] of [[1366, 1], [1366, 2], [760, 1], [760, 2], [320, 1], [320, 2]]) {
  test(`Crawl Issue context from Scheduler at ${width}px ${scale * 100}%`, async ({ page, routes }) => {
    const summary = 'Retained executor diagnostic.';
    let currentIssue, failList = false;
    const commands = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const req = route.request(), path = new URL(req.url()).pathname;
      if (req.method() !== 'GET') { commands.push(path); await route.abort(); return; }
      if (path === '/api/task-control-board') {
        await route.fulfill({ json: { ...board, active_runs: [{ ...board.active_runs[0], issue: currentIssue }] } });
      } else if (path === '/api/crawl-jobs/tasks') {
        await route.fulfill(failList ? { status: 503, json: { detail: 'Controlled Issue list read unavailable.' } } : {
          json: { items: [{ ...listingTask, crawl_job_id: 'task-1' }], total: 1, page: 1, page_size: 10, refreshed_at: listingTask.updated_at },
        });
      } else if (path.endsWith('/events')) {
        await route.fulfill({ json: { events: [{ id: 1, sequence_no: 1, event_type: 'crawl.failed', payload: { error: summary, code: currentIssue.code }, created_at: listingTask.updated_at }], total: 1 } });
      } else if (path === '/api/crawl-jobs/tasks/task-1') {
        await route.fulfill({ json: { ...normalizedTaskDetail({ id: 'task-1' }), issue: currentIssue } });
      } else { await route.fulfill({ status: 404, json: { detail: `Unmocked API: ${path}` } }); }
    });
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${16 * scale}px`;
    }, { once: true }), scale);
    for (const [issueClass, code, label] of [['infrastructure_failure', null, 'Execution issue'], ['infrastructure_failure', '0', '0'], ['constructor', null, 'Task issue']]) {
      currentIssue = { issue_class: issueClass, code, stage: 'listing', summary };
      await page.goto('/#scheduler?source=jobsdb');
      await expect(page.locator('.active-run-card .board-warning')).toHaveText(`${label}: ${summary}`);
      await page.getByRole('button', { name: 'View task', exact: true }).click();
      const panel = page.locator('.crawl-tasks-detail');
      const issue = panel.locator('.crawl-tasks-detail-block > p').filter({ hasText: summary });
      await expect(panel.locator('.crawl-task-id')).toHaveText('task-1');
      await expect(issue).toHaveText(`${label} · ${summary}`);
      await panel.getByRole('button', { name: 'Audit events', exact: true }).click();
      const event = page.locator('.crawl-task-events li').last();
      await event.getByText('Event details', { exact: true }).click();
      expect(JSON.parse(await event.locator('pre').textContent())).toEqual({ error: summary, code });
      await page.reload();
      await event.getByText('Event details', { exact: true }).click();
      expect(JSON.parse(await event.locator('pre').textContent())).toEqual({ error: summary, code });
      await page.getByRole('button', { name: 'Back to task details', exact: true }).click();
      await expect(issue).toHaveText(`${label} · ${summary}`);
      failList = true;
      const refresh = page.locator('.crawl-tasks-refresh');
      await refresh.focus(); await page.keyboard.press('Enter');
      await expect(page.getByRole('alert').filter({ hasText: 'Controlled Issue list read unavailable.' })).toBeVisible();
      await expect(issue).toHaveText(`${label} · ${summary}`);
      failList = false;
      await refresh.focus(); await page.keyboard.press('Enter');
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(refresh).toHaveAttribute('aria-busy', 'false');
      await issue.scrollIntoViewIfNeeded();
      await expect(issue).toBeInViewport({ ratio: 1 });
      const geometry = await page.locator('.app-main').evaluate(main => ({ width: main.clientWidth, scroll: main.scrollWidth }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
    }
    expect(commands).toEqual([]); expect(errors).toEqual([]);
  });
}
