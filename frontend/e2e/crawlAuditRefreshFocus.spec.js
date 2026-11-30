import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import { setSettingsTextSize } from './settingsReflowAssertions.js';

const taskId = '00000000-0000-0000-0000-00000000000c';
for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Audit refresh focus survives pending reads at ${width}/${scale * 100}%`, async ({ page, routes }, testInfo) => {
    const api = process.env.PACING_RECOVERY_API;
    test.skip(!api?.includes(':8014'), 'Requires owned Crawl read API/PostgreSQL');
    const before = await (await page.request.get(`${api}/api/test/crawl-diagnostic-state`)).json();
    const actual = await (await page.request.get(`${api}/api/crawl-jobs/${taskId}/events?limit=100`)).json();
    expect(actual.events).toHaveLength(6);
    let phase = 'ready', gate = Promise.resolve(), release, notify;
    const reads = [], commands = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET') { commands.push(url.pathname); await route.abort(); return; }
      const audit = url.pathname === `/api/crawl-jobs/${taskId}/events`;
      const ownPhase = audit ? phase : 'ready';
      const result = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(result.status()).toBe(200);
      reads.push({ path: url.pathname + url.search, phase: ownPhase });
      if (audit && ownPhase !== 'ready') { notify?.(); await gate; }
      if (audit && ownPhase === 'failure') await route.fulfill({ status: 503,
        headers: { 'X-Request-ID': 'audit-focus-delivery' }, json: { detail: 'Audit read temporarily unavailable.' } });
      else await route.fulfill({ response: result });
    });
    const panel = page.locator('.crawl-tasks-detail');
    const refresh = () => page.getByRole('button', { name: 'Refresh events', exact: true });
    const pending = () => page.getByRole('button', { name: 'Loading events…', exact: true });
    const assertEvents = async () => {
      const events = panel.locator('.crawl-task-events li');
      await expect(events).toHaveCount(actual.events.length);
      for (let index = 0; index < actual.events.length; index++) {
        await expect(events.nth(index).locator('strong')).toHaveText(actual.events[index].event_type.replaceAll('_', ' '));
        expect(JSON.parse(await events.nth(index).locator('pre').textContent())).toEqual(actual.events[index].payload);
      }
      await expect(panel.getByText(`Showing ${actual.events.length} of ${actual.total} recorded events (latest 100).`, { exact: true })).toBeVisible();
    };
    const hold = mode => {
      phase = mode;
      gate = new Promise(done => { release = done; });
      return new Promise(done => { notify = done; });
    };
    try {
      await page.setViewportSize({ width, height: 900 }); await setSettingsTextSize(page, scale);
      if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
      await page.goto(`/#crawl-tasks?task=${taskId}&source=jobsdb&page=2`);
      await expect(panel.getByRole('heading', { name: 'Task Details', exact: true })).toBeVisible();
      await panel.getByRole('button', { name: 'Audit events', exact: true }).click();
      await assertEvents();
      const started = hold('refresh');
      await refresh().focus(); await page.keyboard.press('Enter'); await started;
      await expect(pending()).toBeVisible();
      if (width === 1366 && scale === 1) await page.screenshot({ path: testInfo.outputPath('audit-refresh-before-check.png'), fullPage: true });
      console.log(JSON.stringify({ stage: 'held-refresh-focus', width, scale,
        active: await page.evaluate(() => ({ tag: document.activeElement.tagName, text: document.activeElement.textContent.slice(0, 100) })) }));
      await expect(pending()).toBeFocused();
      await expect(pending()).toHaveAttribute('aria-disabled', 'true');
      await expect(pending()).toHaveAttribute('aria-busy', 'true');
      expect(await pending().getAttribute('disabled')).toBeNull();
      await expect(panel.getByRole('status', { name: 'Refreshing audit events. Previously loaded events remain visible.' })).toBeVisible();
      await assertEvents();
      await page.keyboard.press('Enter'); await page.keyboard.press('Space');
      await pending().evaluate(button => { button.click(); button.click(); });
      await pending().scrollIntoViewIfNeeded();
      const box = await pending().boundingBox();
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(await pending().evaluate(button => {
        const rect = button.getBoundingClientRect();
        return button === document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      })).toBe(true);
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      expect(reads.filter(read => read.phase === 'refresh')).toHaveLength(1);
      await expect(pending()).toBeFocused();
      if (width === 320 && scale === 2) await page.screenshot({ path: testInfo.outputPath('audit-refresh-pending.png'), fullPage: true });
      release(); phase = 'ready';
      await expect(refresh()).toBeFocused(); await assertEvents();

      const failed = hold('failure');
      await refresh().focus(); await page.keyboard.press('Enter'); await failed;
      await expect(pending()).toBeFocused();
      await page.keyboard.press('Tab');
      const departed = await page.evaluateHandle(() => document.activeElement);
      expect(await departed.evaluate(element => element.tagName)).toBe('SUMMARY');
      release(); phase = 'ready';
      await expect(panel.getByRole('alert', { name: 'Task audit events read' })).toContainText('Audit read temporarily unavailable.');
      expect(await departed.evaluate(element => element === document.activeElement)).toBe(true);
      await assertEvents();
      const retryStarted = hold('retry');
      await page.getByRole('button', { name: 'Retry events', exact: true }).focus();
      await page.keyboard.press('Enter'); await retryStarted;
      await expect(pending()).toBeFocused();
      await pending().evaluate(button => { button.click(); button.click(); });
      expect(reads.filter(read => read.phase === 'retry')).toHaveLength(1);
      release(); phase = 'ready';
      await expect(refresh()).toBeFocused(); await expect(panel.getByRole('alert')).toHaveCount(0);
      await assertEvents();
      await panel.getByRole('button', { name: 'Back to task details', exact: true }).click();
      expect(new URL(page.url()).hash).toContain('page=2');
      expect(new URL(page.url()).hash).toContain('source=jobsdb');
      await page.reload(); await expect(panel.locator('.crawl-task-id')).toHaveText(taskId);
      const geometry = await page.locator('main').evaluate(element => ({ width: element.clientWidth,
        scroll: element.scrollWidth, rootFont: getComputedStyle(document.documentElement).fontSize }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
      expect(geometry.rootFont).toBe(`${16 * scale}px`);
      expect(await (await page.request.get(`${api}/api/test/crawl-diagnostic-state`)).json()).toEqual(before);
      expect(commands).toEqual([]); expect(errors).toEqual([]);
      console.log(JSON.stringify({ width, scale, storedTables: Object.keys(before).length, reads: reads.length, geometry, commands, errors }));
    } finally { release?.(); await routes.remove(); }
  });
}
