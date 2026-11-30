import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { test } from './routeLifecycle';

const api = process.env.BROWSER_SESSION_MODE_API;
const key = 'job-browser-applied-scope:v1';
const layouts = [1366, 760, 320].flatMap(width => [1, 2].map(scale => ({ width, scale })));

for (const { width, scale } of layouts) {
  test(`Actual ranked session identity and recovery at ${width}/${scale * 100}%`, async ({ page, routes }, testInfo) => {
    test.skip(!api, 'Requires owned PostgreSQL/Redis/offline-model collected API');
    expect((await (await page.request.get(`${api}/health`)).json()).service).toBe('collected-job-smoke-api');
    const state = async () => (await (await page.request.get(`${api}/api/test/session-mode-state`)).json());
    const before = await state(); expect(before.pending_outbox).toBe(0);
    const reads = [], commands = [], errors = [];
    let failNext = false, unavailable = false;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET' && !['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(url.pathname)) {
        commands.push(url.pathname); await route.abort(); return;
      }
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      const body = request.postData() ? request.postDataJSON() : null;
      const data = url.pathname === '/api/jobs/search/export' ? await response.text() : await response.json();
      reads.push({ path: url.pathname, body, data });
      if (url.pathname === '/api/capabilities' && unavailable) {
        await route.fulfill({ response, json: { ...data, search: { semantic: { available: false }, hybrid: { available: false } } } }); return;
      }
      if (url.pathname === '/api/jobs/search' && failNext) {
        await route.fulfill({ status: 503, headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'session-mode-delivery' },
          body: JSON.stringify({ detail: 'Controlled saved-search read delivery failure' }) }); return;
      }
      await route.fulfill({ response });
    });
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true }), scale);
    const input = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
    const mode = page.getByLabel('Search mode', { exact: true });
    const searches = () => reads.filter(read => read.path === '/api/jobs/search');
    const facets = () => reads.filter(read => read.path === '/api/jobs/search/facets');
    const saved = () => page.evaluate(key => JSON.parse(sessionStorage.getItem(key)), key);
    const ready = async () => {
      await expect(input).not.toHaveAttribute('readonly', '');
      await expect(page.locator('.job-card').first()).toBeVisible();
      await expect(page.getByRole('status', { name: 'Refreshing filter counts' })).toHaveCount(0);
      await expect(page.getByRole('alert', { name: 'Job results read' })).toHaveCount(0);
    };
    await page.goto('/#jobs'); await ready();
    await input.fill('SessionMode'); await page.getByRole('button', { name: 'New search', exact: true }).click(); await ready();
    await input.fill('Python'); await page.getByRole('button', { name: 'Narrow current results', exact: true }).click(); await ready();
    const fullScope = searches().at(-1).data.applied_scope;
    const normalizedScope = (await saved()).scope;
    expect(fullScope.layers).toHaveLength(2);
    for (const retrievalMode of ['semantic', 'hybrid']) {
      await mode.selectOption(retrievalMode);
      // Reuse the complete applied criteria by explicitly editing its first layer.
      await page.getByRole('group', { name: 'Layer 1', exact: true }).getByRole('button', { name: 'Edit layer' }).click();
      await page.getByRole('button', { name: 'Apply layer changes', exact: true }).click(); await ready();
      expect(searches().at(-1).body.retrieval_mode).toBe(retrievalMode);
      expect(searches().at(-1).data.result_kind).toBe('ranked');
      const accepted = searches().at(-1).data;
      expect(accepted.applied_scope).toEqual(fullScope);
      expect((await saved()).retrieval_mode).toBe(retrievalMode);
      await input.fill('Unapplied Rust'); await mode.selectOption('lexical');
      await page.reload(); await ready();
      expect(searches().at(-1).body.retrieval_mode).toBe(retrievalMode);
      expect(searches().at(-1).data.result_kind).toBe('ranked');
      expect(searches().at(-1).data.jobs.map(job => job.id)).toEqual(accepted.jobs.map(job => job.id));
      expect(searches().at(-1).body.scope).toEqual(normalizedScope);
      expect(searches().at(-1).body.page).toBe(1);
      expect(facets().at(-1).body.retrieval_mode).toBe(retrievalMode);
      await expect(mode).toHaveValue(retrievalMode); await expect(input).toHaveValue('');
      await expect(page.getByRole('region', { name: 'Restored search draft' })).toHaveCount(0);
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: /^Export \d+ results$/ }).click();
      const csv = await readFile(await (await download).path(), 'utf8');
      const exported = reads.filter(read => read.path === '/api/jobs/search/export').at(-1);
      expect(exported.body).toEqual({ scope: fullScope, retrieval_mode: retrievalMode }); expect(csv).toBe(exported.data);
      expect(csv).toContain('Session Mode 平台 Role'); expect(csv).not.toContain('Unapplied Rust');
      const opener = page.getByRole('button', { name: /^View Session Mode 平台 Role/ }).first();
      await opener.focus(); await page.keyboard.press('Enter'); await expect(page.getByRole('dialog')).toBeVisible();
      await page.getByRole('button', { name: 'Close job details' }).click(); await expect(opener).toBeFocused();
      await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Companies', exact: true }).click();
      await page.getByRole('heading', { name: 'Companies', exact: true }).waitFor();
      await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Job Browser', exact: true }).click(); await ready();
      expect(searches().at(-1).body.retrieval_mode).toBe(retrievalMode); expect(searches().at(-1).body.scope).toEqual(normalizedScope);
    }
    const raw = await page.evaluate(key => sessionStorage.getItem(key), key);
    failNext = true; unavailable = true;
    await page.reload();
    const alert = page.getByRole('alert', { name: 'Job results read' });
    await expect(alert).toContainText('Controlled saved-search read delivery failure');
    await expect(alert).toContainText('session-mode-delivery');
    await expect(mode).toHaveValue('hybrid');
    const preview = page.getByRole('region', { name: 'Restored search draft' });
    await expect(preview).toContainText('Layer 2: Text: Python');
    expect(await page.evaluate(key => sessionStorage.getItem(key), key)).toBe(raw);
    await expect(page.getByRole('button', { name: 'New search', exact: true })).toBeDisabled();
    await input.fill('SessionMode warehouse'); await mode.selectOption('lexical');
    failNext = false;
    await page.getByRole('button', { name: 'Retry job results', exact: true }).focus(); await page.keyboard.press('Enter'); await ready();
    expect(searches().at(-1).body).toMatchObject({ scope: normalizedScope, retrieval_mode: 'hybrid' });
    await expect(input).toHaveValue('SessionMode warehouse'); await expect(mode).toHaveValue('lexical');
    await expect(preview).toContainText('Layer 2: Text: Python'); expect((await saved()).retrieval_mode).toBe('hybrid');
    if (width === 320 && scale === 2) await preview.screenshot({ path: `/tmp/job-scraper-session-mode-${testInfo.project.name}.png` });
    await page.getByRole('button', { name: 'New search', exact: true }).click(); await ready();
    expect(searches().at(-1).body.scope.layers.map(layer => [layer.client_id, layer.text_expression])).toEqual([
      [fullScope.layers[0].client_id, 'SessionMode warehouse'], [fullScope.layers[1].client_id, 'Python'],
    ]);
    expect((await saved()).retrieval_mode).toBe('lexical');
    unavailable = false;
    await page.getByRole('button', { name: 'Retry search availability', exact: true }).click();
    await expect(mode.locator('option[value="semantic"]')).toBeEnabled();
    await mode.selectOption('semantic');
    await page.goto('/#jobs?source_site=jobsdb'); await ready();
    expect(searches().at(-1).body.retrieval_mode).toBe('lexical');
    expect(searches().at(-1).body.scope.layers[0].structured_filters.source_site).toBe('jobsdb'); await expect(mode).toHaveValue('lexical');
    const geometry = await page.locator('#main-content').evaluate(main => ({ width: main.clientWidth, scroll: main.scrollWidth }));
    expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
    const after = await state(); expect(after.snapshot).toEqual(before.snapshot); expect(after.pending_outbox).toBe(0);
    expect(commands).toEqual([]); expect(errors).toEqual([]);
    console.log(JSON.stringify({ width, scale, tables: Object.keys(before.snapshot).length, reads: searches().length, geometry, actualRankedModes: 2 }));
  });
}
