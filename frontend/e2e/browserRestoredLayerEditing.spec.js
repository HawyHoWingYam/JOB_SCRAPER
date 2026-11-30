import { test, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { normalizeScopeForSubmit } from '../src/components/jobBrowserScopeUtils';

const api = process.env.RESTORED_LAYER_NATIVE_API;
const evidence = process.env.RESTORED_LAYER_EVIDENCE_DIR;
const savedKey = 'job-browser-saved-searches:v1';
const sessionKey = 'job-browser-applied-scope:v1';
const broken = { layers: [
  { client_id: 'base', text_expression: 'Calendar boundary contract', structured_filters: { source_site: 'jobsdb', salary_min: 0, location: 'Hong Kong' } },
  { client_id: 'posted', text_expression: 'Python', structured_filters: { posted_date_from: '0001-01-01', posted_date_to: '1900-02-29' } },
  { client_id: 'experience', text_expression: 'contract', structured_filters: { experience_years_from: '5', experience_years_to: '3' } },
] };

for (const width of [1366, 760, 320]) for (const scale of [100, 200]) {
  test(`restored layer repair ${width}px ${scale}%`, async ({ page }, info) => {
    test.skip(!api, 'Requires owned PostgreSQL restored-layer harness.');
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 200) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    const reads = [], errors = [];
    let failNext = false;
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const request = route.request(), pathname = new URL(request.url()).pathname;
      expect(request.method() === 'GET' || (request.method() === 'POST' && ['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(pathname))).toBe(true);
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      const record = { pathname, method: request.method(), body: request.postDataJSON(), status: response.status(),
        result: pathname === '/api/jobs/search' ? await response.json() : null,
        csv: pathname === '/api/jobs/search/export' ? await response.text() : null,
        rowCount: response.headers()['x-export-row-count'] || null };
      reads.push(record);
      if (pathname === '/api/jobs/search' && failNext) {
        failNext = false; record.delivered = 503;
        await route.fulfill({ status: 503, headers: { 'X-Request-ID': 'restored-layer-delivery' }, json: { detail: 'Controlled complete-scope delivery failure' } });
      } else await route.fulfill({ response });
    });
    const state = async () => (await (await page.request.get(`${api}/api/test/restored-layer-state`)).json());
    const before = await state(); expect(Object.keys(before.snapshot)).toHaveLength(44);
    const invalid = await page.request.post(`${api}/api/jobs/search`, { data: { scope: broken } }); expect(invalid.status()).toBe(422);
    await page.addInitScript(({ key, scope }) => { if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify({ version: 1, entries: [{
      id: 'broken', name: 'Broken three layers', scope, retrieval_mode: 'lexical', saved_at: '2026-10-10T00:00:00Z', date_policy: 'fixed', ordering: 'server_default',
    }] })); }, { key: savedKey, scope: broken });
    await page.goto('/#jobs');
    await page.evaluate(next => { document.documentElement.style.fontSize = `${16 * next / 100}px`; }, scale);
    await expect(page.getByRole('article')).toHaveCount(24);
    await expect(page.getByRole('status', { name: 'Refreshing filter counts' })).toHaveCount(0);
    const searches = () => reads.filter(record => record.pathname === '/api/jobs/search');
    const input = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
    const region = page.getByRole('region', { name: 'Restored search draft' });
    const edit = layer => page.getByRole('button', { name: `Edit restored layer ${layer}`, exact: true });
    const submit = async () => {
      const response = page.waitForResponse(value => new URL(value.url()).pathname === '/api/jobs/search');
      await page.getByRole('button', { name: 'New search', exact: true }).click();
      expect((await response).status()).toBe(200);
      await expect(page.getByRole('status', { name: 'Refreshing filter counts' })).toHaveCount(0);
      return searches().at(-1).result;
    };
    const download = async count => {
      const event = page.waitForEvent('download');
      await page.getByRole('button', { name: `Export ${count} results`, exact: true }).click();
      const bytes = await readFile(await (await event).path(), 'utf8');
      const exported = reads.filter(record => record.pathname === '/api/jobs/search/export').at(-1);
      expect(exported.rowCount).toBe(String(count)); expect(bytes).toBe(exported.csv);
      return { bytes, exported };
    };
    const session = await page.evaluate(key => sessionStorage.getItem(key), sessionKey);
    const count = searches().length;
    await page.locator('.saved-searches summary').click();
    await page.getByRole('button', { name: /^Restore Broken three layers/ }).click();
    await expect(page.getByRole('button', { name: 'New search', exact: true })).toBeDisabled();
    await expect(page.getByRole('alert', { name: 'Restored layer 2 validation' })).toContainText('Posting dates must be valid');
    await expect(page.getByRole('alert', { name: 'Restored layer 3 validation' })).toContainText('Experience from must be on or before');
    await input.press('Enter'); expect(searches()).toHaveLength(count);
    await edit(2).click(); await expect(input).toBeFocused(); await expect(input).toHaveValue('Python');
    await expect(edit(2)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByLabel('Date To', { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await page.getByRole('button', { name: 'Correct range', exact: true }).click();
    await expect(page.getByLabel('Date To', { exact: true })).toBeFocused();
    await page.getByLabel('Date To', { exact: true }).fill('9999-12-31');
    await expect(page.getByRole('button', { name: 'New search', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Last 7 days', exact: true }).click();
    await page.getByRole('button', { name: 'Reset filters', exact: true }).click();
    await expect(input).toHaveValue('Python');
    await page.getByLabel('Date From', { exact: true }).fill('0001-01-01');
    await page.getByLabel('Date To', { exact: true }).fill('9999-12-31');
    await edit(1).click(); await input.fill('Calendar boundary');
    await edit(3).click(); await page.getByLabel('Job experience from', { exact: true }).fill('0');
    await page.getByLabel('Job experience to', { exact: true }).fill('2');
    await edit(2).click(); await expect(page.getByLabel('Date To', { exact: true })).toHaveValue('9999-12-31');
    await edit(1).click(); await expect(input).toHaveValue('Calendar boundary');
    await expect(region).toContainText('Salary minimum: 0'); await expect(region).toContainText('Location: Hong Kong');
    expect(searches()).toHaveLength(count);
    expect(await page.evaluate(key => sessionStorage.getItem(key), sessionKey)).toBe(session);
    const geometry = await Promise.all([1, 2, 3].map(layer => edit(layer).evaluate(element => {
      const rect = element.getBoundingClientRect(); return { left: rect.left, right: rect.right, height: rect.height, width: innerWidth, font: getComputedStyle(element).fontSize };
    })));
    await expect(region.getByText('Editing this layer', { exact: true })).toHaveCount(1);
    for (const rect of geometry) { expect(rect.left).toBeGreaterThanOrEqual(0); expect(rect.right).toBeLessThanOrEqual(width); expect(rect.height).toBeGreaterThanOrEqual(44); }
    if (evidence) {
      await mkdir(evidence, { recursive: true }); await edit(1).scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(evidence, `${info.project.name}-${width}-${scale}-layers.png`) });
    }
    await page.getByLabel('New search draft', { exact: true }).check();
    await page.getByLabel('Search name', { exact: true }).fill('Corrected complete draft');
    await page.getByRole('button', { name: 'Save named search', exact: true }).click();
    const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).entries.find(entry => entry.name === 'Corrected complete draft'), savedKey);
    expect(saved.scope.layers.map(layer => layer.client_id)).toEqual(['base', 'posted', 'experience']);
    const complete = await submit(); expect(complete.total).toBe(27);
    expect(normalizeScopeForSubmit(complete.applied_scope)).toEqual(saved.scope);
    await expect(region).toHaveCount(0);
    const next = page.waitForResponse(response => new URL(response.url()).pathname === '/api/jobs/search');
    await page.getByRole('button', { name: 'Next', exact: true }).click(); expect((await next).status()).toBe(200);
    await expect(page.getByRole('article')).toHaveCount(3);
    await input.fill('unapplied local draft');
    const opener = page.getByRole('button', { name: /^View Calendar .* at Calendar Company$/ }).first();
    await opener.click(); await expect(page.getByRole('dialog')).toBeVisible(); await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0); await expect(opener).toBeFocused(); await expect(input).toHaveValue('unapplied local draft');
    const fullCsv = await download(27); expect(fullCsv.bytes).not.toContain('Calendar undated');
    expect(fullCsv.exported.body.scope).toEqual(complete.applied_scope);
    await page.reload(); await expect(page.getByRole('button', { name: 'Export 27 results', exact: true })).toBeEnabled();
    expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).entries.find(entry => entry.name === 'Corrected complete draft'), savedKey)).toEqual(saved);
    await page.evaluate(nextScale => { document.documentElement.style.fontSize = `${16 * nextScale / 100}px`; }, scale);
    await page.locator('.saved-searches summary').click();
    await page.getByRole('button', { name: /^Restore Corrected complete draft/ }).click();
    await edit(2).click();
    await page.getByLabel('Date From', { exact: true }).fill('2026-10-10'); await page.getByLabel('Date To', { exact: true }).fill('2026-10-10');
    failNext = true;
    await page.getByRole('button', { name: 'New search', exact: true }).click();
    await expect(page.getByRole('alert', { name: 'Job results read' })).toContainText('Controlled complete-scope delivery failure');
    const submitted = searches().at(-1); expect(submitted.result.total).toBe(24); expect(submitted.delivered).toBe(503);
    await edit(3).click(); await input.fill('boundary Python');
    await edit(2).click(); await expect(input).toHaveValue('Python');
    await page.getByRole('button', { name: 'Retry job results', exact: true }).click();
    await expect(page.getByRole('alert', { name: 'Job results read' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Export 24 results', exact: true })).toBeEnabled();
    const retried = searches().at(-1); expect(retried.body).toEqual(submitted.body);
    await expect(input).toHaveValue('Python'); await expect(region).toContainText('Text: boundary Python');
    await expect(edit(2)).toHaveAttribute('aria-pressed', 'true');
    const retriedCsv = await download(24); expect(retriedCsv.exported.body.scope).toEqual(retried.result.applied_scope);
    expect(retriedCsv.exported.body.scope.layers[2].text_expression).toBe('contract');
    const later = await submit(); expect(later.total).toBe(24); expect(later.applied_scope.layers[2].text_expression).toBe('boundary Python');
    await expect(region).toHaveCount(0); await expect(input).toHaveValue('');
    const after = await state(); expect(after).toEqual(before); expect(errors).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (evidence) {
      await mkdir(evidence, { recursive: true }); const stem = `${info.project.name}-${width}-${scale}`;
      await writeFile(path.join(evidence, `${stem}.json`), JSON.stringify({ before, after, saved, complete, submitted, retried, later, reads, errors, geometry }, null, 2));
      await writeFile(path.join(evidence, `${stem}-27.csv`), fullCsv.bytes); await writeFile(path.join(evidence, `${stem}-24.csv`), retriedCsv.bytes);
      await page.screenshot({ path: path.join(evidence, `${stem}.png`), fullPage: true });
    }
  });
}
