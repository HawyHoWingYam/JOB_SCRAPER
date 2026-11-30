import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setSettingsTextSize } from './settingsReflowAssertions';

const api = process.env.VITE_PROXY_TARGET;
const research = process.env.COMPANY_DISPATCH_RESEARCH;
for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Company held generation SQL ${width}/${scale * 100}`, async ({ page, request }, info) => {
    if (!research || !api?.endsWith(':8013')) throw new Error('Use the owned Company dispatch runner');
    const get = async endpoint => {
      const response = await request.get(`${api}${endpoint}`);
      expect(response.ok()).toBe(true);
      return response.json();
    };
    const post = async (endpoint, data = {}) => {
      const response = await request.post(`${api}${endpoint}`, { data });
      expect(response.ok()).toBe(true);
      return response.json();
    };
    const errors = [], commands = [], holds = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', req => {
      if (req.method() === 'POST' && req.url().includes('/api/companies/')) commands.push(req.url());
    });
    await page.setViewportSize({ width, height: 900 });
    await setSettingsTextSize(page, scale);
    for (const phase of ['claim', 'prompt', 'publish', 'start', 'finish', 'final']) {
      await post('/api/test/company-outcome', { failed_company_names: [] });
      const target = await post('/api/test/company-dispatch/hold', { phase });
      await page.goto('/#companies');
      await page.getByLabel('Status', { exact: true }).selectOption('all');
      await page.getByLabel('Run size', { exact: true }).fill('1');
      const count = commands.length;
      const response = page.waitForResponse(res => res.url().endsWith('/api/companies/enrichment-runs') && res.request().method() === 'POST');
      let run;
      try {
        await page.getByRole('button', { name: 'Generate Missing Descriptions', exact: true }).click();
        run = await (await response).json();
        expect(run.total_items).toBe(1);
        await expect.poll(async () => (await get('/api/test/company-dispatch/state')).entered).toBe(true);
        const state = await get('/api/test/company-dispatch/state');
        const ping = await get('/api/test/company-dispatch/ping');
        expect(state.expired).toBe(false);
        expect(state.released).toBe(false);
        expect(state.sql_thread).not.toBe(ping.thread);
        expect(state.loop_thread).toBe(ping.thread);
        const listing = await get('/api/companies?status=all');
        expect(listing.total).toBe(3);
        await page.getByRole('button', { name: 'Refresh run status', exact: true }).click();
        await expect(page.getByRole('progressbar', { name: 'Company description progress' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Refresh run status', exact: true })).toBeFocused();
        await expect(page.getByLabel('Run size', { exact: true })).toHaveValue('1');
        expect(commands.length - count).toBe(1);
        const during = await get('/api/test/company-dispatch/state');
        expect(during.expired).toBe(false);
        expect(during.released).toBe(false);
        holds.push({ phase, state, ping, listingTotal: listing.total, runId: run.id });
      } finally {
        await post('/api/test/company-dispatch/release');
      }
      await expect(page.getByRole('status', { name: 'Latest Company run' })).toContainText('1 succeeded, 0 failed');
      const saved = await get(`/api/companies/${target.company_id}`);
      expect(saved.ai_description_updated_at).toBeTruthy();
      const card = page.getByRole('button', { name: 'Open details for Whitespace Company', exact: true });
      await expect(card).toContainText('AI Ready');
      await card.click();
      await expect(page.getByRole('dialog')).toContainText(saved.ai_description);
      await page.getByRole('button', { name: 'Close company details', exact: true }).click();
      await expect(card).toBeFocused();
    }
    // Failed replacement preserves the saved value; explicit retry replaces it.
    const before = (await get('/api/companies?status=all')).items.find(row => row.name === 'Whitespace Company');
    await post('/api/test/company-outcome', { failed_company_names: ['Whitespace Company'] });
    await page.getByRole('combobox', { name: 'Mode', exact: true }).selectOption('regenerate_existing');
    await page.getByLabel('Run size', { exact: true }).fill('3');
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Regenerate Existing Descriptions', exact: true }).click();
    await expect(page.getByRole('status', { name: 'Latest Company run' })).toContainText('1 failed');
    const retained = await get(`/api/companies/${before.id}`);
    expect(retained.ai_description).toBe(before.ai_description);
    expect(retained.ai_description_updated_at).toBe(before.ai_description_updated_at);
    await post('/api/test/company-outcome', { failed_company_names: [] });
    await page.getByRole('button', { name: 'Retry failed items', exact: true }).click();
    await expect(page.getByRole('status', { name: 'Latest Company run' })).toContainText('1 succeeded, 0 failed');
    await page.reload();
    await expect(page.getByRole('status', { name: 'Latest Company run' })).toContainText('1 succeeded, 0 failed');
    expect(commands).toHaveLength(8);
    expect(errors).toEqual([]);
    const bounds = await page.locator('.app-main').evaluate(main => ({ client: main.clientWidth, scroll: main.scrollWidth }));
    expect(bounds.scroll).toBeLessThanOrEqual(bounds.client + 1);
    const key = `company-${info.project.name}-${width}-${scale * 100}`;
    await fs.writeFile(path.join(research, `${key}.json`), JSON.stringify({ holds, commands, errors, bounds }, null, 2));
    await page.screenshot({ path: path.join(research, `${key}.png`), fullPage: true });
  });
}
