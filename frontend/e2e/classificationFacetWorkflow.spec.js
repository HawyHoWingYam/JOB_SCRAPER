import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { test } from './routeLifecycle.js';

for (const width of [1366, 760]) {
  test(`retained classification selection preserves detail, pages and CSV at ${width}px`, async ({ page, routes }) => {
    test.skip(!process.env.CLASSIFICATION_FACET_API, 'Requires isolated classification_facet_smoke_api.py');
    const api = process.env.CLASSIFICATION_FACET_API;
    expect((await (await page.request.get(`${api}/health`)).json()).service).toBe('classification-facet-smoke-api');
    await page.setViewportSize({ width, height: 900 });
    const errors = [], blocked = [], reads = [];
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET' && !['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(url.pathname)) {
        blocked.push(url.pathname); await route.abort(); return;
      }
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}` });
      expect(response.status()).toBe(200);
      reads.push({ path: url.pathname, request: request.postData() ? request.postDataJSON() : null,
        exportRows: response.headers()['x-export-row-count'],
        appliedScope: url.pathname === '/api/jobs/search' ? (await response.json()).applied_scope : null });
      await route.fulfill({ response });
    });
    try {
      await page.goto('/#jobs');
      await page.getByRole('button', { name: 'Filters', exact: true }).click();
      const selector = page.getByRole('button', { name: 'Source Classification Paths, 0 selected' });
      await expect(selector).toBeEnabled(); await selector.click();
      const root = 'JobsDB · Lowest order root';
      const child = 'JobsDB · Earlier UUID root / Earlier UUID child';
      await page.getByRole('button', { name: `Show children of ${root}`, exact: true }).click();
      await page.getByRole('checkbox', { name: `${child} (62 jobs)`, exact: true }).check();
      await page.getByRole('button', { name: 'New search', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Export 62 results', exact: true })).toBeEnabled();
      await expect(selector).toBeEnabled();
      const applied = reads.findLast(item => item.path === '/api/jobs/search');
      const submitted = applied.request.scope;
      const committed = applied.appliedScope;
      expect(committed.layers[0].client_id).toBe(submitted.layers[0].client_id);
      expect(submitted.layers[0].structured_filters.source_classification_ids).toEqual(['jobsdb:shared']);
      expect(committed.layers[0].structured_filters.source_classification_ids).toEqual(['jobsdb:shared']);
      const text = page.getByPlaceholder('Search Job Description...');
      await text.fill('Unapplied classification review');
      const context = await page.evaluate(() => ({ hash: location.hash, storage: { ...sessionStorage } }));
      const searchCount = reads.filter(item => item.path === '/api/jobs/search').length;
      const opener = page.getByRole('button', { name: 'View alpha at Catalog jobsdb', exact: true });
      // Traverse the exact 24/24/14 cohort, retaining the committed scope.
      await expect(page.getByRole('article')).toHaveCount(24);
      for (const nextPage of [2, 3]) {
        const response = page.waitForResponse(response => new URL(response.url()).pathname === '/api/jobs/search'
          && response.request().postDataJSON().page === nextPage);
        await page.getByRole('button', { name: 'Next', exact: true }).click();
        const result = await (await response).json();
        expect(result.page).toBe(nextPage); expect(result.total).toBe(62);
        expect(result.total_pages).toBe(3); expect(result.applied_scope).toEqual(committed);
        await expect(page.getByRole('article')).toHaveCount(nextPage === 2 ? 24 : 14);
        await expect(page.getByText(`${nextPage} / 3`, { exact: true })).toBeVisible();
      }
      const pageReads = reads.filter(item => item.path === '/api/jobs/search').length;
      expect(pageReads).toBe(searchCount + 2);
      const pageRequests = reads.filter(item => item.path === '/api/jobs/search').slice(-2);
      expect(pageRequests.map(item => item.request.page)).toEqual([2, 3]);
      for (const item of pageRequests) {
        expect(item.request.scope).toEqual(committed); expect(item.request.page_size).toBe(24);
      }
      await expect(opener).toBeVisible();
      await opener.focus(); await page.keyboard.press('Enter');
      const detail = page.getByRole('dialog');
      await expect(detail).toContainText('First root');
      await expect(detail).toContainText('Chosen child');
      await expect(detail).toContainText('Other child');
      await detail.getByRole('button', { name: 'Close job details' }).click();
      await expect(opener).toBeFocused();
      await expect(text).toHaveValue('Unapplied classification review');
      expect(reads.filter(item => item.path === '/api/jobs/search')).toHaveLength(pageReads);
      expect(await page.evaluate(() => ({ hash: location.hash, storage: { ...sessionStorage } }))).toEqual(context);
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export 62 results', exact: true }).click();
      const csv = await readFile(await (await download).path(), 'utf8');
      // This fixed cohort has no commas/newlines in title or other CSV fields.
      const lines = csv.trim().split(/\r?\n/);
      expect(lines).toHaveLength(63);
      for (const title of ['alpha', 'beta', ...Array.from({ length: 60 }, (_, index) => `repeat-${index}`)]) {
        expect(lines.filter(line => line.includes(`,${title},`))).toHaveLength(1);
      }
      expect(csv).not.toContain('deleted'); expect(csv).not.toContain('Unapplied classification review');
      expect(reads.findLast(item => item.path === '/api/jobs/search/export').request.scope).toEqual(committed);
      expect(reads.findLast(item => item.path === '/api/jobs/search/export').exportRows).toBe('62');
      await page.getByRole('button', { name: 'Discard draft', exact: true }).click();
      await page.reload();
      await expect(page.getByRole('button', { name: 'Export 62 results', exact: true })).toBeEnabled();
      expect(reads.findLast(item => item.path === '/api/jobs/search').request.scope).toEqual(submitted);
      expect(reads.findLast(item => item.path === '/api/jobs/search').appliedScope).toEqual(committed);
      expect(errors).toEqual([]); expect(blocked).toEqual([]);
    } finally {
      await routes.remove();
    }
  });
}
