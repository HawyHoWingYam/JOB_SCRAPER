import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const api = process.env.WIZARD_CATEGORY_API;
const evidence = process.env.WIZARD_CATEGORY_EVIDENCE_DIR;
const layouts = [
  [1366, 100, false], [1366, 200, false], [760, 100, false],
  [760, 200, false], [320, 100, false], [320, 200, false], [320, 200, true],
];

for (const [width, scale, forced] of layouts) {
  test(`Wizard category workflow ${width}px ${scale}%${forced ? ' forced' : ''}`, async ({ page, routes }, info) => {
    test.skip(!api, 'Requires the owned PostgreSQL category workflow API.');
    const stem = `${info.project.name}-${width}-${scale}${forced ? '-forced' : ''}`;
    const errors = [], records = [], geometry = [];
    let failure = false, hold = false, release = null;
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width, height: 900 });
    if (forced) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = 16 * scale / 100 + 'px';
    }, { once: true }), scale);
    await routes.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), pathname = new URL(request.url()).pathname;
      expect(request.method() === 'GET' || (request.method() === 'POST' && pathname === '/api/automations/reviews')).toBe(true);
      const response = await route.fetch({ maxRetries: 0 });
      expect(response.status()).toBe(200);
      const row = { pathname, method: request.method(), payload: request.postDataJSON(),
        status: response.status(), delivered: failure && pathname.includes('/source-classifications/') ? 503 : 200,
        result: await response.json() };
      records.push(row);
      if (hold && pathname.includes('/source-classifications/')) {
        hold = false;
        await new Promise(resolve => { release = resolve; });
      }
      if (row.delivered === 503) await route.fulfill({ status: 503,
        headers: { 'X-Request-ID': 'category-refresh-owned-diagnostic' },
        json: { detail: 'Category delivery temporarily unavailable.' } });
      else await route.fulfill({ response });
    });
    const fixture = async mode => {
      const response = await page.request.post(`${api}/api/test/category-fixture/${mode}`);
      expect(response.ok()).toBe(true); return response.json();
    };
    const state = async () => {
      const response = await page.request.get(`${api}/api/test/category-state`);
      expect(response.ok()).toBe(true); return response.json();
    };
    const shot = async suffix => {
      if (!evidence) return;
      await mkdir(evidence, { recursive: true });
      await page.screenshot({ path: path.join(evidence, stem + '-' + suffix + '.png'), fullPage: true });
    };
    const bounds = async suffix => {
      const result = await page.evaluate(() => {
        const main = document.querySelector('#main-content');
        return { main: [main.clientWidth, main.scrollWidth],
          controls: [...document.querySelectorAll('.wizard-main input:not([type=checkbox]), .wizard-main button')]
            .filter(node => node.getClientRects().length).map(node => {
              const box = node.getBoundingClientRect();
              return { label: node.getAttribute('aria-label') || node.textContent || node.type,
                left: box.left, right: box.right, height: box.height,
                font: parseFloat(getComputedStyle(node).fontSize) };
            }) };
      });
      expect(result.main[1]).toBeLessThanOrEqual(result.main[0] + 1);
      for (const control of result.controls) {
        expect(control.left).toBeGreaterThanOrEqual(-1); expect(control.right).toBeLessThanOrEqual(width + 1);
        expect(control.height).toBeGreaterThanOrEqual(44);
        expect(control.font).toBeGreaterThanOrEqual(14 * scale / 100 - 0.1);
      }
      geometry.push({ suffix, ...result });
    };
    await fixture('empty');
    const emptyBefore = await state();
    await page.goto('/#scheduler/automation/new?source=jobsdb');
    const wizard = page.locator('.task-control-wizard');
    await wizard.getByRole('button', { name: /^Discover listings/ }).click();
    await wizard.getByRole('button', { name: 'Continue', exact: true }).click();
    await wizard.getByRole('button', { name: 'Selected major categories', exact: true }).click();
    await expect(wizard.getByText('No active major categories are available for this Source.', { exact: true })).toBeVisible();
    expect(await state()).toEqual(emptyBefore);
    await shot('empty'); await bounds('empty');
    await fixture('populated');
    const before = await state();
    const reload = wizard.getByRole('button', { name: 'Reload categories', exact: true });
    hold = true;
    await reload.focus(); await page.keyboard.press('Enter');
    await expect(wizard.getByRole('status', { name: 'Source categories' })).toHaveText('Refreshing major categories. Previous categories remain visible.');
    await expect.poll(() => Boolean(release)).toBe(true);
    const reads = () => records.filter(row => row.pathname === '/api/source-classifications/jobsdb').length;
    const pendingCount = reads();
    try {
      await expect(reload).toBeFocused();
      await page.keyboard.press('Enter');
      await reload.scrollIntoViewIfNeeded();
      const box = await reload.boundingBox();
      expect(await reload.evaluate(node => {
        const r = node.getBoundingClientRect();
        return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('button') === node;
      })).toBe(true);
      // Send the native pointer event even though aria-disabled makes the
      // Playwright locator wait for enabled state (and the request deadline).
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      expect(reads()).toBe(pendingCount); await expect(reload).toBeFocused();
    } finally { release(); release = null; }
    const category = wizard.getByRole('checkbox', { name: 'Information Technology 中文', exact: true });
    await expect(category).toBeVisible(); await category.check();
    expect(records.filter(row => row.method !== 'GET')).toEqual([]);
    const input = wizard.getByRole('textbox', { name: 'Search categories' });
    await input.fill('no matches 中文');
    await expect(wizard.getByText('No major categories match your search.', { exact: true })).toBeVisible();
    const count = records.length;
    const clear = wizard.getByRole('button', { name: 'Clear category search', exact: true });
    await clear.focus(); await page.keyboard.press('Enter');
    await expect(input).toHaveValue(''); await expect(input).toBeFocused();
    await expect(category).toBeChecked(); expect(records).toHaveLength(count);
    await input.fill('Information'); failure = true;
    await reload.click();
    await expect(wizard.getByRole('alert', { name: 'Source category read' })).toContainText('category-refresh-owned-diagnostic');
    await expect(wizard.getByRole('status', { name: 'Source categories' })).toHaveText('Previous major categories are still shown. Retry loading categories to check for updates.');
    await expect(category).toBeChecked(); await expect(input).toHaveValue('Information');
    await shot('retained-error'); await bounds('retained-error');
    failure = false;
    await wizard.getByRole('button', { name: 'Retry loading categories', exact: true }).click();
    await expect(wizard.getByRole('alert', { name: 'Source category read' })).toHaveCount(0);
    await expect(wizard.getByRole('status', { name: 'Source categories' })).toHaveCount(0);
    await expect(category).toBeChecked(); await expect(input).toHaveValue('Information');
    expect(reads()).toBe(pendingCount + 2);
    expect(await state()).toEqual(before);
    await wizard.getByRole('button', { name: 'Continue', exact: true }).click();
    await wizard.getByLabel('Page Depth per Query Target').fill('3');
    await wizard.getByLabel('Run Page Cap', { exact: true }).fill('20');
    await wizard.getByRole('textbox', { name: 'Name', exact: true }).fill('Retained category schedule 中文');
    await page.reload();
    await expect(wizard.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Retained category schedule 中文');
    await expect(wizard.getByLabel('Page Depth per Query Target')).toHaveValue('3');
    await wizard.getByRole('button', { name: /Choose scope/ }).click();
    await expect(category).toBeChecked();
    // Development StrictMode mounts this stable-ID read twice on full reload;
    // production mounts once. Explicit recovery must still add exactly one.
    const afterPageReload = reads();
    expect(afterPageReload).toBe(pendingCount + 2 + (info.project.name === 'development' ? 2 : 1));
    const draftId = new URLSearchParams(page.url().split('?')[1]).get('draft');
    const savedDraft = () => page.evaluate(id => JSON.parse(sessionStorage.getItem('taskControl.draft.' + id)), draftId);
    const draftBefore = await savedDraft();
    await wizard.getByRole('button', { name: 'Reload categories', exact: true }).click();
    await expect(wizard.getByRole('status', { name: 'Source categories' })).toHaveCount(0);
    const draftAfter = await savedDraft();
    expect(draftAfter).toEqual(draftBefore);
    await wizard.getByRole('button', { name: /Configure run/ }).click();
    await wizard.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(wizard.getByRole('heading', { name: 'Work to schedule', exact: true })).toBeVisible();
    await expect.poll(() => records.filter(row => row.pathname === '/api/automations/reviews').length).toBe(1);
    const review = records.find(row => row.pathname === '/api/automations/reviews');
    expect(review.payload.configuration.scope).toMatchObject({ source_site: 'jobsdb', mode: 'selected', classification_ids: ['jobsdb:6281'] });
    expect(review.payload.configuration.listing_settings).toMatchObject({ page_depth: 3, run_page_cap: 20 });
    expect(review.payload.configuration.name).toBe('Retained category schedule 中文');
    expect(review.result.resolved_scope.query_target_count).toBe(1);
    expect(review.result.listing_workload.estimated_max_pages).toBe(3);
    const after = await state(); expect(after).toEqual(before);
    expect(reads()).toBe(afterPageReload + 1);
    expect(records.filter(row => row.method !== 'GET')).toEqual([review]);
    expect(errors).toEqual([]); await shot('review'); await bounds('review');
    if (evidence) await writeFile(path.join(evidence, stem + '-result.json'), JSON.stringify({
      stem, emptyBefore, before, after, records, geometry, draftBefore, draftAfter, errors,
      readCheckpoints: { heldReload: pendingCount, afterPageReload, final: reads() },
      limitation: 'Fixture taxonomy setup and controlled503 delivery; real public GET/review, no product save/dispatch, worker, live Source, OS zoom or AT.'
    }, null, 2) + '\n');
  });
}
