import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import { setSettingsTextSize } from './settingsReflowAssertions.js';

const taskId = '00000000-0000-0000-0000-00000000000c';
for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Audit response recovery retains evidence at ${width}/${scale * 100}%`, async ({ page, routes }, testInfo) => {
    const api = process.env.PACING_RECOVERY_API;
    test.skip(!api?.includes(':8014'), 'Requires owned Crawl read API/PostgreSQL');
    expect((await (await page.request.get(`${api}/health`)).json()).service).toBe('crawl-read-smoke-api');
    const before = await (await page.request.get(`${api}/api/test/crawl-diagnostic-state`)).json();
    const actual = await (await page.request.get(`${api}/api/crawl-jobs/${taskId}/events?limit=100`)).json();
    expect(actual.events).toHaveLength(6);
    const detail = await (await page.request.get(`${api}/api/crawl-jobs/tasks/${taskId}`)).json();
    expect(detail.run.authority.plan_state).toBe('consumed');
    let phase = 'null';
    let release, delivered, staleDelivered;
    let gate = Promise.resolve();
    const reads = [], commands = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET') { commands.push(url.pathname); await route.abort(); return; }
      const audit = url.pathname === `/api/crawl-jobs/${taskId}/events`;
      const ownPhase = audit ? phase : 'ready';
      const result = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(result.status()).toBe(200);
      const row = { path: url.pathname + url.search, phase: ownPhase };
      reads.push(row);
      if (audit && ownPhase === 'delayed') {
        delivered?.();
        await gate;
        await route.fulfill({ status: 200, json: { events: [null], total: 1 } });
        staleDelivered?.();
      } else if (audit && ownPhase === 'null') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: 'null' });
      } else if (audit && ownPhase === 'mixed') {
        const body = await result.json();
        await route.fulfill({ status: 200, json: { ...body, events: [
          { ...body.events[0], event_type: 'unaccepted_replacement', payload: { message: 'Unaccepted replacement evidence' } },
          { ...body.events[1], event_type: {} },
        ] } });
      } else if (audit && ownPhase === 'count') {
        await route.fulfill({ status: 200, json: { ...(await result.json()), total: -1 } });
      } else await route.fulfill({ response: result });
    });
    await page.setViewportSize({ width, height: 900 }); await setSettingsTextSize(page, scale);
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    const alert = page.getByRole('alert', { name: 'Task audit events read', exact: true });
    const panel = page.locator('.crawl-tasks-detail'), events = page.locator('.crawl-task-events li');
    const assertEvents = async (refreshing = false) => {
      await expect(events).toHaveCount(actual.events.length);
      expect(await events.locator('strong').allTextContents()).toEqual(actual.events.map(event => event.event_type.replaceAll('_', ' ')));
      for (let index = 0; index < actual.events.length; index++) {
        await expect(events.nth(index).locator('p')).toContainText(`#${actual.events[index].sequence_no} ·`);
        expect(JSON.parse(await events.nth(index).locator('pre').textContent())).toEqual(actual.events[index].payload);
      }
      await expect(panel.getByText(`Showing ${actual.events.length} of ${actual.total} recorded events (latest 100).`, { exact: true })).toBeVisible();
      if (!refreshing) await expect(panel.getByRole('status')).toHaveText(`Showing ${actual.events.length} of ${actual.total} recorded events (latest 100).`);
      const labels = await events.locator('strong').evaluateAll(elements => elements.map(element => {
        const parent = element.closest('li').getBoundingClientRect();
        const range = document.createRange(); range.selectNodeContents(element);
        return { text: element.textContent, right: range.getBoundingClientRect().right, edge: parent.right };
      }));
      for (const label of labels) expect(label.right, label.text).toBeLessThanOrEqual(label.edge + 1);
    };
    const invalid = async retained => {
      await expect(alert).toContainText('Audit events could not be read. The server returned an invalid response. Retry events.');
      if (retained) { await expect(alert).toContainText('previously loaded events remain visible'); await assertEvents(); }
      else { await expect(events).toHaveCount(0); await expect(panel.getByRole('status')).toHaveCount(0); }
      await expect(panel.getByText('No audit events have been recorded for this task.', { exact: true })).toHaveCount(0);
      await expect(alert.locator('.request-diagnostic')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Retry events', exact: true })).toBeEnabled();
      const bounds = await panel.evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth }));
      expect(bounds.scroll).toBeLessThanOrEqual(bounds.width + 1);
    };
    const retry = async () => {
      phase = 'ready';
      const button = page.getByRole('button', { name: 'Retry events', exact: true });
      await button.focus(); await page.keyboard.press('Enter');
      await expect(alert).toHaveCount(0); await assertEvents();
      await expect(page.getByRole('button', { name: 'Refresh events', exact: true })).toBeEnabled();
    };
    try {
      await page.goto(`/#crawl-tasks?task=${taskId}&source=jobsdb&page=2`);
      await expect(page.locator('.crawl-task-row')).toHaveCount(2);
      await expect(panel.getByRole('heading', { name: 'Task Details', exact: true })).toBeVisible();
      await panel.getByRole('button', { name: 'Audit events', exact: true }).click();
      await invalid(false); await retry();
      for (const malformed of ['null', 'mixed', 'count']) {
        phase = malformed;
        await page.getByRole('button', { name: 'Refresh events', exact: true }).click();
        await invalid(true);
        await expect(page.getByText('unaccepted replacement', { exact: true })).toHaveCount(0);
        if (malformed === 'mixed' && width === 320 && scale === 2) {
          await alert.scrollIntoViewIfNeeded();
          await page.screenshot({ path: `/tmp/job-scraper-audit-response-${testInfo.project.name}.png` });
        }
        await retry();
      }
      gate = new Promise(done => { release = done; });
      const started = new Promise(done => { delivered = done; });
      const obsoleteFinished = new Promise(done => { staleDelivered = done; });
      phase = 'delayed';
      await page.getByRole('button', { name: 'Refresh events', exact: true }).click();
      await started;
      const pending = page.getByRole('button', { name: 'Loading events…', exact: true });
      await expect(pending).toHaveAttribute('aria-disabled', 'true');
      await expect(pending).toHaveAttribute('aria-busy', 'true');
      expect(await pending.getAttribute('disabled')).toBeNull();
      await expect(panel.getByRole('status', { name: 'Refreshing audit events. Previously loaded events remain visible.' })).toBeVisible();
      await assertEvents(true);
      await page.getByRole('button', { name: 'Back to task details', exact: true }).click();
      phase = 'ready';
      await expect(panel.locator('.crawl-task-id')).toHaveText(taskId);
      await panel.getByRole('button', { name: 'Audit events', exact: true }).click();
      await assertEvents();
      release();
      await obsoleteFinished;
      await expect(alert).toHaveCount(0); await assertEvents();
      await page.getByRole('button', { name: 'Back to task details', exact: true }).click();
      expect(new URL(page.url()).hash).toContain('page=2');
      expect(new URL(page.url()).hash).toContain('source=jobsdb');
      await page.reload();
      await expect(page.locator('.crawl-task-row')).toHaveCount(2);
      await expect(panel.locator('.crawl-task-id')).toHaveText(taskId);
      await expect(page.getByRole('alert')).toHaveCount(0);
      const geometry = await page.locator('main').evaluate(element => ({ width: element.clientWidth,
        scroll: element.scrollWidth, font: getComputedStyle(document.documentElement).fontSize }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1); expect(geometry.font).toBe(`${16 * scale}px`);
      expect(await (await page.request.get(`${api}/api/test/crawl-diagnostic-state`)).json()).toEqual(before);
      expect(errors).toEqual([]); expect(commands).toEqual([]);
      expect(reads.filter(row => row.path.includes('/events?') && row.phase === 'null')).toHaveLength(testInfo.project.name === 'development' ? 3 : 2);
      expect(reads.filter(row => row.path.includes('/events?') && row.phase === 'mixed')).toHaveLength(1);
      expect(reads.filter(row => row.path.includes('/events?') && row.phase === 'count')).toHaveLength(1);
      console.log(JSON.stringify({ width, scale, storedTables: Object.keys(before).length, realReads: reads.length, geometry, commands, errors }));
    } finally {
      release?.();
      await routes.remove();
    }
  });
}
