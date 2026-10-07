import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';

const product = JSON.parse(readFileSync(new URL('../src/fixtures/job_intelligence_product_surfaces.json', import.meta.url), 'utf8'));

async function interceptExportPages(page) {
  const state = { hangExport: true, hangSearch: false, pendingSearch: null, pendingExport: null, exports: [], unexpected: [] };
  const searchPayload = body => ({
    ...product.job_search,
    jobs: [{ ...product.job_search.jobs[0], title: body.scope.layers[0]?.text_expression || 'Initial Platform Role' }],
    total: 1, total_pages: 1, applied_scope: body.scope, facets: null,
  });
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/capabilities') return route.fulfill({ json: {
      search: { semantic: { available: true }, hybrid: { available: true } },
    } });
    if (path === '/api/jobs/filters') return route.fulfill({ json: product.job_filters });
    if (path === '/api/jobs/search/facets') return route.fulfill({ json: {
      sources: [{ id: 'manual', label: 'Manual Entry', count: 1 }],
      source_classifications: [], employment_types: [],
    } });
    if (path === '/api/jobs/search') {
      const body = request.postDataJSON();
      if (state.hangSearch) {
        state.pendingSearch = { route, body };
        return;
      }
      return route.fulfill({ json: searchPayload(body) });
    }
    if (path === '/api/jobs/search/export') {
      const body = request.postDataJSON();
      state.exports.push(body);
      if (state.hangExport) {
        state.pendingExport = route;
        return;
      }
      return route.fulfill({ contentType: 'text/csv', body: `title,mode\n${body.scope.layers[0]?.text_expression || 'All jobs'},${body.retrieval_mode}\n` });
    }
    state.unexpected.push({ path, method: request.method() });
    return route.fulfill({ status: 404, json: { detail: `Unexpected API: ${path}` } });
  });
  state.finishSearch = async () => {
    const { route, body } = state.pendingSearch;
    state.pendingSearch = null;
    state.hangSearch = false;
    await route.fulfill({ json: searchPayload(body) });
  };
  return state;
}

for (const width of [1366, 760]) {
  test(`CSV timeout, retry and committed scope replacement at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.clock.install();
    const state = await interceptExportPages(page);
    const errors = [];
    const downloads = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('download', download => downloads.push(download));
    await page.goto('/#jobs');
    await expect(page.getByRole('article', { name: 'Initial Platform Role at Fixture Company' })).toBeVisible();
    const exportButton = page.getByRole('button', { name: /^Export \d+ results$/ });
    await exportButton.click();
    await expect.poll(() => state.exports.length).toBe(1);
    await page.clock.fastForward(60000);
    await expect(page.getByRole('alert')).toContainText('Export timed out after 60 seconds. Try again.');
    await expect(exportButton).toBeEnabled();
    expect(downloads).toHaveLength(0);
    // Draft changes do not alter the committed export scope or mode.
    await page.getByPlaceholder('Search Job Description...').fill('Kubernetes');
    await page.getByLabel('Retrieval mode', { exact: true }).selectOption('semantic');
    state.hangExport = false;
    const retryDownload = page.waitForEvent('download');
    await exportButton.click();
    expect(await readFile(await (await retryDownload).path(), 'utf8')).toContain('All jobs,lexical');
    await expect(page.getByRole('alert')).toHaveCount(0);
    state.hangSearch = true;
    await page.getByRole('button', { name: 'Search all jobs', exact: true }).click();
    await expect.poll(() => Boolean(state.pendingSearch)).toBe(true);
    await expect(exportButton).toBeDisabled();
    expect(state.exports).toHaveLength(2);
    await state.finishSearch();
    await expect(page.getByRole('article', { name: 'Kubernetes at Fixture Company' })).toBeVisible();
    await expect(exportButton).toBeEnabled();

    // A new result scope cancels the earlier export before its late completion.
    state.hangExport = true;
    await exportButton.click();
    await expect.poll(() => state.exports.length).toBe(3);
    const oldExport = state.pendingExport;
    await page.getByPlaceholder('Search Job Description...').fill('Rust');
    await page.getByRole('button', { name: 'Search all jobs', exact: true }).click();
    await expect(page.getByRole('article', { name: 'Rust at Fixture Company' })).toBeVisible();
    await oldExport.fulfill({ contentType: 'text/csv', body: 'Old Kubernetes export' }).catch(() => {});
    state.hangExport = false;
    const currentDownload = page.waitForEvent('download');
    await exportButton.click();
    expect(await readFile(await (await currentDownload).path(), 'utf8')).toContain('Rust,semantic');
    expect(state.exports.at(-1).scope.layers[0].text_expression).toBe('Rust');
    expect(state.exports.at(-1).retrieval_mode).toBe('semantic');
    expect(downloads).toHaveLength(2);
    expect(state.unexpected).toEqual([]);
    expect(errors).toEqual([]);
    await page.screenshot({ path: `/tmp/job-scraper-export-${width}.png`, fullPage: true });
  });
}
