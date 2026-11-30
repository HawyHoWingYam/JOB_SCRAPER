import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import { setSettingsTextSize } from './settingsReflowAssertions.js';

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Scheduler read recovery keeps focus at ${width}/${scale * 100}%`, async ({ page, routes }, testInfo) => {
    const api = process.env.PACING_RECOVERY_API;
    test.skip(!api?.includes(':8014'), 'Requires owned Scheduler read API/PostgreSQL');
    const before = await (await page.request.get(`${api}/api/test/crawl-diagnostic-state`)).json();
    const actual = await (await page.request.get(`${api}/api/task-control-board?source_site=jobsdb`)).json();
    let phase = 'initial-failure', gate = Promise.resolve(), release, notify;
    const reads = [], commands = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET') { commands.push(url.pathname); await route.abort(); return; }
      const ownPhase = phase;
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      reads.push({ path: url.pathname + url.search, phase: ownPhase });
      if (!['ready', 'initial-failure'].includes(ownPhase)) { notify?.(); await gate; }
      if (ownPhase.endsWith('failure')) await route.fulfill({ status: 503, json: { detail: 'Scheduler read temporarily unavailable.' } });
      else await route.fulfill({ response });
    });
    const hold = mode => {
      phase = mode;
      gate = new Promise(done => { release = done; });
      return new Promise(done => { notify = done; });
    };
    const board = page.locator('.task-control-board');
    const controls = board.locator('.board-read-controls');
    const stableButton = () => controls.getByRole('button');
    const assertPending = async (retained, element) => {
      await expect(stableButton()).toBeFocused();
      await expect(stableButton()).toHaveAttribute('aria-disabled', 'true');
      await expect(stableButton()).toHaveAttribute('aria-busy', 'true');
      expect(await element.evaluate(button => button === document.activeElement && button.isConnected && !button.disabled)).toBe(true);
      await expect(controls.getByRole('status', { name: retained
        ? 'Refreshing schedules and runs. Previous operations remain visible.'
        : 'Loading schedules and runs…' })).toBeVisible();
      await stableButton().scrollIntoViewIfNeeded();
      const box = await stableButton().boundingBox();
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(await stableButton().evaluate(button => {
        const rect = button.getBoundingClientRect();
        return button === document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      })).toBe(true);
      await page.keyboard.press('Enter'); await page.keyboard.press('Space');
      await stableButton().evaluate(button => { button.click(); button.click(); });
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    };
    try {
      await page.setViewportSize({ width, height: 900 }); await setSettingsTextSize(page, scale);
      if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
      await page.goto('/#scheduler?source=jobsdb');
      await expect(stableButton()).toHaveText('Retry');
      await expect(board.getByRole('alert')).toContainText('Scheduler read temporarily unavailable.');
      const element = await stableButton().elementHandle();
      const initial = hold('initial-retry');
      await stableButton().focus(); await page.keyboard.press('Enter'); await initial;
      await assertPending(false, element);
      expect(reads.filter(read => read.phase === 'initial-retry')).toHaveLength(1);
      release(); phase = 'ready';
      await expect(stableButton()).toHaveText('Refresh schedules');
      await expect(stableButton()).toBeFocused();
      expect(await element.evaluate(button => button.isConnected && button === document.activeElement)).toBe(true);
      await expect(board.locator('.active-run-card')).toHaveCount(actual.active_runs.length);
      await expect(board.getByRole('alert')).toHaveCount(0);
      const updated = await board.locator('.board-context').textContent();

      const failed = hold('refresh-failure');
      await page.keyboard.press('Enter'); await failed;
      await assertPending(true, element);
      await expect(board.locator('.active-run-card')).toHaveCount(actual.active_runs.length);
      await expect(board.locator('.board-context')).toHaveText(updated);
      expect(reads.filter(read => read.phase === 'refresh-failure')).toHaveLength(1);
      await page.keyboard.press('Tab');
      const chosen = await page.evaluateHandle(() => document.activeElement);
      expect(await chosen.evaluate(element => element.tagName)).toBe('BUTTON');
      release(); phase = 'ready';
      await expect(stableButton()).toHaveText('Retry refresh');
      await expect(board.getByRole('alert')).toContainText('Showing the last successful update.');
      expect(await chosen.evaluate(element => element === document.activeElement)).toBe(true);

      const retry = hold('retained-retry');
      await stableButton().focus(); await page.keyboard.press('Enter'); await retry;
      await assertPending(true, element);
      expect(reads.filter(read => read.phase === 'retained-retry')).toHaveLength(1);
      if (width === 320 && scale === 2) await page.screenshot({ path: testInfo.outputPath('scheduler-retry-pending.png') });
      release(); phase = 'ready';
      await expect(stableButton()).toHaveText('Refresh schedules');
      await expect(stableButton()).toBeFocused();
      await expect(board.getByRole('alert')).toHaveCount(0);

      await board.getByRole('tab', { name: /CTgoodjobs/ }).click();
      await expect(board.locator('.board-context')).toContainText('CTgoodjobs operations');
      await expect(page).toHaveURL(/source=ctgoodjobs/);
      await page.reload();
      await expect(board.locator('.board-context')).toContainText('CTgoodjobs operations');
      const geometry = await page.locator('main').evaluate(element => ({ width: element.clientWidth,
        scroll: element.scrollWidth, rootFont: getComputedStyle(document.documentElement).fontSize }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
      expect(geometry.rootFont).toBe(`${16 * scale}px`);
      expect(await (await page.request.get(`${api}/api/test/crawl-diagnostic-state`)).json()).toEqual(before);
      expect(commands).toEqual([]); expect(errors).toEqual([]);
      console.log(JSON.stringify({ width, scale, storedTables: Object.keys(before).length,
        reads, geometry, focusIdentity: true, commands, errors }));
    } finally { release?.(); await routes.remove(); }
  });
}
