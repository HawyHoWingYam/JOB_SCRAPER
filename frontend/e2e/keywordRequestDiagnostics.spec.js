import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const api = process.env.KEYWORD_DIAGNOSTIC_API;
const evidence = process.env.KEYWORD_DIAGNOSTIC_EVIDENCE_DIR;
const root = '/api/offertoday-keyword-packs';
const addedCSV = 'classification_id,classification_label,keyword,enabled,notes,last_new_job_ids,last_duplicate_rate,last_run_at\r\n' +
  'offertoday:118000,Information Technology,Diagnostic中文,true,New diagnostic notes,999,0.99,2026-10-01T00:00:00Z\r\n';
const changedTables = ['offertoday_keyword_entries', 'offertoday_keyword_csv_reviews', 'offertoday_keyword_mutation_logs'];

for (const kind of ['reads', 'commands']) for (const width of [1366, 760, 320]) for (const scale of [100, 200]) {
  test('keyword diagnostics ' + kind + ' ' + width + 'px ' + scale + '%', async ({ page, context, routes }, info) => {
    test.skip(!api, 'Requires owned PostgreSQL keyword-diagnostics harness.');
    const stem = info.project.name + '-' + kind + '-' + width + '-' + scale;
    const ids = Object.fromEntries(['catalogA', 'catalogB', 'download', 'preview', 'confirm'].map(name =>
      [name, 'keyword-' + name + '-' + 'diagnostic-segment-'.repeat(8)]));
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 200) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(next => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = (16 * next / 100) + 'px';
    }, { once: true }), scale);
    const errors = [], requests = [], reads = [], copies = [], downloads = [];
    const failures = {};
    const fail = (pathname, id, message) => (failures[pathname] ||= []).push({ id, message });
    page.on('pageerror', error => errors.push(error.message));
    page.on('download', download => downloads.push(download.suggestedFilename()));
    page.on('request', request => {
      if (new URL(request.url()).pathname.startsWith('/api/'))
        requests.push({ pathname: new URL(request.url()).pathname, method: request.method() });
    });
    await routes.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), pathname = new URL(request.url()).pathname;
      expect(request.method() === 'GET' || (kind === 'commands' && request.method() === 'POST' &&
        [root + '/csv/preview', root + '/csv/confirm'].includes(pathname))).toBe(true);
      // Select delivery failure at request start, before unrelated StrictMode
      // callbacks finish. Copying/inspecting never starts an extra command.
      const failure = failures[pathname]?.shift();
      const response = await route.fetch({ maxRetries: 0 });
      expect(response.status()).toBe(200);
      const record = { pathname, method: request.method(), body: request.postDataJSON(),
        status: response.status(), result: pathname.endsWith('/csv') ? null : await response.json(),
        csv: pathname.endsWith('/csv') ? await response.text() : null,
        delivered: failure ? 503 : response.status(), diagnosticId: failure?.id || null };
      reads.push(record);
      if (failure) await route.fulfill({ status: 503, headers: { 'X-Request-ID': failure.id }, json: { detail: failure.message } });
      else await route.fulfill({ response });
    });
    const reset = await page.request.post(api + '/api/test/keyword-diagnostics-reset');
    expect(reset.ok()).toBe(true);
    const state = async () => {
      const response = await page.request.get(api + '/api/test/keyword-diagnostics-state');
      expect(response.ok()).toBe(true); return response.json();
    };
    const before = await state();
    expect(Object.keys(before.snapshot)).toHaveLength(44); expect(before.catalog).toHaveLength(4);
    expect(before.reviews).toEqual([]); expect(before.audit).toEqual([]);
    await page.goto('/#offertoday-keywords');
    await expect(page.getByRole('cell', { name: 'Python', exact: true })).toBeVisible();
    const copy = async (scope, id) => {
      await expect(scope.getByText(id, { exact: true })).toBeVisible();
      const button = scope.getByRole('button', { name: 'Copy diagnostic ID', exact: true });
      await button.scrollIntoViewIfNeeded();
      const rectangle = await button.boundingBox(); expect(rectangle).not.toBeNull();
      expect(rectangle.width).toBeGreaterThanOrEqual(44); expect(rectangle.height).toBeGreaterThanOrEqual(44);
      expect(rectangle.x).toBeGreaterThanOrEqual(0); expect(rectangle.x + rectangle.width).toBeLessThanOrEqual(width);
      expect(await scope.locator('code').evaluate(node => getComputedStyle(node).userSelect)).toBe('all');
      const count = requests.length;
      await button.focus(); await page.keyboard.press('Enter');
      await expect(scope.getByText('Copied', { exact: true })).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(id);
      expect(requests).toHaveLength(count);
      const hit = await button.evaluate(node => {
        const r = node.getBoundingClientRect();
        return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('button') === node;
      });
      expect(hit).toBe(true);
      await button.click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(id);
      expect(requests).toHaveLength(count);
      copies.push({ id, rectangle, hit, requestsBefore: count, requestsAfter: requests.length });
    };
    const upload = async csv => page.getByLabel('Upload CSV to preview').setInputFiles({
      name: 'diagnostics.csv', mimeType: 'text/csv', buffer: Buffer.from(csv),
    });
    const catalog = page.getByRole('region', { name: 'Catalog read state', exact: true });
    let csv;
    if (kind === 'reads') {
      await page.getByRole('textbox', { name: 'Filter keywords' }).fill('SQL');
      fail(root, ids.catalogA, 'Catalog diagnostic delivery failure');
      fail(root, ids.catalogB, 'Replacement catalog diagnostic delivery failure');
      await page.getByRole('button', { name: 'Refresh catalog', exact: true }).click();
      await copy(catalog, ids.catalogA);
      await expect(page.getByRole('cell', { name: 'SQL', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Retry catalog read', exact: true }).click();
      await expect(page.getByText(ids.catalogB, { exact: true })).toBeVisible();
      await expect(page.getByText(ids.catalogA, { exact: true })).toHaveCount(0);
      await expect(catalog.getByText('Copied', { exact: true })).toHaveCount(0);
      await copy(catalog, ids.catalogB);
      fail(root + '/csv', ids.download, 'CSV diagnostic delivery failure');
      await page.getByRole('button', { name: 'Download CSV', exact: true }).click();
      const download = page.getByRole('region', { name: 'CSV download', exact: true });
      await copy(download, ids.download);
      await expect(page.getByText(ids.catalogB, { exact: true })).toBeVisible();
      if (evidence) {
        await mkdir(evidence, { recursive: true });
        await page.screenshot({ path: path.join(evidence, stem + '-coexisting.png'), fullPage: true });
      }
      await page.getByRole('button', { name: 'Retry catalog read', exact: true }).click();
      await expect(page.getByText(ids.catalogB, { exact: true })).toHaveCount(0);
      await expect(download.getByText(ids.download, { exact: true })).toBeVisible();
      await expect(download.getByText('Copied', { exact: true })).toBeVisible();
      await expect(page.getByRole('textbox', { name: 'Filter keywords' })).toHaveValue('SQL');
      const event = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Retry CSV download', exact: true }).click();
      csv = await readFile(await (await event).path(), 'utf8');
      await expect(page.getByRole('button', { name: 'Copy diagnostic ID', exact: true })).toHaveCount(0);
    } else {
      fail(root + '/csv/preview', ids.preview, 'Preview diagnostic delivery failure');
      await upload(addedCSV);
      const command = page.getByRole('alert', { name: 'CSV review and confirmation', exact: true });
      await copy(command, ids.preview);
      const afterLostPreview = await state();
      expect(afterLostPreview.catalog).toEqual(before.catalog); expect(afterLostPreview.reviews).toHaveLength(1);
      expect(afterLostPreview.audit).toEqual([]);
      await upload(addedCSV);
      await expect(page.getByRole('button', { name: 'Confirm and apply', exact: true })).toBeEnabled();
      await expect(page.getByText(ids.preview, { exact: true })).toHaveCount(0);
      fail(root + '/csv/confirm', ids.confirm, 'Confirmation diagnostic delivery failure');
      await page.getByRole('button', { name: 'Confirm and apply', exact: true }).click();
      await expect(command).toContainText('Changes may have been applied.');
      await copy(command, ids.confirm);
      await expect(page.getByRole('button', { name: 'Confirm and apply', exact: true })).toBeDisabled();
      const afterCommit = await state();
      expect(afterCommit.catalog).toHaveLength(5); expect(afterCommit.audit).toHaveLength(1);
      expect(afterCommit.audit[0]).toMatchObject({ added: 1, updated: 0, disabled: 0 });
      await page.getByRole('button', { name: 'Check current catalog', exact: true }).click();
      await expect(page.getByRole('cell', { name: 'Diagnostic中文', exact: true })).toBeVisible();
      await expect(command.getByText(ids.confirm, { exact: true })).toBeVisible();
      expect(reads.filter(row => row.pathname === root + '/csv/confirm')).toHaveLength(1);
      if (evidence) {
        await mkdir(evidence, { recursive: true });
        await page.screenshot({ path: path.join(evidence, stem + '-unknown.png'), fullPage: true });
      }
      const event = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download CSV', exact: true }).click();
      csv = await readFile(await (await event).path(), 'utf8');
      await upload(csv);
      await expect(page.getByText('No catalog changes. The uploaded rows are unchanged.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Confirm and apply', exact: true })).toBeDisabled();
      await expect(page.getByText(ids.confirm, { exact: true })).toHaveCount(0);
      expect(reads.filter(row => row.pathname === root + '/csv/preview')).toHaveLength(3);
      expect(reads.filter(row => row.pathname === root + '/csv/confirm')).toHaveLength(1);
    }
    const exports = reads.filter(row => row.pathname === root + '/csv');
    expect(csv).toBe(exports.at(-1).csv);
    expect(downloads).toEqual(['offertoday-keyword-packs.csv']);
    await page.reload(); await expect(page.getByRole('cell', { name: 'Python', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy diagnostic ID', exact: true })).toHaveCount(0);
    const after = await state(); expect(errors).toEqual([]);
    if (kind === 'reads') expect(after).toEqual(before);
    else {
      expect(after.catalog).toHaveLength(5); expect(after.reviews).toHaveLength(3); expect(after.audit).toHaveLength(1);
      expect(after.reviews.filter(review => review.consumed)).toHaveLength(1);
      for (const [table, digest] of Object.entries(before.snapshot))
        if (!changedTables.includes(table)) expect(after.snapshot[table], table).toEqual(digest);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (evidence) {
      await mkdir(evidence, { recursive: true });
      await writeFile(path.join(evidence, stem + '.json'), JSON.stringify({ before, after, reads, requests, copies, downloads, errors, ids }, null, 2));
      await writeFile(path.join(evidence, stem + '.csv'), csv);
      await page.screenshot({ path: path.join(evidence, stem + '.png'), fullPage: true });
    }
  });
}
