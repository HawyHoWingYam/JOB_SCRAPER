import { expect } from '@playwright/test';
import { test } from './routeLifecycle';

const baseApi = process.env.COMPANY_GENERATION_SCOPE_API;
const scope = 'New runs select eligible Companies across the saved collection. List search, status, and page do not limit a new run.';

for (const { width, scale } of [{ width: 1366, scale: 1 }, { width: 320, scale: 2 }]) {
  test(`actual global Company selection from an empty list at ${width}px ${scale * 100}%`, async ({ page, routes }, info) => {
    test.skip(!baseApi, 'Requires four explicitly owned fresh Company scope APIs');
    const origin = new URL(baseApi);
    origin.port = String(Number(origin.port) + (info.project.name === 'loaded' ? 2 : 0) + (width === 320 ? 1 : 0));
    const api = origin.origin;
    const get = async path => {
      const response = await page.request.get(`${api}${path}`);
      expect(response.ok()).toBe(true);
      return response.json();
    };
    expect((await get('/health')).service).toBe('company-description-smoke-api');
    const initial = (await get('/api/companies?status=all&page_size=25')).items;
    expect(initial.map(company => company.name).sort()).toEqual(['BOM Company', 'Ready Company', 'Whitespace Company']);
    expect((await get('/api/companies/enrichment-runs/current'))).toBeNull();
    const missingIds = initial.filter(company => company.name !== 'Ready Company').map(company => company.id).sort();
    const ready = initial.find(company => company.name === 'Ready Company');
    expect(ready.ai_description_updated_at).toBeNull();
    const commands = [], reads = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET') commands.push({ path: url.pathname, body: request.postDataJSON() });
      else reads.push({ path: url.pathname, query: url.search });
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(response.ok()).toBe(true);
      await route.fulfill({ response });
    });
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true }), scale);
    await page.goto('/#companies');
    await page.getByLabel('Status', { exact: true }).selectOption('ready');
    const input = page.getByRole('textbox', { name: 'Search companies', exact: true });
    await input.fill('No visible Company matches');
    await input.press('Enter');
    await expect(page.getByText('No companies matched the current query.', { exact: true })).toBeVisible();
    await expect(page.locator('.company-card')).toHaveCount(0);
    const group = page.getByRole('region', { name: 'Company description runs', exact: true });
    await expect(group.locator('.companies-batch-scope')).toHaveText(scope);
    const mode = group.getByRole('combobox', { name: 'Mode', exact: true });
    const size = group.getByRole('spinbutton', { name: 'Run size', exact: true });
    await expect(mode).toHaveAccessibleDescription(/saved collection.*List search, status, and page.*oldest created/);
    await expect(size).toHaveAccessibleDescription(/saved collection.*up to this number.*count may be smaller.*larger values are supported/);
    await expect(size).not.toHaveAttribute('max');
    await size.fill('5');
    await input.fill('Later unapplied Company draft');
    const generate = group.getByRole('button', { name: 'Generate Missing Descriptions', exact: true });
    await expect(generate).toHaveAccessibleDescription(/saved collection.*oldest created.*up to this number/);
    expect(commands).toEqual([]);
    const runResponse = page.waitForResponse(response => response.url().endsWith('/api/companies/enrichment-runs') && response.request().method() === 'POST');
    await generate.click();
    const generated = await (await runResponse).json();
    expect(generated.total_items).toBe(2);
    expect(generated.requested_limit).toBe(5);
    await expect(page.getByRole('status', { name: 'Latest Company run' })).toContainText('2 succeeded, 0 failed');
    const completionHeading = page.getByRole('status', { name: 'Latest Company run' }).locator('strong');
    await expect(completionHeading).toHaveText('Completed');
    const headingGeometry = await completionHeading.evaluate(element => {
      const range = document.createRange(); range.selectNodeContents(element);
      return { font: parseFloat(getComputedStyle(element).fontSize), lines: range.getClientRects().length };
    });
    expect(headingGeometry).toEqual({ font: 18 * scale, lines: 1 });
    await expect(page.locator('.companies-results')).toHaveAttribute('aria-busy', 'false');
    const generatedItems = (await get(`/api/companies/enrichment-runs/${generated.id}/items`)).items;
    expect(generatedItems.map(item => item.company_id).sort()).toEqual(missingIds);
    expect(generatedItems.every(item => item.status === 'completed')).toBe(true);
    const generatedCompanies = await Promise.all(missingIds.map(id => get(`/api/companies/${id}`)));
    expect(generatedCompanies.every(company => company.ai_description_updated_at)).toBe(true);
    expect(await get(`/api/companies/${ready.id}`)).toEqual(ready);
    await expect(input).toHaveValue('Later unapplied Company draft');
    await expect(page.locator('.companies-result-scope')).toContainText('AI Ready · Name contains “No visible Company matches” · Page 1');
    await expect(page.locator('.company-card')).toHaveCount(0);
    await mode.selectOption('regenerate_existing');
    await size.fill('1');
    await expect(mode).toHaveAccessibleDescription(/saved collection.*missing update times first.*least recently updated/);
    const regenerate = group.getByRole('button', { name: 'Regenerate Existing Descriptions', exact: true });
    await expect(regenerate).toHaveAccessibleDescription(/saved collection.*missing update times first.*up to this number/);
    const confirmation = 'Regenerate descriptions for up to 1 Company across the saved collection. Only Companies with saved descriptions are eligible. List search, status, and page do not limit this run. Each successful item replaces its saved description. Continue?';
    const snapshot = await get('/api/test/company-description-state');
    expect(Object.keys(snapshot)).toHaveLength(44);
    const cancelDialog = new Promise(resolve => page.once('dialog', async dialog => {
      expect(dialog.type()).toBe('confirm');
      expect(dialog.message()).toBe(confirmation);
      await dialog.dismiss(); resolve();
    }));
    await regenerate.click(); await cancelDialog;
    expect(commands).toHaveLength(1);
    expect(await get('/api/test/company-description-state')).toEqual(snapshot);
    await expect(regenerate).toBeFocused();
    const acceptDialog = new Promise(resolve => page.once('dialog', async dialog => {
      expect(dialog.message()).toBe(confirmation);
      await dialog.accept(); resolve();
    }));
    const replacementResponse = page.waitForResponse(response => response.url().endsWith('/api/companies/enrichment-runs') && response.request().method() === 'POST');
    await regenerate.click(); await acceptDialog;
    const replacement = await (await replacementResponse).json();
    expect(replacement.total_items).toBe(1);
    expect(replacement.requested_limit).toBe(1);
    await expect(page.getByRole('status', { name: 'Latest Company run' })).toContainText('1 succeeded, 0 failed');
    await expect(completionHeading).toHaveText('Completed');
    expect(await completionHeading.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBe(18 * scale);
    await expect(page.locator('.companies-results')).toHaveAttribute('aria-busy', 'false');
    const replacementItems = (await get(`/api/companies/enrichment-runs/${replacement.id}/items`)).items;
    expect(replacementItems.map(item => item.company_id)).toEqual([ready.id]);
    expect(replacementItems[0].status).toBe('completed');
    const replaced = await get(`/api/companies/${ready.id}`);
    expect(replaced.ai_description).not.toBe(ready.ai_description);
    expect(replaced.ai_description_updated_at).toBeTruthy();
    expect(await Promise.all(missingIds.map(id => get(`/api/companies/${id}`)))).toEqual(generatedCompanies);
    await expect(input).toHaveValue('Later unapplied Company draft');
    await expect(page.getByLabel('Status', { exact: true })).toHaveValue('ready');
    await expect(page.locator('.company-card')).toHaveCount(0);
    expect(commands.map(command => command.body)).toEqual([
      { mode: 'generate_missing', requested_limit: 5, regenerate_confirmed: false, web_search_enabled: false },
      { mode: 'regenerate_existing', requested_limit: 1, regenerate_confirmed: true, web_search_enabled: false },
    ]);
    const geometry = await group.evaluate(group => {
      const paragraphs = [...group.querySelectorAll('.companies-batch-scope, .companies-batch-hint, .companies-run-size-help')];
      const main = group.closest('main');
      let brokenWords = 0;
      for (const paragraph of paragraphs) {
        const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          for (const match of node.textContent.matchAll(/\S+/g)) {
            const range = document.createRange();
            range.setStart(node, match.index); range.setEnd(node, match.index + match[0].length);
            if ([...range.getClientRects()].filter(rect => rect.width && rect.height).length > 1) brokenWords++;
          }
        }
      }
      return { mainClient: main.clientWidth, mainScroll: main.scrollWidth,
        groupClient: group.clientWidth, groupScroll: group.scrollWidth, brokenWords,
        paragraphs: paragraphs.map(paragraph => ({ font: parseFloat(getComputedStyle(paragraph).fontSize), client: paragraph.clientWidth, scroll: paragraph.scrollWidth })),
        controls: [...group.querySelectorAll('button, select, input[type=number]')].map(control => ({ height: control.getBoundingClientRect().height, width: control.getBoundingClientRect().width })) };
    });
    expect(geometry.mainScroll).toBeLessThanOrEqual(geometry.mainClient + 1);
    expect(geometry.groupScroll).toBeLessThanOrEqual(geometry.groupClient + 1);
    expect(geometry.brokenWords).toBe(0);
    for (const paragraph of geometry.paragraphs) {
      expect(paragraph.font).toBe(14 * scale);
      expect(paragraph.scroll).toBeLessThanOrEqual(paragraph.client + 1);
    }
    for (const control of geometry.controls) {
      expect(control.width).toBeLessThanOrEqual(geometry.groupClient + 1);
      expect(control.height).toBeGreaterThanOrEqual(40);
    }
    await group.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `/tmp/company-scope-oct9w-${info.project.name}-${width}.png`, fullPage: true });
    const readSnapshot = await get('/api/test/company-description-state');
    await input.fill('Ready Company'); await input.press('Enter');
    const card = page.getByRole('button', { name: 'Open details for Ready Company', exact: true });
    await expect(card).toBeVisible();
    await input.fill('Retained detail return draft');
    await card.focus(); await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toContainText(replaced.ai_description);
    await expect(page.getByRole('dialog').locator('time')).toHaveAttribute('datetime', replaced.ai_description_updated_at);
    await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Escape'); await expect(card).toBeFocused();
    await expect(input).toHaveValue('Retained detail return draft');
    await expect(page.locator('.companies-result-scope')).toContainText('Ready Company');
    await page.getByRole('button', { name: 'Refresh companies', exact: true }).click();
    await expect(page.locator('.companies-results')).toHaveAttribute('aria-busy', 'false');
    await expect(input).toHaveValue('Retained detail return draft');
    expect(commands).toHaveLength(2);
    expect(await get('/api/test/company-description-state')).toEqual(readSnapshot);
    expect(reads.filter(read => read.path === '/api/companies').at(-1).query).toContain('q=Ready+Company');
    expect(errors).toEqual([]);
    console.log(JSON.stringify({ project: info.project.name, width, scale, generated: generated.id, generatedIds: missingIds,
      regenerated: replacement.id, regeneratedId: ready.id, tableCount: Object.keys(snapshot).length, geometry }));
  });
}
