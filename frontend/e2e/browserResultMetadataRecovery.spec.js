import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const product = JSON.parse(await readFile(new URL('../src/fixtures/job_intelligence_product_surfaces.json', import.meta.url), 'utf8'));
const sessionKey = 'job-browser-applied-scope:v1';
const historyKey = 'job-browser-search-history:v1';
const facets = { sources: [], employment_types: [], source_classifications: [] };
const csv = 'job_id,title\nfixture-job-1,"Platform Engineer 中文"\n';

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Browser metadata recovery preserves search page and export at ${width}px ${scale * 100}%`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(textScale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${14 * textScale}px`;
    }, { once: true }), scale);
    const errors = [], searches = [], exports = [], commands = [], facetReads = [];
    page.on('pageerror', error => errors.push(error.message));
    let delivery = 'invalid-initial-total';
    await page.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      if (path === '/api/capabilities') return route.fulfill({ json: { search: {} } });
      if (path === '/api/jobs/filters') return route.fulfill({ json: product.job_filters });
      if (path === '/api/jobs/search/facets') {
        facetReads.push(request.postDataJSON());
        return route.fulfill({ json: facets });
      }
      if (path === '/api/jobs/search') {
        const body = request.postDataJSON(); searches.push(body);
        const jobs = body.page === 2 ? [product.job_search.jobs[0]] : product.job_search.jobs;
        const payload = { ...product.job_search, jobs, applied_scope: body.scope,
          page: body.page, page_size: body.page_size, total: 25, total_pages: 2 };
        if (delivery === 'invalid-initial-total') Object.assign(payload, { jobs: [], total: '0', total_pages: 0 });
        if (delivery === 'invalid-total') payload.total = { count: 25 };
        if (delivery === 'invalid-scope') payload.applied_scope = { layers: {} };
        if (delivery === 'invalid-pages') payload.total_pages = '2';
        return route.fulfill({ json: payload });
      }
      if (path === '/api/jobs/search/export') {
        exports.push(request.postDataJSON());
        return route.fulfill({ contentType: 'text/csv; charset=utf-8', headers: { 'X-Export-Row-Count': '1' }, body: csv });
      }
      if (path === `/api/jobs/${product.job_detail.id}`) return route.fulfill({ json: product.job_detail });
      if (path === `/api/jobs/${product.job_detail.id}/similar`) return route.fulfill({ json: {
        source_job_id: product.job_detail.id, result_source: 'similarity', recommendations: [],
      } });
      if (request.method() !== 'GET') commands.push({ path, method: request.method() });
      return route.fulfill({ status: 404, json: { detail: 'Unexpected controlled route' } });
    });
    const stored = () => page.evaluate(key => sessionStorage.getItem(key), sessionKey);
    const history = () => page.evaluate(key => localStorage.getItem(key), historyKey);
    const cards = page.locator('.job-card');
    const draft = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
    const alert = page.getByRole('alert', { name: 'Job results read' });
    const retry = page.getByRole('button', { name: 'Retry job results', exact: true });
    const results = page.getByRole('region', { name: 'Job results', exact: true });
    await page.goto('/#jobs');
    await expect(alert).toContainText('Job results response is unavailable.');
    await expect(cards).toHaveCount(0);
    await expect(page.locator('.query-console-results')).toHaveText('Matched jobs—Page—');
    await expect(page.getByRole('button', { name: 'Export results', exact: true })).toBeDisabled();
    await expect(page.getByRole('status', { name: 'Empty job results' })).toHaveCount(0);
    const initial = searches.at(-1);
    delivery = 'valid'; await retry.click();
    await expect(cards).toHaveCount(3);
    await expect(results).toHaveAttribute('aria-busy', 'false');
    expect(searches.at(-1)).toEqual(initial);

    for (const [damage, query] of [['invalid-total', 'Python'], ['invalid-scope', 'Platform']]) {
      const acceptedSession = await stored(), acceptedHistory = await history();
      const acceptedScope = searches.at(-1).scope;
      const freshness = await page.locator('.query-result-read-state time').getAttribute('datetime');
      const facetCount = facetReads.length;
      await cards.first().evaluate(card => { window.metadataRetainedCard = card; });
      await draft.fill(query); delivery = damage;
      await page.getByRole('button', { name: 'New search', exact: true }).click();
      await expect(alert).toContainText('Job results response is unavailable.');
      await expect(cards).toHaveCount(3);
      expect(await cards.first().evaluate(card => card === window.metadataRetainedCard)).toBe(true);
      expect(await stored()).toBe(acceptedSession);
      expect(await history()).toBe(acceptedHistory);
      await expect(page.locator('.query-result-read-state time')).toHaveAttribute('datetime', freshness);
      expect(facetReads).toHaveLength(facetCount);
      const captured = searches.at(-1);
      const retainedDownload = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export 25 results', exact: true }).click();
      expect(await readFile(await (await retainedDownload).path(), 'utf8')).toBe(csv);
      expect(exports.at(-1)).toEqual({ scope: acceptedScope, retrieval_mode: 'lexical' });
      await draft.fill('Later draft stays unapplied');
      delivery = 'valid'; await retry.focus(); await page.keyboard.press('Enter');
      await expect(alert).toHaveCount(0);
      await expect(results).toHaveAttribute('aria-busy', 'false');
      await expect(page.getByRole('group', { name: 'Layer 1' })).toContainText(query);
      expect(searches.at(-1)).toEqual(captured);
      await expect(draft).toHaveValue('Later draft stays unapplied');
    }

    const pageOneSession = await stored();
    const pageOneTexts = await cards.allTextContents();
    delivery = 'invalid-pages';
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(alert).toContainText('Job results response is unavailable.');
    expect(await cards.allTextContents()).toEqual(pageOneTexts);
    expect(await stored()).toBe(pageOneSession);
    const pageTwo = searches.at(-1);
    expect(pageTwo.page).toBe(2);
    delivery = 'valid'; await retry.click();
    await expect(alert).toHaveCount(0); await expect(cards).toHaveCount(1);
    await expect(results).toHaveAttribute('aria-busy', 'false');
    expect(searches.at(-1)).toEqual(pageTwo);
    expect(JSON.parse(await stored()).page).toBe(2);
    const opener = cards.first().getByRole('button', {
      name: `View ${product.job_detail.title} at ${product.job_detail.company_name}`, exact: true,
    });
    await opener.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('#job-detail-title')).toHaveText(product.job_detail.title);
    await dialog.getByRole('button', { name: 'Close job details', exact: true }).click();
    await expect(opener).toBeFocused();
    const downloaded = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export 25 results', exact: true }).click();
    const download = await downloaded;
    expect(download.suggestedFilename()).toBe('job-search-export.csv');
    expect(await readFile(await download.path(), 'utf8')).toBe(csv);
    expect(exports).toHaveLength(3);
    expect(exports.at(-1)).toEqual({ scope: pageTwo.scope, retrieval_mode: 'lexical' });
    await expect(draft).toHaveValue('Later draft stays unapplied');
    expect(await page.locator('main').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await page.reload();
    await expect(cards).toHaveCount(1);
    await expect(results).toHaveAttribute('aria-busy', 'false');
    expect(searches.at(-1)).toMatchObject({ scope: pageTwo.scope, page: 2, retrieval_mode: 'lexical' });
    expect(commands).toEqual([]);
    expect(errors).toEqual([]);
  });
}
