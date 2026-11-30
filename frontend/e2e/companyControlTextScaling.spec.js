import { expect } from '@playwright/test';
import { test } from './routeLifecycle';

const baseApi = process.env.COMPANY_CONTROL_TEXT_API;

const viewports = [1366, 760, 320].flatMap(width => [1, 2].map(scale => ({ width, scale })));
for (const { width, scale } of viewports) {
  test(`actual Company field values and return at ${width}px ${scale * 100}%`, async ({ page, routes }, info) => {
    test.skip(!baseApi, 'Requires four explicitly owned Company control APIs');
    const origin = new URL(baseApi);
    origin.port = String(Number(origin.port) + (info.project.name === 'loaded' ? 2 : 0) + (width === 320 ? 1 : 0));
    const api = origin.origin, commands = [], reads = [], errors = [];
    const get = async path => {
      const response = await page.request.get(`${api}${path}`);
      expect(response.ok()).toBe(true); return response.json();
    };
    expect((await get('/health')).service).toBe('company-description-smoke-api');
    expect((await get('/api/companies?status=all&page_size=25')).total).toBe(3);
    expect(await get('/api/companies/enrichment-runs/current')).toBeNull();
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET') commands.push(request.method());
      else reads.push({ path: url.pathname, query: url.search });
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(response.ok()).toBe(true); await route.fulfill({ response });
    });
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true }), scale);
    await page.goto('/#companies');
    await expect(page.getByText('Test the Company profile successfully first.', { exact: true })).toBeVisible();
    await expect(page.locator('.companies-results')).toHaveAttribute('aria-busy', 'false');
    const snapshot = await get('/api/test/company-description-state');
    expect(Object.keys(snapshot)).toHaveLength(44);
    const fields = page.locator('#company-search, #company-status-filter, #company-enrichment-mode, #company-enrichment-limit');
    const measure = () => fields.evaluateAll(elements => elements.map(element => {
      const style = getComputedStyle(element), rect = element.getBoundingClientRect();
      const canvas = document.createElement('canvas'), context = canvas.getContext('2d');
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const available = element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 22;
      return { id: element.id, font: parseFloat(style.fontSize), width: rect.width, height: rect.height,
        parentWidth: element.parentElement.clientWidth, available,
        options: element instanceof HTMLSelectElement ? [...element.options].map(option => ({ label: option.label, width: context.measureText(option.label).width })) : [] };
    }));
    const assertTypography = async () => {
      const measured = await measure();
      expect(measured).toHaveLength(4);
      for (const field of measured) {
        expect(field.font, field.id).toBe(14 * scale);
        expect(field.width, field.id).toBeLessThanOrEqual(field.parentWidth + 1);
        expect(field.height, field.id).toBeGreaterThanOrEqual(40);
        for (const option of field.options) expect(option.width, `${field.id}: ${option.label}`).toBeLessThanOrEqual(field.available);
      }
      return measured;
    };
    await assertTypography();
    const status = page.getByRole('combobox', { name: 'Status', exact: true });
    const mode = page.getByRole('combobox', { name: 'Mode', exact: true });
    const size = page.getByRole('spinbutton', { name: 'Run size', exact: true });
    const input = page.getByRole('textbox', { name: 'Search companies', exact: true });
    await status.selectOption('all');
    await expect(page.locator('.company-card')).toHaveCount(3);
    await input.fill('Ready Company'); await input.press('Enter');
    const card = page.getByRole('button', { name: 'Open details for Ready Company', exact: true });
    await expect(page.locator('.company-card')).toHaveCount(1);
    await expect(card).toContainText('AI Ready');
    await expect(mode.locator('option')).toHaveText(['Generate missing', 'Regenerate']);
    await mode.focus(); await mode.press('r');
    await expect(mode).toHaveValue('regenerate_existing');
    await expect(mode).toHaveAccessibleDescription(/saved collection.*saved descriptions.*missing update times first/);
    await mode.selectOption('generate_missing'); await expect(mode).toHaveValue('generate_missing');
    await expect(mode).toHaveAccessibleDescription(/oldest created first/);
    await mode.selectOption('regenerate_existing'); await expect(mode).toHaveValue('regenerate_existing');
    await size.fill('100000'); await size.press('ArrowUp'); await expect(size).toHaveValue('100001');
    await size.press('ArrowDown'); await expect(size).toHaveValue('100000');
    await expect(size).not.toHaveAttribute('max');
    await input.fill('Later unapplied Company draft 香港');
    await card.focus(); await page.keyboard.press('Enter');
    const close = page.getByRole('dialog').getByRole('button', { name: 'Close company details', exact: true });
    await expect(close).toBeFocused();
    await expect(page.getByRole('dialog')).toContainText('An existing useful company description.');
    await page.keyboard.press('Tab'); await expect(close).toBeFocused();
    await page.keyboard.press('Shift+Tab'); await expect(close).toBeFocused();
    await page.keyboard.press('Escape'); await expect(card).toBeFocused();
    await expect(input).toHaveValue('Later unapplied Company draft 香港');
    await expect(page.locator('.companies-result-scope')).toContainText('All · Name contains “Ready Company” · Page 1');
    await page.getByRole('button', { name: 'Refresh companies', exact: true }).click();
    await expect(page.locator('.companies-results')).toHaveAttribute('aria-busy', 'false');
    await expect(input).toHaveValue('Later unapplied Company draft 香港');
    expect(reads.filter(read => read.path === '/api/companies').at(-1).query).toContain('q=Ready+Company');
    await input.fill('No matching Company'); await input.press('Enter');
    await expect(page.getByText('No companies matched the current query.', { exact: true })).toBeVisible();
    await status.selectOption('ready');
    await input.fill('Ready Company'); await input.press('Enter');
    await expect(card).toBeVisible();
    await expect(status).toHaveValue('ready');
    await expect(mode).toHaveValue('regenerate_existing');
    await expect(size).toHaveValue('100000');
    const measured = await assertTypography();
    const main = await page.locator('main').evaluate(element => ({ client: element.clientWidth, scroll: element.scrollWidth }));
    expect(main.scroll).toBeLessThanOrEqual(main.client + 1);
    await page.locator('.companies-search').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `/tmp/company-text-oct9y-${info.project.name}-${width}-${scale}-search.png` });
    await mode.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `/tmp/company-text-oct9y-${info.project.name}-${width}-${scale}-mode.png` });
    expect(commands).toEqual([]); expect(errors).toEqual([]);
    expect(await get('/api/test/company-description-state')).toEqual(snapshot);
    console.log(JSON.stringify({ project: info.project.name, width, scale, main, measured, tableCount: Object.keys(snapshot).length }));
  });
}
