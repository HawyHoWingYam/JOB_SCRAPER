import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const identity = 'offertoday:118000';
const header = 'classification_id,classification_label,keyword,enabled,notes,last_new_job_ids,last_duplicate_rate,last_run_at';
const notes = 'First 中文 line\nsecond\nthird\nfourth\nfifth\nsixth';
const rowCsv = enabled => `${header}\n${identity},Old label,Python,${enabled},"${notes}",,,\n`;
const invalidFile = `${header}\n${identity},Old label,Python,true,"${'x'.repeat(131073)}",,,\n`;
const corrected = rowCsv('true');
const downloadedCsv = corrected.replace('Old label', 'Information Technology');
const item = {
  id: 'keyword-python', classification_id: identity,
  classification_label: 'Information Technology', keyword: 'Python',
  normalized_keyword: 'python', enabled: true, notes: 'Original note',
};
const review = {
  valid: true, confirmation_token: 'reviewed-diagnostic-token', csv_hash: '1'.repeat(64),
  diff: [{ row: 7, classification_id: identity, keyword: 'Python',
    normalized_keyword: 'python', action: 'update', enabled: true, notes }],
  errors: [], warnings: [{ row: 7, code: 'CLASSIFICATION_LABEL_STALE',
    supplied_label: 'Old label', current_label: 'Information Technology' }],
  resulting_enabled_counts: { [identity]: 1 },
};

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`keyword CSV diagnostic recovery ${width}px text ${scale * 100}%`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const pageErrors = [], posts = [], downloads = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('download', download => downloads.push(download));
    let confirmations = 0;
    await page.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      if (request.method() === 'POST') posts.push({ path, body: request.postDataJSON() });
      if (path === '/api/offertoday-keyword-packs') {
        return route.fulfill({ json: { items: [{ ...item, notes: confirmations ? notes : item.notes }] } });
      }
      if (path === '/api/offertoday-keyword-packs/csv/preview') {
        const contents = request.postDataJSON().csv_content;
        if (contents === invalidFile) return route.fulfill({ json: {
          valid: false, errors: [{ row: 0, field: 'file', code: 'CSV_PARSE_INVALID',
            message: 'CSV could not be parsed' }], warnings: [], diff: [],
        } });
        if (contents === rowCsv('maybe')) return route.fulfill({ json: {
          valid: false, errors: [{ row: 7, field: 'enabled', code: 'ENABLED_INVALID',
            message: 'Enabled must be true or false' }], warnings: [], diff: [],
        } });
        expect(contents).toBe(corrected);
        return route.fulfill({ json: review });
      }
      if (path === '/api/offertoday-keyword-packs/csv/confirm') {
        expect(request.postDataJSON()).toEqual({
          confirmation_token: review.confirmation_token, csv_hash: review.csv_hash,
        });
        confirmations += 1;
        return route.fulfill({ json: { added: 0, updated: 1, disabled: 0,
          csv_hash: review.csv_hash, resulting_enabled_counts: review.resulting_enabled_counts } });
      }
      if (path === '/api/offertoday-keyword-packs/csv') {
        return route.fulfill({ contentType: 'text/csv; charset=utf-8', body: downloadedCsv });
      }
      return route.fulfill({ status: 404, json: { detail: 'Unexpected test route' } });
    });
    await page.goto('/#offertoday-keywords');
    await page.evaluate(textScale => {
      document.documentElement.style.fontSize = `${14 * textScale}px`;
    }, scale);
    await expect(page.getByRole('cell', { name: 'Python', exact: true })).toBeVisible();
    await page.getByRole('textbox', { name: 'Filter keywords' }).fill('Python');
    const upload = contents => page.getByLabel('Upload CSV to preview').setInputFiles({
      name: 'keywords.csv', mimeType: 'text/csv', buffer: Buffer.from(contents),
    });
    const preview = page.getByRole('region', { name: 'CSV preview' });
    await upload(invalidFile);
    await expect(preview).toContainText('CSV file: CSV could not be parsed');
    await expect(preview).not.toContainText('Row ?');
    await expect(preview.getByRole('button', { name: 'Confirm and apply' })).toBeDisabled();
    expect(confirmations).toBe(0);
    expect(downloads).toHaveLength(0);
    await expect(page.getByRole('cell', { name: 'Original note', exact: true })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Filter keywords' })).toHaveValue('Python');

    await upload(rowCsv('maybe'));
    await expect(preview).toContainText('Row 7: Enabled must be true or false');
    await expect(preview).not.toContainText('CSV could not be parsed');
    await expect(preview.getByRole('button', { name: 'Confirm and apply' })).toBeDisabled();
    expect(confirmations).toBe(0);
    await upload(corrected);
    await expect(preview).toContainText('Row 7: CSV label “Old label” differs from the current label “Information Technology”.');
    await expect(preview).toContainText('Row 7 · Update');
    await expect(preview).toContainText(notes);
    await expect(preview).not.toContainText('Enabled must be true or false');
    expect(confirmations).toBe(0);
    await preview.getByRole('button', { name: 'Confirm and apply' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status').filter({ hasText: 'Keyword changes applied successfully.' })).toBeVisible();
    await expect(preview).toHaveCount(0);
    expect(confirmations).toBe(1);
    await expect(page.getByRole('cell', { name: /First 中文 line/ })).toContainText(notes);
    await expect(page.getByRole('textbox', { name: 'Filter keywords' })).toHaveValue('Python');

    const downloaded = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download CSV', exact: true }).click();
    const download = await downloaded;
    expect(download.suggestedFilename()).toBe('offertoday-keyword-packs.csv');
    expect(await readFile(await download.path(), 'utf8')).toBe(downloadedCsv);
    expect(await page.locator('main').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await page.reload();
    await expect(page.getByRole('cell', { name: /First 中文 line/ })).toContainText(notes);
    expect(confirmations).toBe(1);
    expect(posts).toEqual([
      { path: '/api/offertoday-keyword-packs/csv/preview', body: { csv_content: invalidFile } },
      { path: '/api/offertoday-keyword-packs/csv/preview', body: { csv_content: rowCsv('maybe') } },
      { path: '/api/offertoday-keyword-packs/csv/preview', body: { csv_content: corrected } },
      { path: '/api/offertoday-keyword-packs/csv/confirm', body: {
        confirmation_token: review.confirmation_token, csv_hash: review.csv_hash,
      } },
    ]);
    expect(pageErrors).toEqual([]);
  });
}
