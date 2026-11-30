import { expect } from '@playwright/test';
import { test } from './routeLifecycle';

const baseApi = process.env.COMPANY_DESCRIPTION_TIME_API;
for (const { width, scale } of [{ width: 1366, scale: 1 }, { width: 320, scale: 2 }]) {
  test(`actual Company saved-time lifecycle and retained read at ${width}px ${scale * 100}%`, async ({ page, routes }, info) => {
    test.skip(!baseApi, 'Requires four explicitly owned empty Company evidence APIs');
    const origin = new URL(baseApi);
    origin.port = String(Number(origin.port) + (info.project.name === 'loaded' ? 2 : 0) + (width === 320 ? 1 : 0));
    const api = origin.origin;
    const get = async path => {
      const response = await page.request.get(`${api}${path}`);
      expect(response.ok()).toBe(true); return response.json();
    };
    const post = async (path, data) => {
      const response = await page.request.post(`${api}${path}`, { data });
      expect(response.ok()).toBe(true); return response.json();
    };
    expect((await get('/health')).service).toBe('company-description-smoke-api');
    expect((await get('/api/test/company-description-state')).companies.rows).toBe(0);
    const name = `Timestamp Company ${info.project.name} ${width}`;
    const company = await post('/api/companies', { name, location: 'Hong Kong / 香港' });
    await post('/api/test/company-outcome', { failed_company_names: [] });
    const reads = [], commands = [], errors = [];
    let holdList = false, arriveList, releaseList;
    const listArrived = new Promise(resolve => { arriveList = resolve; });
    const listGate = new Promise(resolve => { releaseList = resolve; });
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET') commands.push({ path: url.pathname, body: request.postDataJSON() });
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(response.ok()).toBe(true);
      reads.push({ path: url.pathname, method: request.method(), query: url.search });
      if (url.pathname === '/api/companies' && holdList) {
        holdList = false; arriveList(); await listGate;
        await route.fulfill({ status: 503, json: { detail: 'Controlled saved-description list delivery failure' } });
      } else await route.fulfill({ response });
    });
    try {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = `${scale * 100}%`;
      }, { once: true }), scale);
      await page.goto('/#companies');
      await page.getByLabel('Status', { exact: true }).selectOption('all');
      const input = page.getByRole('textbox', { name: 'Search companies', exact: true });
      await input.fill(name); await input.press('Enter');
      const card = page.getByRole('button', { name: `Open details for ${name}`, exact: true });
      await expect(page.locator('.company-card')).toHaveCount(1);
      await card.focus(); await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog')).toContainText('No AI description yet.');
      await expect(page.getByRole('dialog').locator('.company-description-updated')).toHaveCount(0);
      await page.keyboard.press('Escape'); await expect(card).toBeFocused();
      await page.getByLabel('Run size', { exact: true }).fill('1');
      const run = async regenerate => {
        if (regenerate) page.once('dialog', dialog => dialog.accept());
        const response = page.waitForResponse(response => response.url().endsWith('/api/companies/enrichment-runs') && response.request().method() === 'POST');
        await page.getByRole('button', { name: regenerate ? 'Regenerate Existing Descriptions' : 'Generate Missing Descriptions', exact: true }).click();
        const run = await (await response).json();
        expect(run.total_items).toBe(1);
        return run;
      };
      const generated = await run(false);
      await expect(page.getByRole('status', { name: 'Latest Company run' })).toContainText('1 succeeded, 0 failed');
      await expect(card).toContainText('AI Ready');
      const saved = await get(`/api/companies/${company.id}`);
      expect(saved.ai_description_updated_at).toBeTruthy();
      const expectSavedTime = async timestamp => {
        const evidence = page.getByRole('dialog').locator('.company-description-updated');
        await expect(evidence).toContainText('Saved description updated:');
        await expect(evidence).toContainText(/HKT/);
        await expect(evidence.locator('time')).toHaveAttribute('datetime', timestamp);
      };
      await card.click(); await expectSavedTime(saved.ai_description_updated_at);
      await expect(page.getByRole('dialog')).toContainText(saved.ai_description);
      await page.keyboard.press('Escape'); await expect(card).toBeFocused();
      await post('/api/test/company-outcome', { failed_company_names: [name] });
      await page.getByRole('combobox', { name: 'Mode', exact: true }).selectOption('regenerate_existing');
      const failed = await run(true);
      await expect(page.getByRole('status', { name: 'Latest Company run' })).toContainText('0 succeeded, 1 failed');
      await expect(card).toContainText('Failed');
      const retained = await get(`/api/companies/${company.id}`);
      expect(retained).toEqual(saved);
      const snapshot = await get('/api/test/company-description-state');
      const commandCount = commands.length;
      await input.fill('Later unapplied Company draft');
      holdList = true;
      await page.getByRole('button', { name: 'Refresh companies', exact: true }).click();
      await listArrived;
      await card.click();
      const dialog = await page.getByRole('dialog').elementHandle();
      await expectSavedTime(saved.ai_description_updated_at);
      await expect(page.getByRole('dialog')).toContainText('Last loaded details remain available.');
      releaseList();
      await expect(page.getByRole('dialog')).toContainText('Could not refresh Company list:');
      await expectSavedTime(saved.ai_description_updated_at);
      await expect(page.getByRole('dialog')).toContainText('Previously saved description is still available.');
      await page.getByRole('dialog').getByRole('button', { name: 'Retry company list', exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog')).not.toContainText('Could not refresh Company list:');
      await expectSavedTime(saved.ai_description_updated_at);
      expect(await dialog.evaluate(element => element.isConnected && element.open)).toBe(true);
      const geometry = await page.getByRole('dialog').locator('.company-description-updated').evaluate(element => ({
        client: element.clientWidth, scroll: element.scrollWidth, font: parseFloat(getComputedStyle(element).fontSize),
        modalClient: element.closest('.modal-content').clientWidth, modalScroll: element.closest('.modal-content').scrollWidth,
      }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.client + 1);
      expect(geometry.modalScroll).toBeLessThanOrEqual(geometry.modalClient + 1);
      expect(geometry.font).toBe(14 * scale);
      await page.getByRole('dialog').locator('.company-description-updated').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `/tmp/company-time-oct9v-${info.project.name}-${width}.png` });
      await page.keyboard.press('Escape'); await expect(card).toBeFocused();
      await expect(input).toHaveValue('Later unapplied Company draft');
      expect(commands).toHaveLength(commandCount);
      expect(await get('/api/test/company-description-state')).toEqual(snapshot);
      expect(reads.filter(read => read.path === '/api/companies').at(-1).query).toContain(encodeURIComponent(name).replace(/%20/g, '+'));
      await post('/api/test/company-outcome', { failed_company_names: [] });
      const replacement = await run(true);
      await expect(page.getByRole('status', { name: 'Latest Company run' })).toContainText('1 succeeded, 0 failed');
      await expect(card).toContainText('AI Ready');
      const updated = await get(`/api/companies/${company.id}`);
      expect(updated.ai_description_updated_at).not.toBe(saved.ai_description_updated_at);
      await card.click(); await expectSavedTime(updated.ai_description_updated_at);
      await page.keyboard.press('Escape'); await expect(card).toBeFocused();
      await expect(input).toHaveValue('Later unapplied Company draft');
      expect(errors).toEqual([]);
      expect(commands.map(command => command.body.mode)).toEqual(['generate_missing', 'regenerate_existing', 'regenerate_existing']);
      expect(commands.every(command => command.body.requested_limit === 1 && command.body.web_search_enabled === false)).toBe(true);
      console.log(JSON.stringify({ project: info.project.name, width, scale, geometry, tableCount: Object.keys(snapshot).length,
        generatedRun: generated.id, failedRun: failed.id, replacementRun: replacement.id, savedTimestamp: saved.ai_description_updated_at }));
    } finally {
      releaseList();
    }
  });
}
