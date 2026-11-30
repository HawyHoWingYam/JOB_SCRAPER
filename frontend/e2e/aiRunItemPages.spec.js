import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
const api = process.env.AI_ITEM_PAGE_API;

for (const [width, scale] of [[1366, 1], [320, 2]]) {
  test(`actual bounded item pages retain navigation and recovery at ${width}px ${scale * 100}%`, async ({ page, request, routes }) => {
    test.skip(!api, 'Requires owned ai_run_item_smoke_api.py');
    const before = await (await request.get(`${api}/api/test/history-state`)).json();
    expect(Object.keys(before)).toHaveLength(19);
    const run = 'owned-paged-run', calls = [], commands = [], responses = [];
    let delivery = 'actual', release, gate;
    await routes.route(/^https?:\/\/[^/]+\/api\//, async (route, req) => {
      const url = new URL(req.url()), path = url.pathname + url.search;
      calls.push(path);
      if (req.method() !== 'GET') {
        commands.push(path); await route.fulfill({ status: 405, json: { detail: 'Read-only item inspection' } }); return;
      }
      const response = await route.fetch({ url: `${api}${path}`, maxRetries: 0 });
      if (url.pathname.endsWith('/items')) {
        const payload = await response.json();
        expect(url.searchParams.get('page')).toBeTruthy();
        expect(payload.items.length).toBeLessThanOrEqual(50);
        expect(payload.page_size).toBe(50); responses.push(payload);
        if (url.searchParams.get('page') === '2' && delivery === 'hold-fail') {
          await gate;
          await route.fulfill({ status: 503, headers: { 'x-request-id': 'requested-page-two' },
            json: { detail: 'Controlled next page read failure' } }); return;
        }
      }
      await route.fulfill({ response });
    });
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(value => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${value * 100}%`;
    }, { once: true }), scale);
    await page.goto(`/#ai?run=${run}`);
    const inspection = page.getByRole('region', { name: `Inspect run ${run}` });
    const rows = inspection.locator('.ai-history-items li');
    const label = name => inspection.getByRole('button', { name, exact: true });
    await expect(rows).toHaveCount(50);
    await expect(inspection.getByText('Page 1 of 3', { exact: true })).toBeVisible();
    const first = await rows.locator('strong').allTextContents();
    const nonItemReads = () => calls.filter(path => !path.includes('/items')).length;
    const initialReads = nonItemReads();
    gate = new Promise(resolve => { release = resolve; }); delivery = 'hold-fail';
    try {
      await label('Next items').focus(); await page.keyboard.press('Enter');
      await expect(label('Next items')).toBeDisabled();
      await expect(inspection.getByText('Page 1 of 3', { exact: true })).toBeVisible();
      expect(await rows.locator('strong').allTextContents()).toEqual(first);
    } finally { release(); }
    await expect(inspection.getByRole('alert')).toContainText('requested-page-two');
    expect(await rows.locator('strong').allTextContents()).toEqual(first);
    delivery = 'actual';
    await label('Retry run items').focus(); await page.keyboard.press('Enter');
    await expect(inspection.getByText('Page 2 of 3', { exact: true })).toBeVisible();
    await expect(inspection.getByRole('alert')).toHaveCount(0);
    const second = await rows.locator('strong').allTextContents();
    expect(second.some(id => first.includes(id))).toBe(false);
    await label('Next items').click();
    await expect(rows).toHaveCount(20);
    await expect(inspection.getByText('Page 3 of 3', { exact: true })).toBeVisible();
    const third = await rows.locator('strong').allTextContents();
    expect(new Set([...first, ...second, ...third]).size).toBe(120);
    await expect(label('Next items')).toBeDisabled();
    await label('Previous items').click();
    await expect(inspection.getByText('Page 2 of 3', { exact: true })).toBeVisible();
    expect(await rows.locator('strong').allTextContents()).toEqual(second);
    expect(nonItemReads()).toBe(initialReads);
    await inspection.getByLabel('Item outcome').selectOption('excluded');
    await expect(rows).toHaveCount(3);
    await expect(inspection.getByRole('status', { name: /^(Loading run|Refreshing run)/ })).toHaveCount(0);
    await expect(label('Next items')).toHaveCount(0);
    expect(calls.at(-1)).toContain('page=1&page_size=50&status=excluded');
    await inspection.getByLabel('Item outcome').selectOption('running');
    await expect(inspection.getByText('No items match this outcome.')).toBeVisible();
    await inspection.getByLabel('Item outcome').selectOption('all');
    await expect(rows).toHaveCount(50);
    await expect(inspection.getByText('Page 1 of 3', { exact: true })).toBeVisible();
    const geometry = await inspection.evaluate(panel => ({
      mainWidth: document.querySelector('main').clientWidth, mainScroll: document.querySelector('main').scrollWidth,
      panelWidth: panel.clientWidth, panelScroll: panel.scrollWidth,
      textSize: getComputedStyle(document.documentElement).fontSize,
    }));
    expect(geometry.textSize).toBe(`${16 * scale}px`);
    expect(geometry.mainScroll).toBeLessThanOrEqual(geometry.mainWidth + 1);
    expect(geometry.panelScroll).toBeLessThanOrEqual(geometry.panelWidth + 1);
    await inspection.getByLabel('Item outcome').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `/tmp/ai-item-pages-${width}-${scale}.png` });
    expect(commands).toEqual([]);
    expect((await (await request.get(`${api}/api/test/history-state`)).json())).toEqual(before);
    console.log(JSON.stringify({ width, scale, itemReads: responses.length, maxResponseRows: Math.max(...responses.map(value => value.items.length)), geometry }));
  });
}
