import { test, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const api = process.env.CALENDAR_NATIVE_API;
const evidenceDir = process.env.CALENDAR_EVIDENCE_DIR;
const sessionKey = 'job-browser-applied-scope:v1';
const message = 'Posting dates must be valid calendar dates from 0001-01-01 to 9999-12-31.';
const layouts = [1366, 760, 320].flatMap(width => [100, 200].map(scale => ({ width, scale })));

for (const { width, scale } of layouts) {
  test(`calendar date correction ${width}px ${scale}%`, async ({ page }, testInfo) => {
    test.skip(!api, 'Requires the dedicated PostgreSQL calendar harness.');
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 200) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    const requests = [];
    await page.route('**/api/**', async route => {
      const request = route.request(), url = new URL(request.url());
      expect(request.method() === 'GET' || (request.method() === 'POST' && ['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(url.pathname))).toBe(true);
      requests.push({ method: request.method(), path: url.pathname, body: request.postDataJSON() });
      await route.continue();
    });
    const before = await (await page.request.get(`${api}/api/test/calendar-state`)).json();
    expect(Object.keys(before.snapshot)).toHaveLength(44);
    // Confirm the actual API contract independently of the client correction.
    const invalid = await page.request.post(`${api}/api/jobs/search`, { data: { scope: { layers: [{ client_id: 'probe', structured_filters: { posted_date_to: '10000-01-01' } }] } } });
    expect(invalid.status()).toBe(422);
    await page.goto('/#jobs');
    await page.evaluate(next => { document.documentElement.style.fontSize = `${16 * next / 100}px`; }, scale);
    const input = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
    const toggle = page.getByRole('button', { name: 'Filters', exact: true });
    const searches = () => requests.filter(request => request.path === '/api/jobs/search');
    const submit = async (name = 'New search') => {
      const result = page.waitForResponse(response => new URL(response.url()).pathname === '/api/jobs/search');
      await page.getByRole('button', { name, exact: true }).click();
      const response = await result;
      expect(response.status()).toBe(200);
      await expect(page.getByRole('status', { name: 'Refreshing filter counts' })).toHaveCount(0);
      return response.json();
    };
    await expect(page.getByRole('article')).toHaveCount(24);
    await input.fill('Calendar boundary contract');
    const applied = await submit();
    expect(applied.total).toBe(28);
    const saved = await page.evaluate(key => sessionStorage.getItem(key), sessionKey);
    await toggle.click();
    const from = page.getByLabel('Date From', { exact: true }), to = page.getByLabel('Date To', { exact: true });
    await to.fill('10000-01-01');
    await expect(page.locator('#job-browser-range-error')).toHaveText(message);
    await expect(to).toHaveAttribute('aria-invalid', 'true');
    await expect(from).not.toHaveAttribute('aria-invalid');
    expect(await to.evaluate(element => ({ value: element.value, rangeOverflow: element.validity.rangeOverflow }))).toEqual({ value: '10000-01-01', rangeOverflow: true });
    await expect(page.getByRole('button', { name: 'New search', exact: true })).toBeDisabled();
    const controlGeometry = await Promise.all([from, to].map(endpoint => endpoint.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right, height: rect.height, viewport: innerWidth };
    })));
    for (const rect of controlGeometry) {
      expect(rect.left).toBeGreaterThanOrEqual(0);
      expect(rect.right).toBeLessThanOrEqual(rect.viewport);
      expect(rect.height).toBeGreaterThanOrEqual(44);
    }
    if (evidenceDir) {
      await mkdir(evidenceDir, { recursive: true });
      await to.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(evidenceDir, `${testInfo.project.name}-${width}-${scale}-invalid.png`) });
    }
    const count = searches().length;
    await input.press('Enter');
    await toggle.click();
    await page.getByRole('button', { name: 'Correct range', exact: true }).click();
    await expect(to).toBeFocused(); await expect(to).toHaveValue('10000-01-01');
    expect(searches()).toHaveLength(count);
    expect(await page.evaluate(key => sessionStorage.getItem(key), sessionKey)).toBe(saved);
    await expect(page.getByRole('article')).toHaveCount(24);
    await to.fill('9999-12-31'); await from.fill('0001-01-01');
    await expect(page.getByRole('alert')).toHaveCount(0);
    for (const endpoint of [from, to]) {
      await expect(endpoint).toHaveAttribute('min', '0001-01-01');
      await expect(endpoint).toHaveAttribute('max', '9999-12-31');
      await expect(endpoint).not.toHaveAttribute('aria-invalid');
      expect(await endpoint.evaluate(element => element.validity.valid)).toBe(true);
    }
    // A successful New search clears its submitted editor. Reenter the text
    // explicitly for the next replacement search rather than assuming a draft.
    await input.fill('Calendar boundary contract');
    const bounded = await submit(); expect(bounded.total).toBe(27);
    expect(bounded.applied_scope.layers[0].text_expression).toBe('Calendar boundary contract');
    const nextRead = page.waitForResponse(response => new URL(response.url()).pathname === '/api/jobs/search');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    const next = await nextRead; expect(next.status()).toBe(200);
    expect((await next.json()).jobs).toHaveLength(3); await expect(page.getByRole('article')).toHaveCount(3);
    await input.fill('unapplied calendar draft');
    const opener = page.getByRole('button', { name: /^View Calendar .* at Calendar Company$/ }).first();
    await opener.click(); await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(opener).toBeFocused(); await expect(input).toHaveValue('unapplied calendar draft');
    const download = page.waitForEvent('download');
    const exportResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/jobs/search/export');
    await page.getByRole('button', { name: 'Export 27 results', exact: true }).click();
    const csv = await readFile(await (await download).path(), 'utf8');
    const exported = await exportResponse;
    expect(exported.status()).toBe(200); expect(exported.headers()['x-export-row-count']).toBe('27');
    expect(csv).toContain('Calendar first-year'); expect(csv).toContain('Calendar last-year');
    expect(csv).not.toContain('Calendar undated'); expect(csv.trim().split('\n')).toHaveLength(28);
    const exportRead = requests.filter(request => request.path === '/api/jobs/search/export').at(-1);
    expect(exportRead.body.scope.layers).toHaveLength(1);
    expect(exportRead.body.scope.layers[0]).toMatchObject({
      client_id: bounded.applied_scope.layers[0].client_id,
      text_expression: 'Calendar boundary contract',
      structured_filters: { posted_date_from: '0001-01-01', posted_date_to: '9999-12-31' },
    });
    // Chromium hands this response to its download manager; read the same
    // actual API export separately to verify bytes rather than its empty body.
    const directExport = await page.request.post(`${api}/api/jobs/search/export`, { data: exportRead.body });
    expect(directExport.status()).toBe(200);
    expect(directExport.headers()['x-export-row-count']).toBe('27');
    expect(csv).toBe(await directExport.text());
    await page.reload(); await expect(page.getByRole('button', { name: 'Export 27 results', exact: true })).toBeEnabled();
    await page.evaluate(next => { document.documentElement.style.fontSize = `${16 * next / 100}px`; }, scale);
    if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
    // Both accepted extremes and a leap-day include their final microsecond.
    const outcomes = [];
    for (const [value, title] of [['0001-01-01', 'Calendar first-year'], ['9999-12-31', 'Calendar last-year'], ['2000-02-29', 'Calendar leap-day']]) {
      await input.fill('Calendar boundary contract'); await from.fill(value); await to.fill(value);
      const result = await submit(); expect(result.total).toBe(1); expect(result.jobs[0].title).toBe(title);
      outcomes.push({ value, result });
    }
    // Imported local criteria stay editable and are validated before applying.
    await page.evaluate(() => localStorage.setItem('job-browser-saved-searches:v1', JSON.stringify({ version: 1, entries: [{
      id: 'broken-calendar', name: 'Broken calendar', retrieval_mode: 'lexical', saved_at: '2026-10-10T00:00:00Z', date_policy: 'fixed', ordering: 'server_default',
      scope: { layers: [{ client_id: 'restored', text_expression: 'Calendar boundary contract', structured_filters: { posted_date_to: '1900-02-29' } }] },
    }] })));
    await page.reload(); await expect(page.getByRole('button', { name: 'Export 1 results', exact: true })).toBeEnabled();
    await page.evaluate(next => { document.documentElement.style.fontSize = `${16 * next / 100}px`; }, scale);
    await page.locator('.saved-searches summary').click();
    const restoredCount = searches().length;
    await page.getByRole('button', { name: /^Restore Broken calendar/ }).click();
    await expect(page.locator('#job-browser-range-error')).toHaveText(message);
    await expect(to).toHaveAttribute('aria-invalid', 'true');
    await input.press('Enter'); expect(searches()).toHaveLength(restoredCount);
    await page.getByRole('button', { name: 'Correct range', exact: true }).click(); await expect(to).toBeFocused();
    await to.fill('2000-02-29');
    const repaired = await submit(); expect(repaired.total).toBe(2); // first-year + leap-day; undated excluded.
    const geometry = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth }));
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.width);
    const after = await (await page.request.get(`${api}/api/test/calendar-state`)).json();
    expect(after).toEqual(before);
    if (evidenceDir) {
      await mkdir(evidenceDir, { recursive: true });
      const stem = `${testInfo.project.name}-${width}-${scale}`;
      await writeFile(path.join(evidenceDir, `${stem}.json`), JSON.stringify({ before, after, applied, bounded, outcomes, repaired, requests, geometry, controlGeometry }, null, 2));
      await writeFile(path.join(evidenceDir, `${stem}.csv`), csv);
      await page.screenshot({ path: path.join(evidenceDir, `${stem}.png`), fullPage: true });
    }
  });
}
