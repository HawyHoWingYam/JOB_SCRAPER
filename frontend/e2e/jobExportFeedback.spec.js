import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

function parseCsv(text) {
  return JSON.parse(execFileSync('python3', ['-c', 'import csv,io,json,sys; print(json.dumps(list(csv.DictReader(io.StringIO(sys.stdin.read())))))'], { input: text, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }));
}

for (const mode of ['lexical', 'semantic', 'hybrid']) {
  test(`loaded cross-origin CSV count remains readable in ${mode} mode`, async ({ page }) => {
    test.skip(process.env.LIVE_EXPORT_FEEDBACK !== '1', 'Requires the deployed local frontend/API; read-only shared corpus');
    test.setTimeout(90_000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width: 760, height: 900 });
    await page.goto('/#jobs');
    await expect(page.getByRole('article').first()).toBeVisible();
    await expect(page.getByRole('status', { name: 'Loading search availability' })).toHaveCount(0);
    await page.getByLabel('Search mode', { exact: true }).selectOption(mode);
    await page.getByPlaceholder('Search Job Description...').fill('Python');
    const searchResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/jobs/search' && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'New search', exact: true }).click();
    const search = await searchResponse;
    expect(search.ok()).toBeTruthy();
    const result = await search.json();
    expect(result.export_max_rows).toBe(10000);
    const button = page.getByRole('button', { name: /^Export \d+ results$/ });
    await expect(button).toBeEnabled();
    const downloaded = page.waitForEvent('download');
    const exportResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/jobs/search/export');
    await button.click();
    const exported = await exportResponse;
    expect(exported.ok()).toBeTruthy();
    const file = await downloaded;
    const rows = parseCsv(await readFile(await file.path(), 'utf8'));
    expect(file.suggestedFilename()).toBe('job-search-export.csv');
    expect(Number(exported.headers()['x-export-row-count'])).toBe(rows.length);
    await expect(page.getByRole('status', { name: 'CSV export', exact: true })).toHaveText(`CSV prepared: ${rows.length.toLocaleString()} rows; download requested.`);
    // Dev pages normally proxy /api. Exercise the same shipped client against
    // the actual different-origin API as well, without route interception.
    const apiOrigin = process.env.LIVE_EXPORT_API_ORIGIN || 'http://localhost:8000';
    expect(new URL(apiOrigin).origin).not.toBe(new URL(page.url()).origin);
    const directResponse = page.waitForResponse(response => new URL(response.url()).origin === new URL(apiOrigin).origin && new URL(response.url()).pathname === '/api/jobs/search/export' && response.request().method() === 'POST');
    const metadata = await page.evaluate(async ({ apiOrigin, scope, mode }) => {
      const { apiFetchBlobResponse } = await import('/src/api/client.js');
      const { blob, headers } = await apiFetchBlobResponse(`${apiOrigin}/api/jobs/search/export`, {
        method: 'POST', timeoutMs: 60000, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scope, retrieval_mode: mode }),
      });
      return { count: headers.get('X-Export-Row-Count'), csv: await blob.text() };
    }, { apiOrigin, scope: result.applied_scope, mode });
    const corsResponse = await directResponse;
    expect(corsResponse.headers()['access-control-expose-headers']).toContain('X-Export-Row-Count');
    expect(metadata.count).not.toBeNull();
    expect(Number(metadata.count)).toBe(parseCsv(metadata.csv).length);
    if (mode !== 'lexical') {
      expect(result.result_kind).toBe('ranked');
      expect(result.result_limit).toBe(1000);
      expect(rows.length).toBeLessThanOrEqual(1000);
    }
    expect(errors).toEqual([]);
    await test.info().attach('csv-export-evidence', { contentType: 'application/json', body: Buffer.from(JSON.stringify({ mode, search_total: result.total, downloaded_rows: rows.length, cross_origin_rows: Number(metadata.count), csv_metadata_readable_in_browser: true })) });
    await page.screenshot({ path: `/tmp/export-feedback-loaded-cross-origin-${mode}.png` });
  });
}

