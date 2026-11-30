import { expect } from '@playwright/test';
import { test } from './routeLifecycle';

const baseApi = process.env.COMPANY_RUN_HEADING_API;
const viewports = [1366, 760, 320].flatMap(width => [1, 2].map(scale => ({ width, scale })));

for (const { width, scale } of viewports) {
  test(`actual Company run heading and recovery at ${width}px ${scale * 100}%`, async ({ page, routes }, info) => {
    test.skip(!baseApi, 'Requires four explicitly owned populated Company APIs');
    const origin = new URL(baseApi);
    origin.port = String(Number(origin.port) + (info.project.name === 'loaded' ? 2 : 0) + (width === 320 ? 1 : 0));
    const api = origin.origin, commands = [], errors = [], itemReads = [];
    const get = async path => {
      const response = await page.request.get(`${api}${path}`);
      expect(response.ok()).toBe(true); return response.json();
    };
    const run = await get('/api/companies/enrichment-runs/current');
    expect(run.status).toBe('completed_with_failures');
    await get('/api/capabilities');
    const list = await get('/api/companies?status=all&page=1&page_size=25');
    const items = await get(`/api/companies/enrichment-runs/${run.id}/items`);
    const failed = items.items.find(item => item.status === 'failed' && list.items.some(company => company.id === item.company_id));
    const saved = list.items.find(company => company.id === failed.company_id);
    const snapshot = await get('/api/test/company-description-state');
    expect(Object.keys(snapshot)).toHaveLength(44);
    let failList = false, failItems = false;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET') commands.push(request.method());
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(response.ok()).toBe(true);
      if (url.pathname.endsWith('/items')) {
        const ids = url.searchParams.getAll('company_ids');
        expect(ids.length).toBeGreaterThan(0); expect(ids.length).toBeLessThanOrEqual(25);
        itemReads.push(ids);
        if (failItems) { await route.fulfill({ status: 503, json: { detail: 'Controlled heading item read failure' } }); return; }
      }
      if (url.pathname === '/api/companies' && failList) {
        await route.fulfill({ status: 503, json: { detail: 'Controlled heading list read failure' } }); return;
      }
      await route.fulfill({ response });
    });
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true }), scale);
    await page.goto('/#companies');
    const panel = page.getByRole('status', { name: 'Latest Company run', exact: true });
    await expect(panel.locator('strong')).toHaveText('Completed With Failures');
    await expect(panel).toHaveClass(/warning/);
    const measure = () => panel.evaluate(element => {
      const nodes = [...element.querySelectorAll('.companies-progress-header span, strong, p')];
      const broken = [], outside = [];
      for (const element of nodes) {
        const box = element.getBoundingClientRect();
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          for (const match of node.textContent.matchAll(/\S+/g)) {
            const range = document.createRange();
            range.setStart(node, match.index); range.setEnd(node, match.index + match[0].length);
            const rects = [...range.getClientRects()].filter(rect => rect.width && rect.height);
            if (new Set(rects.map(rect => Math.round(rect.top))).size > 1) broken.push(match[0]);
            if (rects.some(rect => rect.left < box.left - 1 || rect.right > box.right + 1)) outside.push(match[0]);
          }
        }
      }
      const main = element.closest('main'), style = getComputedStyle(element);
      return { mainClient: main.clientWidth, mainScroll: main.scrollWidth, panelClient: element.clientWidth,
        panelScroll: element.scrollWidth, padding: parseFloat(style.paddingLeft), broken, outside,
        headingFont: parseFloat(getComputedStyle(element.querySelector('strong')).fontSize),
        summaryFont: parseFloat(getComputedStyle(element.querySelector('.companies-progress-summary')).fontSize) };
    });
    const verify = async () => {
      const geometry = await measure();
      expect(geometry.broken, JSON.stringify(geometry)).toEqual([]);
      expect(geometry.outside).toEqual([]);
      expect(geometry.mainScroll).toBeLessThanOrEqual(geometry.mainClient + 1);
      expect(geometry.panelScroll).toBeLessThanOrEqual(geometry.panelClient + 1);
      expect(geometry.headingFont).toBe(18 * scale);
      expect(geometry.summaryFont).toBe(14 * scale);
      return geometry;
    };
    const initialGeometry = await verify();
    await page.getByLabel('Status', { exact: true }).selectOption('all');
    const card = page.getByRole('button', { name: `Open details for ${saved.name}`, exact: true });
    await expect(card).toContainText('Failed');
    const input = page.getByRole('textbox', { name: 'Search companies', exact: true });
    await input.fill(saved.name); await input.press('Enter');
    await expect(page.locator('.company-card')).toHaveCount(1);
    await expect(card).toContainText('Failed');
    await input.fill('Later heading recovery draft');
    failList = true;
    await page.getByRole('button', { name: 'Refresh companies', exact: true }).click();
    await expect(page.getByRole('alert', { name: 'Company list read error' })).toContainText('Controlled heading list read failure');
    await card.focus(); await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog'), close = dialog.getByRole('button', { name: 'Close company details', exact: true });
    await expect(dialog).toContainText(saved.ai_description); await expect(dialog).toContainText(failed.error_message);
    await expect(close).toBeFocused();
    const copy = dialog.getByRole('button', { name: 'Copy diagnostic ID', exact: true });
    const retry = dialog.getByRole('button', { name: 'Retry company list', exact: true });
    await page.keyboard.press('Tab'); await expect(copy).toBeFocused();
    await page.keyboard.press('Tab'); await expect(retry).toBeFocused();
    await page.keyboard.press('Tab'); await expect(close).toBeFocused();
    await page.keyboard.press('Shift+Tab'); await expect(retry).toBeFocused();
    await page.keyboard.press('Shift+Tab'); await expect(copy).toBeFocused();
    await page.keyboard.press('Shift+Tab'); await expect(close).toBeFocused();
    await page.keyboard.press('Escape'); await expect(card).toBeFocused();
    failList = false;
    await page.getByRole('button', { name: 'Retry company list', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    failItems = true;
    await page.getByRole('button', { name: 'Refresh run status', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Controlled heading item read failure');
    await expect(card).toContainText('Failed'); await verify();
    await expect(page.getByRole('button', { name: 'Refresh run status', exact: true })).toBeEnabled();
    failItems = false;
    await page.getByRole('button', { name: 'Refresh run status', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Refresh run status', exact: true })).toBeEnabled();
    await expect(input).toHaveValue('Later heading recovery draft');
    await expect(page.locator('.companies-result-scope').filter({ hasText: /^Showing:/ })).toContainText(saved.name);
    expect(itemReads.at(-1)).toEqual([saved.id]);
    await verify();
    await panel.screenshot({ path: `/tmp/company-heading-oct9zz-${info.project.name}-${width}-${scale}.png` });
    if (width === 320 && scale === 2) {
      await page.emulateMedia({ forcedColors: 'active' }); await verify();
      await card.focus(); await page.keyboard.press('Enter'); await expect(dialog).toContainText(failed.error_message);
      await page.keyboard.press('Escape'); await expect(card).toBeFocused();
      await expect(input).toHaveValue('Later heading recovery draft');
      await panel.screenshot({ path: `/tmp/company-heading-oct9zz-${info.project.name}-forced.png` });
    }
    expect(commands).toEqual([]); expect(errors).toEqual([]);
    expect(await get(`/api/companies/enrichment-runs/${run.id}`)).toEqual(run);
    expect(await get(`/api/companies/enrichment-runs/${run.id}/items`)).toEqual(items);
    expect(await get('/api/test/company-description-state')).toEqual(snapshot);
    console.log(JSON.stringify({ project: info.project.name, width, scale, initialGeometry, tables: 44, commands: commands.length, errors: errors.length }));
  });
}
