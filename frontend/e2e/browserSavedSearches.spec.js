import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { test } from './routeLifecycle.js';
import { setSettingsTextSize } from './settingsReflowAssertions.js';
import { expectWholeWords } from './textGeometryAssertions.js';

const key = 'job-browser-saved-searches:v1';
const evidenceDir = process.env.NAMED_STORAGE_LEGACY_EVIDENCE_DIR || '/tmp';
for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Named searches preserve scope and local outcomes at ${width}/${scale * 100}%`, async ({ page, routes }, info) => {
    const api = process.env.PACING_RECOVERY_API;
    test.skip(!api?.includes(':8014'), 'Requires owned evidence API/PostgreSQL');
    expect((await (await page.request.get(`${api}/health`)).json()).service).toBe('job-detail-evidence-smoke-api');
    const state = async () => (await (await page.request.get(`${api}/api/test/saved-search-state`)).json());
    const before = await state(), reads = [], commands = [], errors = [];
    let failSearch = false;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET' && !['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(url.pathname)) {
        commands.push(url.pathname); await route.abort(); return;
      }
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      reads.push({ path: url.pathname, body: request.postData() ? request.postDataJSON() : null,
        result: url.pathname === '/api/jobs/search' ? await response.json() : null,
        csvText: url.pathname === '/api/jobs/search/export' ? await response.text() : null,
        exportCount: url.pathname === '/api/jobs/search/export' ? response.headers()['x-export-row-count'] : null });
      if (url.pathname === '/api/jobs/search' && failSearch) {
        failSearch = false;
        await route.fulfill({ status: 503, headers: { 'X-Request-ID': 'named-search-read-recovery' }, json: { detail: 'Controlled named search delivery failure' } });
      } else await route.fulfill({ response });
    });
    await page.setViewportSize({ width, height: 900 }); await setSettingsTextSize(page, scale);
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(key => {
      window.blockNamedSearchStorage = false;
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name, value) {
        if (name === key && window.blockNamedSearchStorage) throw new DOMException('Controlled quota', 'QuotaExceededError');
        return original.call(this, name, value);
      };
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ version: 1, entries: [{
        id: 'retained-meaning', name: 'Previously saved Meaning', retrieval_mode: 'semantic',
        saved_at: '2026-10-01T00:00:00Z', date_policy: 'fixed', ordering: 'server_default',
        scope: { layers: [{ client_id: 'historical', text_expression: 'Python', structured_filters: {
          salary_min: 0, posted_date_from: '2026-10-01', posted_date_to: '2026-10-07',
          source_classification_ids: ['jobsdb:retained-missing-code'],
        } }] },
      }] }));
    }, key);
    const input = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
    const searches = () => reads.filter(read => read.path === '/api/jobs/search');
    const saved = page.locator('details.saved-searches');
    const entries = async () => page.evaluate(key => JSON.parse(localStorage.getItem(key)).entries, key);
    const ready = async count => {
      await expect(input).not.toHaveAttribute('readonly', '');
      await expect(page.locator('.job-card')).toHaveCount(count);
      await expect(page.getByRole('status', { name: 'Refreshing filter counts' })).toHaveCount(0);
    };
    const save = async name => {
      await saved.getByLabel('Search name', { exact: true }).fill(name);
      await saved.getByRole('button', { name: 'Save named search', exact: true }).focus(); await page.keyboard.press('Enter');
      await expect(saved.getByRole('status', { name: 'Saved searches', exact: true })).toContainText(`Saved “${name}”`);
    };
    const restored = page.getByRole('region', { name: 'Restored search draft', exact: true });
    try {
      await page.goto('/#jobs'); await ready(5);
      await expect(saved).not.toHaveAttribute('open', '');
      if (width === 1366 && scale === 1) expect((await page.locator('.job-card').first().boundingBox()).y).toBeLessThan(900);
      const start = searches().length;
      // Fixed benchmark: two text fills and two explicit actions, two searches.
      await input.fill('Evidence'); await page.getByRole('button', { name: 'New search', exact: true }).click(); await ready(3);
      await input.fill('Python'); await page.getByRole('button', { name: 'Narrow current results', exact: true }).click(); await ready(1);
      expect(searches().length - start).toBe(2);
      const applied = searches().at(-1).body.scope;
      const accepted = searches().at(-1).result.applied_scope;
      await saved.locator('summary').click(); await save('常用 Python / Posting');
      expect((await entries()).find(entry => entry.name === '常用 Python / Posting').scope).toEqual(applied);
      await input.fill('later unapplied');
      await saved.getByRole('radio', { name: 'New search draft', exact: true }).check(); await save('Unapplied draft');
      expect((await entries()).find(entry => entry.name === 'Unapplied draft').scope.layers.map(layer => layer.text_expression)).toEqual(['later unapplied']);
      await page.getByRole('button', { name: 'Discard draft', exact: true }).click();
      await page.getByRole('group', { name: 'Layer 1', exact: true }).getByRole('button', { name: 'Edit layer' }).click();
      await input.fill('posting');
      await expect(saved.getByRole('region', { name: 'Criteria to save' })).toContainText('Layer 2: Text: Python');
      await expect(saved.getByRole('radio', { name: 'Layer changes draft', exact: true })).toBeChecked();
      const choices = await saved.locator('.saved-search-source label').evaluateAll(labels => labels.map(label => {
        const text = label.querySelector('span'), rect = text.getBoundingClientRect();
        const range = document.createRange(); range.selectNodeContents(text);
        return { text: text.textContent, height: label.getBoundingClientRect().height,
          edge: rect.right, right: range.getBoundingClientRect().right };
      }));
      for (const choice of choices) { expect(choice.height).toBeGreaterThanOrEqual(44); expect(choice.right).toBeLessThanOrEqual(choice.edge + 1); }
      await expectWholeWords(saved.locator('.saved-search-source span'), 3);
      if (width === 320 && scale === 2) { await saved.locator('.saved-search-source').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${evidenceDir}/job-scraper-saved-search-${info.project.name}-source.png` }); }
      await save('Edited multi-layer');
      const edited = (await entries()).find(entry => entry.name === 'Edited multi-layer').scope;
      expect(edited.layers.map(layer => layer.text_expression)).toEqual(['posting', 'Python']);
      expect(edited.layers.map(layer => layer.client_id)).toEqual(applied.layers.map(layer => layer.client_id));
      const count = searches().length, hash = new URL(page.url()).hash;
      const session = await page.evaluate(() => sessionStorage.getItem('job-browser-applied-scope:v1'));
      await saved.getByRole('button', { name: /Restore Previously saved Meaning/ }).click();
      await expect(restored).toContainText('Salary minimum: 0');
      await expect(restored).toContainText('Posted from: 2026-10-01');
      await expect(restored).toContainText('jobsdb:retained-missing-code');
      await expect(page.getByLabel('Search mode', { exact: true })).toHaveValue('semantic');
      await expect(page.getByRole('button', { name: 'New search', exact: true })).toBeDisabled();
      expect(searches()).toHaveLength(count); expect(new URL(page.url()).hash).toBe(hash);
      expect(await page.evaluate(() => sessionStorage.getItem('job-browser-applied-scope:v1'))).toBe(session);
      await saved.getByRole('button', { name: /Restore Edited multi-layer/ }).click();
      await expect(input).toBeFocused(); await expect(restored).toContainText('Layer 2: Text: Python');
      const download = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export 1 results', exact: true }).click();
      const csv = await readFile(await (await download).path(), 'utf8');
      const exported = reads.filter(read => read.path === '/api/jobs/search/export').at(-1);
      expect(csv).toContain('evidence-stale,'); expect(csv).toBe(exported.csvText);
      expect(exported.exportCount).toBe('1'); expect(exported.body.scope).toEqual(accepted);
      failSearch = true;
      await page.getByRole('button', { name: 'New search', exact: true }).click();
      await expect(page.getByRole('alert', { name: 'Job results read', exact: true })).toContainText('named-search-read-recovery');
      expect(searches().at(-1).body.scope).toEqual(edited);
      await input.fill('Evidence');
      await page.getByRole('button', { name: 'Retry job results', exact: true }).click(); await ready(1);
      expect(searches().at(-1).body.scope).toEqual(edited);
      await expect(restored).toContainText('Layer 1: Text: Evidence'); await expect(restored).toContainText('Layer 2: Text: Python');
      await page.reload(); await ready(1); await saved.locator('summary').click();
      expect((await entries()).map(entry => entry.name)).toEqual(['Edited multi-layer', 'Unapplied draft', '常用 Python / Posting', 'Previously saved Meaning']);
      await page.getByRole('button', { name: 'Clear all layers', exact: true }).click(); await ready(5);
      const reuseStart = searches().length;
      await saved.getByRole('button', { name: /Restore 常用 Python \/ Posting/ }).click();
      expect(searches()).toHaveLength(reuseStart);
      await page.getByRole('button', { name: 'New search', exact: true }).click(); await ready(1);
      expect(searches().length - reuseStart).toBe(1);
      expect(searches().at(-1).body.scope).toEqual(applied);
      const opener = page.getByRole('button', { name: 'View Evidence Stale Role at Evidence Company', exact: true });
      await opener.click(); await expect(page.getByRole('dialog')).toBeVisible();
      await page.getByRole('button', { name: 'Close job details', exact: true }).click(); await expect(opener).toBeFocused();
      const original = await entries();
      await page.evaluate(() => { window.blockNamedSearchStorage = true; });
      await saved.getByRole('radio', { name: 'Applied results', exact: true }).check(); await saved.getByLabel('Search name', { exact: true }).fill('Quota retry');
      await saved.getByRole('button', { name: 'Save named search', exact: true }).click();
      await expect(saved.getByRole('alert', { name: 'Saved searches', exact: true })).toContainText('could not be accessed');
      await expect(saved.getByLabel('Search name', { exact: true })).toHaveValue('Quota retry');
      await expect(saved.getByRole('status', { name: 'Saved searches', exact: true })).toHaveCount(0);
      expect(await entries()).toEqual(original);
      await saved.getByRole('button', { name: 'Remove saved search Edited multi-layer', exact: true }).click();
      expect(await entries()).toEqual(original);
      await page.evaluate(() => { window.blockNamedSearchStorage = false; });
      await saved.getByRole('button', { name: 'Retry saved searches', exact: true }).click();
      await expect(saved.getByRole('alert', { name: 'Saved searches', exact: true })).toHaveCount(0); await save('Quota retry');
      const remove = saved.getByRole('button', { name: 'Remove saved search Edited multi-layer', exact: true });
      await remove.focus(); await page.keyboard.press('Enter'); await expect(saved.getByLabel('Search name', { exact: true })).toBeFocused();
      expect((await entries()).map(entry => entry.name)).not.toContain('Edited multi-layer');
      await expect(saved.getByText('Dates are saved as exact dates, including presets. They do not advance on restore. Results use the current server ordering.', { exact: true })).toBeVisible();
      const geometry = await saved.evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth,
        mainWidth: document.querySelector('main').clientWidth, mainScroll: document.querySelector('main').scrollWidth }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1); expect(geometry.mainScroll).toBeLessThanOrEqual(geometry.mainWidth + 1);
      if (width === 320 && scale === 2) { await saved.getByLabel('Search name', { exact: true }).scrollIntoViewIfNeeded(); await page.screenshot({ path: `${evidenceDir}/job-scraper-saved-search-${info.project.name}.png` }); }
      expect(await state()).toEqual(before); expect(commands).toEqual([]); expect(errors).toEqual([]);
      console.log(JSON.stringify({ width, scale, storedTables: Object.keys(before).length, geometry, rebuildActions: 4, rebuildSearches: 2, restoreActions: 2, restoreSearches: 1, named: (await entries()).length }));
    } finally { await routes.remove(); }
  });
}
