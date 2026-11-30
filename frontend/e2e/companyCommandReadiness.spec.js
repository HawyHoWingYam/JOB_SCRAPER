import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setSettingsTextSize } from './settingsReflowAssertions';

const api = process.env.VITE_PROXY_TARGET;
const research = process.env.COMPANY_READINESS_RESEARCH;
for (const width of [1366, 760, 320]) for (const scale of [1, 2]) for (const failed of [false, true]) {
  test(`Company command after initial list ${failed ? 'failure' : 'success'} ${width}/${scale * 100}`, async ({ page, request, routes }, info) => {
    if (!research || !api?.endsWith(':8013')) throw new Error('Use owned Company readiness runner');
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
    await post('/api/test/company-outcome', { failed_company_names: [] });
    await get('/api/capabilities');
    const before = await get('/api/test/company-readiness/evidence');
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const original = new URL(route.request().url());
      const response = await route.fetch({ url: `${api}${original.pathname}${original.search}`, maxRetries: 0 });
      await route.fulfill({ response });
    });
    await page.setViewportSize({ width, height: 900 });
    await setSettingsTextSize(page, scale);
    await post('/api/test/company-readiness/hold', { failed });
    let during;
    try {
      await page.goto('/#companies');
      await expect.poll(async () => (await get('/api/test/company-readiness/state')).entered).toBe(true);
      during = await get('/api/test/company-readiness/state');
      expect(during.expired).toBe(false);
      expect(during.released).toBe(false);
      await expect(page.getByText('Loading companies...', { exact: true })).toBeVisible();
      await expect(page.getByRole('combobox', { name: 'Mode', exact: true })).toBeDisabled();
      await expect(page.getByRole('spinbutton', { name: 'Run size', exact: true })).toBeDisabled();
      await expect(page.getByRole('button', { name: 'Generate Missing Descriptions', exact: true })).toBeDisabled();
      await page.getByRole('textbox', { name: 'Search companies', exact: true }).fill('Later list draft');
      expect((await get('/api/test/company-readiness/evidence')).commands).toEqual(before.commands);
    } finally {
      await post('/api/test/company-readiness/release');
    }
    const mode = page.getByRole('combobox', { name: 'Mode', exact: true });
    await expect(mode).toBeEnabled();
    if (failed) await expect(page.getByRole('alert')).toContainText('Controlled initial Company delivery failure');
    await mode.selectOption('regenerate_existing');
    await page.getByRole('spinbutton', { name: 'Run size', exact: true }).fill('73');
    await expect(mode).toHaveValue('regenerate_existing');
    const action = page.getByRole('button', { name: 'Regenerate Existing Descriptions', exact: true });
    let confirmation;
    page.once('dialog', async dialog => { confirmation = dialog.message(); await dialog.dismiss(); });
    await action.click();
    expect(confirmation).toBe('Regenerate descriptions for up to 73 Companies across the saved collection. Only Companies with saved descriptions are eligible. List search, status, and page do not limit this run. Each successful item replaces its saved description. Continue?');
    const dismissed = await get('/api/test/company-readiness/evidence');
    expect(dismissed.commands).toEqual(before.commands);
    expect(dismissed.snapshot).toEqual(before.snapshot);
    const created = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/api/companies/enrichment-runs'));
    page.once('dialog', dialog => dialog.accept());
    await action.click();
    const run = await (await created).json();
    expect(run.mode).toBe('regenerate_existing');
    expect(run.requested_limit).toBe(73);
    expect(run.total_items).toBeGreaterThan(0);
    expect(run.total_items).toBeLessThanOrEqual(3);
    await expect.poll(async () => (await get(`/api/companies/enrichment-runs/${run.id}`)).status).toBe('completed');
    await expect(page.getByRole('status', { name: 'Latest Company run', exact: true })).toContainText(`${run.total_items} succeeded, 0 failed`);
    await expect(page.getByRole('textbox', { name: 'Search companies', exact: true })).toHaveValue('Later list draft');
    const saved = await get('/api/companies?status=all');
    const items = await get(`/api/companies/enrichment-runs/${run.id}/items`);
    expect(items.items).toHaveLength(run.total_items);
    expect(items.items.every(item => item.status === 'completed')).toBe(true);
    const selected = new Set(items.items.map(item => item.company_id));
    expect(saved.items.filter(company => selected.has(company.id) && company.ai_description_updated_at)).toHaveLength(run.total_items);
    await routes.remove();
    const after = await get('/api/test/company-readiness/evidence');
    expect(after.commands.slice(before.commands.length)).toEqual([{
      mode: 'regenerate_existing', requested_limit: 73, regenerate_confirmed: true, web_search_enabled: false,
    }]);
    const changedTables = Object.keys(before.snapshot).filter(table => before.snapshot[table] !== after.snapshot[table]);
    expect(changedTables.sort()).toEqual(['companies', 'company_enrichment_run_items', 'company_enrichment_runs']);
    expect(errors).toEqual([]);
    const bounds = await page.locator('.app-main').evaluate(main => ({ client: main.clientWidth, scroll: main.scrollWidth }));
    expect(bounds.scroll).toBeLessThanOrEqual(bounds.client + 1);
    const key = `company-${info.project.name}-${failed ? 'failure' : 'success'}-${width}-${scale * 100}`;
    await writeFile(path.join(research, `${key}.json`), JSON.stringify({ during, confirmation, runId: run.id,
      totalItems: run.total_items, changedTables, unchangedTables: Object.keys(before.snapshot).length - changedTables.length,
      commands: after.commands.slice(before.commands.length), errors, bounds }, null, 2));
    await page.screenshot({ path: path.join(research, `${key}.png`), fullPage: true });
  });
}
