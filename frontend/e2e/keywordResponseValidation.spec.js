import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const item = {
  id: 'keyword-python', classification_id: 'offertoday:118000',
  classification_label: 'Information Technology', keyword: 'Python',
  normalized_keyword: 'python', enabled: true, notes: 'Original 中文 note',
};
const catalog = { items: [item] };
const csv = 'keyword\nPython\n';
const review = {
  valid: true, confirmation_token: 'reviewed-token', csv_hash: 'reviewed-hash',
  diff: [{ row: 2, classification_id: item.classification_id, keyword: 'Python',
    normalized_keyword: 'python', action: 'update', enabled: true,
    notes: 'Reviewed 中文 note' }],
  errors: [], warnings: [], resulting_enabled_counts: { 'offertoday:118000': 1 },
};

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`keyword malformed response recovery ${width}px text ${scale * 100}%`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const pageErrors = [], requests = [], downloads = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('download', download => downloads.push(download));
    let catalogMode = 'malformed', previewMode = 'malformed', confirmations = 0;
    await page.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      requests.push({ path, method: request.method() });
      if (path === '/api/offertoday-keyword-packs') {
        return route.fulfill({ json: catalogMode === 'malformed'
          ? { items: {} } : catalogMode === 'damaged-refresh'
            ? { items: [item, { ...item, keyword: 'Ambiguous duplicate' }] } : catalog });
      }
      if (path === '/api/offertoday-keyword-packs/csv/preview') {
        expect(request.postDataJSON()).toEqual({ csv_content: csv });
        return route.fulfill({ json: previewMode === 'malformed'
          ? { ...review, warnings: [null] } : review });
      }
      if (path === '/api/offertoday-keyword-packs/csv/confirm') {
        confirmations += 1;
        expect(request.postDataJSON()).toEqual({
          confirmation_token: review.confirmation_token, csv_hash: review.csv_hash,
        });
        catalogMode = 'damaged-refresh';
        return route.fulfill({ json: { added: 0, updated: 1, disabled: 0,
          csv_hash: review.csv_hash, resulting_enabled_counts: review.resulting_enabled_counts } });
      }
      if (path === '/api/offertoday-keyword-packs/csv') {
        return route.fulfill({ contentType: 'text/csv; charset=utf-8', body: 'keyword,notes\nPython,完整数据\n' });
      }
      return route.fulfill({ status: 404, json: { detail: 'Unexpected test route' } });
    });
    await page.goto('/#offertoday-keywords');
    await page.evaluate(textScale => {
      document.documentElement.style.fontSize = `${14 * textScale}px`;
    }, scale);
    const catalogState = page.getByRole('region', { name: 'Catalog read state' });
    await expect(catalogState.getByRole('alert')).toContainText('Keyword catalog response is unavailable.');
    await expect(page.getByText('No matching keywords. Try a different filter.')).toHaveCount(0);
    expect(requests.filter(request => request.method === 'POST')).toEqual([]);

    catalogMode = 'valid';
    await page.getByRole('button', { name: 'Retry loading', exact: true }).click();
    await expect(page.getByRole('cell', { name: 'Python', exact: true })).toBeVisible();
    await page.getByRole('textbox', { name: 'Filter keywords' }).fill('Python');
    catalogMode = 'damaged-refresh';
    await page.getByRole('button', { name: 'Refresh catalog', exact: true }).click();
    await expect(catalogState.getByRole('alert')).toContainText('Keyword catalog response is unavailable.');
    await expect(page.getByRole('cell', { name: 'Python', exact: true })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Ambiguous duplicate', exact: true })).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Filter keywords' })).toHaveValue('Python');
    if (width === 320 && scale === 2) {
      await page.screenshot({ path: testInfo.outputPath('retained-catalog.png'), fullPage: true });
    }
    catalogMode = 'valid';
    await page.getByRole('button', { name: 'Retry catalog read', exact: true }).click();
    await expect(catalogState.getByRole('alert')).toHaveCount(0);

    const upload = () => page.getByLabel('Upload CSV to preview').setInputFiles({
      name: 'keywords.csv', mimeType: 'text/csv', buffer: Buffer.from(csv),
    });
    await upload();
    await expect(page.getByRole('alert', { name: 'CSV review and confirmation' }))
      .toContainText('Keyword CSV preview response is unavailable.');
    await expect(page.getByRole('region', { name: 'CSV preview' })).toHaveCount(0);
    expect(confirmations).toBe(0);
    expect(downloads).toHaveLength(0);
    previewMode = 'valid';
    await upload();
    const preview = page.getByRole('region', { name: 'CSV preview' });
    await expect(preview).toContainText('Reviewed 中文 note');
    await expect(preview).toContainText('1 change');
    expect(confirmations).toBe(0);
    await page.getByRole('button', { name: 'Confirm and apply', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Keyword changes applied successfully.' })).toBeVisible();
    await expect(catalogState.getByRole('alert')).toContainText('Keyword catalog response is unavailable.');
    expect(confirmations).toBe(1);
    await expect(preview).toHaveCount(0);
    catalogMode = 'valid';
    await page.getByRole('button', { name: 'Retry catalog read', exact: true }).click();
    await expect(catalogState.getByRole('alert')).toHaveCount(0);
    expect(confirmations).toBe(1);
    const downloaded = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download CSV', exact: true }).click();
    const download = await downloaded;
    expect(download.suggestedFilename()).toBe('offertoday-keyword-packs.csv');
    expect(await readFile(await download.path(), 'utf8')).toBe('keyword,notes\nPython,完整数据\n');
    await expect(page.getByText('CSV prepared; browser download requested.')).toBeVisible();
    expect(await page.locator('main').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await page.reload();
    await expect(page.getByRole('cell', { name: 'Python', exact: true })).toBeVisible();
    expect(confirmations).toBe(1);
    expect(requests.filter(request => request.method === 'POST')).toEqual([
      { path: '/api/offertoday-keyword-packs/csv/preview', method: 'POST' },
      { path: '/api/offertoday-keyword-packs/csv/preview', method: 'POST' },
      { path: '/api/offertoday-keyword-packs/csv/confirm', method: 'POST' },
    ]);
    expect(pageErrors).toEqual([]);
    await expect(page.locator('main')).toBeVisible();
    expect(await page.locator('main').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  });
}