async function expectExportFilterFocus(page) {
  await expect.poll(() => page.evaluate(() => {
    const field = document.activeElement;
    return Boolean(field?.closest('#job-browser-draft-filters')) && !field.disabled;
  })).toBe(true);
}

for (const width of [1366, 760]) {
  test(`CSV limits, recovery and actual row counts through real services at ${width}px`, async ({ page }) => {
    test.skip(!process.env.VITE_PROXY_TARGET, 'Requires isolated collected_job_smoke_api.py');
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height: 900 });
    const origin = process.env.VITE_PROXY_TARGET;
    expect((await (await page.request.get(`${origin}/health`)).json()).service).toBe('collected-job-smoke-api');
    if (process.env.LIVE_BROWSER_CANARY === '1') {
      await page.route(/^https?:\/\/[^/]+\/api\//, async route => {
        const url = new URL(route.request().url());
        const response = await route.fetch({ url: `${origin}${url.pathname}${url.search}` });
        await route.fulfill({ response });
      });
    }
    const token = `Export-${width}-${Date.now()}`;
    const created = await page.request.post(`${origin}/api/test/collected/export-cohorts`, { data: { token, size: 10001 } });
    expect(created.ok()).toBeTruthy();
    const cohort = await created.json();
    const resize = async keep => {
      const result = await page.request.post(`${origin}/api/test/collected/export-cohorts/${token}/resize`, { data: { keep } });
      expect(result.ok()).toBeTruthy();
      expect((await result.json()).remaining).toBe(keep);
    };
    const errors = [];
    const searches = [];
    const exports = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (path === '/api/jobs/search') searches.push(request.postDataJSON());
      if (path === '/api/jobs/search/export') exports.push(request.postDataJSON());
    });
    await page.goto('/#jobs');
    const filters = page.getByRole('button', { name: 'Filters', exact: true });
    const text = page.getByPlaceholder('Search Job Description...');
    const source = page.getByRole('combobox', { name: 'Source', exact: true });
    if (await filters.getAttribute('aria-expanded') === 'false') await filters.click();
    await source.selectOption('jobsdb');
    await text.fill(token);
    await page.getByRole('button', { name: 'New search', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Export 10001 results', exact: true })).toBeDisabled();
    await expect(page.getByRole('status', { name: 'Export scope', exact: true })).toContainText('CSV limit: 10,000 rows');
    await expect(page.getByRole('article')).toHaveCount(24);
    await text.fill('Unapplied draft');
    await filters.click();
    const readCount = searches.length;
    const recovery = page.getByRole('button', { name: 'Open export filters', exact: true });
    await recovery.focus();
    await page.keyboard.press('Enter');
    await expectExportFilterFocus(page);
    await expect(text).toHaveValue('Unapplied draft');
    await expect(page.getByRole('article')).toHaveCount(24);
    expect(searches).toHaveLength(readCount);
    expect(exports).toHaveLength(0);

    // Boundary acceptance uses actual CSV records, including a newline field.
    await resize(10000);
    await text.fill(token);
    await page.getByRole('button', { name: 'New search', exact: true }).click();
    const boundaryButton = page.getByRole('button', { name: 'Export 10000 results', exact: true });
    await expect(boundaryButton).toBeEnabled();
    let download = page.waitForEvent('download');
    await boundaryButton.click();
    let file = await download;
    expect(file.suggestedFilename()).toBe('job-search-export.csv');
    const boundaryRows = parseCsv(await readFile(await file.path(), 'utf8'));
    expect(boundaryRows).toHaveLength(10000);
    expect(boundaryRows.some(row => row.title === cohort.special_title)).toBe(true);
    await expect(page.getByRole('status', { name: 'CSV export', exact: true })).toHaveText('CSV prepared: 10,000 rows; download requested.');

    // Growth after the list read must be rejected by the server and recoverable.
    await resize(10001);
    const rejectedResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/jobs/search/export');
    await boundaryButton.click();
    const rejected = await rejectedResponse;
    expect(rejected.status()).toBe(422);
    expect((await rejected.json()).detail).toMatchObject({ code: 'job_search_export_too_large', details: { max_rows: 10000, total: 10001 } });
    await expect(page.getByRole('alert', { name: 'CSV export', exact: true })).toContainText('10,001');
    await expect(boundaryButton).toBeDisabled();
    const oldScope = searches.at(-1).scope;
    await text.fill(`${token} Narrow`);
    const beforeRecovery = searches.length;
    await recovery.focus();
    await page.keyboard.press('Enter');
    await expectExportFilterFocus(page);
    await expect(text).toHaveValue(`${token} Narrow`);
    expect(searches).toHaveLength(beforeRecovery);
    expect(searches.at(-1).scope).toEqual(oldScope);
    await page.getByRole('button', { name: 'New search', exact: true }).click();
    const narrowButton = page.getByRole('button', { name: 'Export 30 results', exact: true });
    await expect(narrowButton).toBeEnabled();
    await expect(page.getByRole('alert', { name: 'CSV export', exact: true })).toHaveCount(0);
    await expect(page.getByRole('article')).toHaveCount(24);

    // This extra row uses real intake/outbox/embedding; count changes after list.
    const specialTitle = `${token} 数据 "Senior",\nEngineer`;
    const description = `${token} Narrow Python platforms and APIs`;
    const inserted = await page.request.post(`${origin}/api/test/collected/jobs`, { data: { source_job_id: `${token}-embedded`, title: specialTitle, description } });
    expect(inserted.ok()).toBeTruthy();
    const job = await inserted.json();
    await expect.poll(async () => (await (await page.request.get(`${origin}/api/test/collected/jobs/${job.id}/projection`)).json()).document_text, { timeout: 30_000 }).toBe(description);
    await text.fill('Pending Rust');
    await page.getByLabel('Search mode', { exact: true }).selectOption('semantic');
    download = page.waitForEvent('download');
    await narrowButton.click();
    file = await download;
    const rows = parseCsv(await readFile(await file.path(), 'utf8'));
    expect(rows).toHaveLength(31);
    expect(rows.some(row => row.title === cohort.special_title)).toBe(true);
    expect(rows.some(row => row.title === specialTitle)).toBe(true);
    expect(exports.at(-1).retrieval_mode).toBe('lexical');
    expect(exports.at(-1).scope.layers[0].text_expression).toBe(`${token} Narrow`);
    await expect(narrowButton).toBeEnabled();
    await expect(page.getByRole('status', { name: 'CSV export', exact: true })).toHaveText('CSV prepared: 31 rows; download requested.');
    await expect(text).toHaveValue('Pending Rust');

    for (const mode of ['semantic', 'hybrid']) {
      await page.getByLabel('Search mode', { exact: true }).selectOption(mode);
      await text.fill(description);
      await page.getByRole('button', { name: 'New search', exact: true }).click();
      const button = page.getByRole('button', { name: /^Export \d+ results$/ });
      await expect(button).toBeEnabled();
      await expect(page.getByRole('status', { name: 'Export scope', exact: true })).toContainText('up to 1,000 results');
      download = page.waitForEvent('download');
      const response = page.waitForResponse(result => new URL(result.url()).pathname === '/api/jobs/search/export');
      await button.click();
      file = await download;
      const rankedRows = parseCsv(await readFile(await file.path(), 'utf8'));
      expect(rankedRows.some(row => row.title === specialTitle)).toBe(true);
      expect(Number((await response).headers()['x-export-row-count'])).toBe(rankedRows.length);
      await expect(page.getByRole('status', { name: 'CSV export', exact: true })).toHaveText(`CSV prepared: ${rankedRows.length.toLocaleString()} rows; download requested.`);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
    await page.screenshot({ path: `/tmp/export-feedback-full-flow-${width}.png` });
  });
}
