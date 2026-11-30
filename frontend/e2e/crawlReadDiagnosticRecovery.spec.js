import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import { setSettingsTextSize } from './settingsReflowAssertions.js';

const taskId = '00000000-0000-0000-0000-00000000000c';
for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Crawl read IDs recover independently at ${width}/${scale * 100}%`, async ({ page, routes }, testInfo) => {
    const api = process.env.PACING_RECOVERY_API;
    test.skip(!api?.includes(':8014'), 'Requires owned Crawl read API/PostgreSQL');
    expect((await (await page.request.get(`${api}/health`)).json()).service).toBe('crawl-read-smoke-api');
    const before = await (await page.request.get(`${api}/api/test/crawl-diagnostic-state`)).json();
    const detail = await (await page.request.get(`${api}/api/crawl-jobs/tasks/${taskId}`)).json();
    expect(detail.run.authority.plan_state).toBe('consumed');
    const phases = { list: 'failure', detail: 'failure', audit: 'failure' };
    const reads = [], commands = [], errors = [];
    const captured = new Set();
    let serial = 0;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET') { commands.push(url.pathname); await route.abort(); return; }
      const stream = url.pathname === '/api/crawl-jobs/tasks' ? 'list'
        : url.pathname === `/api/crawl-jobs/tasks/${taskId}` ? 'detail'
          : url.pathname === `/api/crawl-jobs/${taskId}/events` ? 'audit' : null;
      const phase = phases[stream];
      const result = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(result.status()).toBe(200);
      const id = phase === 'failure' ? `crawl-${stream}-diagnostic-${++serial}-${'exact-id-'.repeat(12)}end` : null;
      reads.push({ path: url.pathname + url.search, stream, phase, id });
      // Successful payloads are actual PostgreSQL/API reads. Failure delivery
      // is controlled and its response-header ID deliberately differs from
      // the generated browser ID, proving the owning failed read is displayed.
      if (id) await route.fulfill({ status: 503, headers: { 'X-Request-ID': id },
        json: { detail: `Controlled ${stream} read unavailable` } });
      else await route.fulfill({ response: result });
    });
    await page.setViewportSize({ width, height: 900 }); await setSettingsTextSize(page, scale);
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      window.crawlDiagnosticCopies = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async value => { window.crawlDiagnosticCopies.push(value); },
      } });
    });
    const alert = stream => page.getByRole('alert', { name: {
      list: 'Task list read', detail: 'Task details read', audit: 'Task audit events read',
    }[stream], exact: true });
    const copy = async stream => {
      const ownAlert = alert(stream), id = await ownAlert.locator('.request-diagnostic code').textContent();
      // StrictMode callback delivery order can differ from accepted ownership.
      // Match the displayed ID to an actual response from its own read stream.
      expect(reads.some(value => value.stream === stream && value.phase === 'failure' && value.id === id)).toBe(true);
      await expect(ownAlert).toContainText(`Diagnostic ID: ${id}`);
      const button = ownAlert.getByRole('button', { name: 'Copy diagnostic ID', exact: true });
      const count = reads.length;
      await button.focus(); await page.keyboard.press('Enter');
      await expect(ownAlert.getByRole('status')).toHaveText('Copied');
      expect((await page.evaluate(() => window.crawlDiagnosticCopies)).at(-1)).toBe(id);
      expect(reads.length).toBe(count);
      const geometry = await button.evaluate(element => ({ width: element.getBoundingClientRect().width,
        height: element.getBoundingClientRect().height }));
      expect(geometry.width).toBeGreaterThanOrEqual(44); expect(geometry.height).toBeGreaterThanOrEqual(44);
      const main = await page.locator('main').evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth }));
      expect(main.scroll).toBeLessThanOrEqual(main.width + 1);
      if (width === 320 && scale === 2 && !captured.has(stream)) {
        await ownAlert.scrollIntoViewIfNeeded();
        await page.screenshot({ path: `/tmp/job-scraper-crawl-diagnostic-${testInfo.project.name}-${stream}.png` });
        captured.add(stream);
      }
    };
    try {
      await page.goto(`/#crawl-tasks?task=${taskId}&source=jobsdb&page=2`);
      const refresh = page.getByRole('button', { name: 'Refresh', exact: true });
      const rows = page.locator('.crawl-task-row'), panel = page.locator('.crawl-tasks-detail');
      await expect(alert('list')).toContainText('Controlled list read unavailable');
      await expect(alert('detail')).toContainText('Controlled detail read unavailable');
      await expect(refresh).toHaveAttribute('aria-busy', 'false');
      expect(reads.filter(value => value.stream === 'list')).toHaveLength(testInfo.project.name === 'development' ? 2 : 1);
      await expect(page.getByText('Tasks unavailable', { exact: true })).toBeVisible();
      await expect(page.getByText('No tasks match these filters.', { exact: true })).toHaveCount(0);
      await copy('list'); await copy('detail');
      const oldDetailId = await alert('detail').locator('.request-diagnostic code').textContent();
      phases.list = 'ready';
      await refresh.focus(); await page.keyboard.press('Enter');
      await expect(rows).toHaveCount(2); await expect(alert('list')).toHaveCount(0);
      await expect(refresh).toHaveAttribute('aria-busy', 'false');
      await expect(alert('detail').locator('.request-diagnostic code')).not.toHaveText(oldDetailId);
      await expect(alert('detail').getByText('Copied', { exact: true })).toHaveCount(0);
      await copy('detail');
      phases.detail = 'ready';
      await refresh.focus(); await page.keyboard.press('Enter');
      await expect(alert('detail')).toHaveCount(0);
      await expect(panel.getByRole('heading', { name: 'Task Details', exact: true })).toBeVisible();
      await expect(panel.locator('.crawl-task-id')).toHaveText(taskId);
      await expect(page.getByText('Page 2 of 2', { exact: true })).toBeVisible();
      const saved = await rows.locator('.crawl-task-id').allTextContents();
      phases.list = phases.detail = 'failure';
      await refresh.focus(); await page.keyboard.press('Enter');
      await expect(alert('list')).toContainText('last successful task snapshot');
      await expect(alert('detail')).toContainText('prior Task Details remain visible');
      await expect(panel.getByRole('heading', { name: 'Task Details', exact: true })).toBeVisible();
      expect(await rows.locator('.crawl-task-id').allTextContents()).toEqual(saved);
      await copy('list'); await copy('detail');
      phases.list = phases.detail = 'ready';
      await refresh.focus(); await page.keyboard.press('Enter');
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(refresh).toHaveAttribute('aria-busy', 'false');
      await expect(refresh).toBeFocused();
      await panel.getByRole('button', { name: 'Audit events', exact: true }).click();
      await expect(alert('audit')).toContainText('Controlled audit read unavailable');
      const events = page.locator('.crawl-task-events li');
      await expect(events).toHaveCount(0);
      await expect(page.getByText('No audit events have been recorded for this task.', { exact: true })).toHaveCount(0);
      await copy('audit');
      phases.audit = 'ready';
      await page.getByRole('button', { name: 'Retry events', exact: true }).click();
      await expect(events).toHaveCount(6); await expect(alert('audit')).toHaveCount(0);
      await events.last().getByText('Event details', { exact: true }).click();
      await expect(events.last().locator('pre')).toContainText('Read fixture event 6');
      phases.audit = 'failure';
      await page.getByRole('button', { name: 'Refresh events', exact: true }).click();
      await expect(alert('audit')).toContainText('previously loaded events remain visible');
      await expect(events).toHaveCount(6); await copy('audit');
      const oldAuditId = await alert('audit').locator('.request-diagnostic code').textContent();
      await page.getByRole('button', { name: 'Retry events', exact: true }).click();
      await expect(alert('audit').locator('.request-diagnostic code')).not.toHaveText(oldAuditId);
      await expect(alert('audit').getByText('Copied', { exact: true })).toHaveCount(0);
      await copy('audit');
      phases.audit = 'ready';
      await page.getByRole('button', { name: 'Retry events', exact: true }).click();
      await expect(alert('audit')).toHaveCount(0); await expect(events).toHaveCount(6);
      await page.getByRole('button', { name: 'Back to task details', exact: true }).click();
      await expect(panel.locator('.crawl-task-id')).toHaveText(taskId);
      expect(new URL(page.url()).hash).toContain('page=2');
      expect(new URL(page.url()).hash).toContain('source=jobsdb');
      await page.reload(); await expect(rows).toHaveCount(2);
      await expect(panel.locator('.crawl-task-id')).toHaveText(taskId);
      await expect(page.getByRole('alert')).toHaveCount(0);
      const geometry = await page.locator('main').evaluate(element => ({ width: element.clientWidth,
        scroll: element.scrollWidth, font: getComputedStyle(document.documentElement).fontSize }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1); expect(geometry.font).toBe(`${16 * scale}px`);
      expect(await (await page.request.get(`${api}/api/test/crawl-diagnostic-state`)).json()).toEqual(before);
      expect(errors).toEqual([]); expect(commands).toEqual([]);
      console.log(JSON.stringify({ width, scale, copied: (await page.evaluate(() => window.crawlDiagnosticCopies)).length,
        storedTables: Object.keys(before).length, realReads: reads.length, commands, geometry }));
    } finally {
      await routes.remove();
    }
  });
}
