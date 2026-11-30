import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import { setSettingsTextSize } from './settingsReflowAssertions.js';

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Scheduler Source keyboard journey at ${width}/${scale * 100}%`, async ({ page, routes }, testInfo) => {
    const api = process.env.PACING_RECOVERY_API;
    test.skip(!api?.includes(':8014'), 'Requires owned Scheduler API/PostgreSQL');
    const before = await (await page.request.get(`${api}/api/test/crawl-diagnostic-state`)).json();
    let heldSource, failure = false, release, arrived, gate = Promise.resolve();
    const reads = [], commands = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET') { commands.push(url.pathname); await route.abort(); return; }
      const source = url.pathname === '/api/task-control-board' ? url.searchParams.get('source_site') : null;
      const hold = source && source === heldSource, fail = hold && failure;
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      reads.push({ path: url.pathname + url.search, source, held: Boolean(hold), failure: Boolean(fail) });
      if (hold) { arrived(); await gate; }
      if (fail) await route.fulfill({ status: 503, json: { detail: 'Source read temporarily unavailable.' } });
      else await route.fulfill({ response });
    });
    const hold = (source, fails) => {
      heldSource = source; failure = fails;
      gate = new Promise(done => { release = done; });
      return new Promise(done => { arrived = done; });
    };
    const unblock = () => { heldSource = null; release?.(); };
    const board = page.locator('.task-control-board');
    const tabs = board.getByRole('tablist', { name: 'Task Control Source' });
    const sourceTab = name => tabs.getByRole('tab', { name: new RegExp(name) });
    const selectedPanel = () => board.getByRole('tabpanel');
    const next = width <= 900 ? 'ArrowDown' : 'ArrowRight';
    const previous = width <= 900 ? 'ArrowUp' : 'ArrowLeft';
    const assertFocus = async tab => {
      await expect(tab).toBeFocused();
      const geometry = await tab.evaluate(element => {
        const rect = element.getBoundingClientRect(), main = element.closest('main').getBoundingClientRect();
        const style = getComputedStyle(element), hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return { height: rect.height, width: rect.width, left: rect.left, right: rect.right,
          top: rect.top, bottom: rect.bottom, mainTop: main.top, mainBottom: main.bottom,
          viewport: innerWidth, outline: style.outlineStyle, outlineWidth: parseFloat(style.outlineWidth), hit: element.contains(hit) };
      });
      expect(geometry.height).toBeGreaterThanOrEqual(44);
      expect(geometry.left).toBeGreaterThanOrEqual(0);
      expect(geometry.right).toBeLessThanOrEqual(geometry.viewport + 1);
      expect(geometry.top).toBeGreaterThanOrEqual(geometry.mainTop - 1);
      expect(geometry.bottom).toBeLessThanOrEqual(geometry.mainBottom + 1);
      expect(geometry.outline).not.toBe('none');
      expect(geometry.outlineWidth).toBeGreaterThanOrEqual(2);
      expect(geometry.hit).toBe(true);
      return geometry;
    };
    try {
      await page.setViewportSize({ width, height: 900 }); await setSettingsTextSize(page, scale);
      if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce',
        colorScheme: testInfo.project.name === 'development' ? 'light' : 'dark' });
      await page.goto('/#scheduler?source=jobsdb');
      await expect(board.locator('.board-context')).toContainText('JobsDB operations');
      await expect(tabs).toHaveAttribute('aria-orientation', width <= 900 ? 'vertical' : 'horizontal');
      const initialCount = reads.length;
      const jobs = sourceTab('JobsDB'), ct = sourceTab('CTgoodjobs'), offer = sourceTab('OfferToday');
      await board.getByRole('button', { name: 'One-off Run', exact: true }).focus();
      await page.keyboard.press('Tab');
      await assertFocus(jobs);
      await page.keyboard.press(next); await assertFocus(ct);
      await expect(jobs).toHaveAttribute('aria-selected', 'true');
      await expect(page).toHaveURL(/source=jobsdb$/);
      await page.keyboard.press('End'); await assertFocus(offer);
      await page.keyboard.press(next); await assertFocus(jobs);
      await page.keyboard.press(previous); await assertFocus(offer);
      await page.keyboard.press('Home'); await assertFocus(jobs);
      await page.keyboard.press(next); await assertFocus(ct);
      await page.keyboard.press('Tab'); await expect(selectedPanel()).toBeFocused();
      await page.keyboard.press('Shift+Tab'); await assertFocus(jobs);
      expect(reads).toHaveLength(initialCount);
      for (const tab of [jobs, ct, offer]) {
        expect(await tab.evaluate(element => {
          const panel = document.getElementById(element.getAttribute('aria-controls'));
          return panel?.getAttribute('role') === 'tabpanel' && panel.getAttribute('aria-labelledby') === element.id
            && panel.hidden === (element.getAttribute('aria-selected') !== 'true');
        })).toBe(true);
      }

      const oldCt = await ct.elementHandle();
      const failedRead = hold('ctgoodjobs', true);
      await page.keyboard.press(next); await page.keyboard.press('Enter'); await failedRead;
      await expect(ct).toHaveAttribute('aria-selected', 'true');
      await expect(ct).toContainText('Summary unavailable');
      expect(await oldCt.evaluate(element => element.isConnected && element === document.activeElement)).toBe(true);
      await expect(board.locator('.board-context')).toHaveCount(0);
      const pendingCount = reads.length;
      await page.keyboard.press('Enter'); await page.keyboard.press('Space');
      expect(reads).toHaveLength(pendingCount);
      unblock();
      await expect(board.getByRole('alert', { name: 'Scheduler read' })).toContainText('Source read temporarily unavailable.');
      await assertFocus(ct);
      expect(await oldCt.evaluate(element => element.isConnected)).toBe(true);
      await page.keyboard.press('Tab'); await expect(selectedPanel()).toBeFocused();
      await page.keyboard.press('Tab');
      const retry = board.getByRole('button', { name: 'Retry', exact: true });
      await expect(retry).toBeFocused(); await page.keyboard.press('Enter');
      await expect(board.locator('.board-context')).toContainText('CTgoodjobs operations');
      await expect(board.getByRole('button', { name: 'Refresh schedules' })).toBeFocused();
      expect(await oldCt.evaluate(element => element.isConnected)).toBe(true);

      await page.keyboard.press('Shift+Tab'); await expect(selectedPanel()).toBeFocused();
      await page.keyboard.press('Shift+Tab'); await assertFocus(ct);
      const successRead = hold('offertoday', false);
      await page.keyboard.press(next); await page.keyboard.press('Space'); await successRead;
      await assertFocus(offer);
      await page.keyboard.press('Tab'); await expect(selectedPanel()).toBeFocused();
      unblock();
      await expect(board.locator('.board-context')).toContainText('OfferToday operations');
      await expect(selectedPanel()).toBeFocused();
      await page.keyboard.press('Tab');
      const refresh = board.getByRole('button', { name: 'Refresh schedules' });
      await expect(refresh).toBeFocused();
      await page.goBack(); await expect(board.locator('.board-context')).toContainText('CTgoodjobs operations');
      await expect(refresh).toBeFocused();
      await page.goBack(); await expect(board.locator('.board-context')).toContainText('JobsDB operations');
      await page.goForward(); await expect(board.locator('.board-context')).toContainText('CTgoodjobs operations');
      await page.reload(); await expect(board.locator('.board-context')).toContainText('CTgoodjobs operations');

      await board.getByRole('button', { name: 'One-off Run', exact: true }).focus();
      await page.keyboard.press('Tab'); await assertFocus(ct);
      const resizeCount = reads.length;
      await page.setViewportSize({ width: width <= 900 ? 1366 : 760, height: 900 });
      await expect(tabs).toHaveAttribute('aria-orientation', width <= 900 ? 'horizontal' : 'vertical');
      await expect(ct).toBeFocused();
      await page.setViewportSize({ width, height: 900 });
      await expect(tabs).toHaveAttribute('aria-orientation', width <= 900 ? 'vertical' : 'horizontal');
      const geometry = await assertFocus(ct);
      expect(reads).toHaveLength(resizeCount);
      if (width === 320 && scale === 2) await page.screenshot({ path: testInfo.outputPath('source-keyboard-selected-focus.png') });
      expect(await page.locator('main').evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
      expect(await (await page.request.get(`${api}/api/test/crawl-diagnostic-state`)).json()).toEqual(before);
      expect(commands).toEqual([]); expect(errors).toEqual([]);
      await testInfo.attach('source-keyboard-evidence', { body: JSON.stringify({ width, scale,
        storedTables: Object.keys(before).length, reads, geometry, commands, errors }), contentType: 'application/json' });
      console.log(JSON.stringify({ width, scale, storedTables: Object.keys(before).length, reads, geometry, commands, errors }));
    } finally { unblock(); await page.goto('about:blank'); await routes.remove(); }
  });
}
