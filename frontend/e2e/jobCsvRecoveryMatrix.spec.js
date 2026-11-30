import { expect, test } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const api = process.env.CSV_RECOVERY_API;
const searchPath = '/api/jobs/search';
const exportPath = `${searchPath}/export`;
const digest = buffer => createHash('sha256').update(buffer).digest('hex');
const parseCsv = text => JSON.parse(execFileSync('python3', ['-c',
  'import csv,io,json,sys; print(json.dumps(list(csv.DictReader(io.StringIO(sys.stdin.read())))))'],
{ input: text, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`actual lexical CSV recovery matrix at ${width} text${scale}`, async ({ page }, info) => {
    test.skip(!api, 'Requires exact freshly owned actual PostgreSQL CSV fixture');
    await page.setViewportSize({ width, height: 900 });
    await page.clock.install();
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true }), scale);
    const state = { hideCap: false, failSearch: false, exportMode: 'pass', closing: false, exports: [], held: [], deliveryErrors: [] };
    const errors = [], commands = [], downloads = [], csv = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('download', d => downloads.push(d));
    page.on('request', r => {
      const path = new URL(r.url()).pathname;
      if (path.startsWith('/api/') && r.method() !== 'GET' && ![searchPath, `${searchPath}/facets`, exportPath].includes(path)) commands.push(path);
    });
    const get = async path => { const response = await page.request.get(api + path); expect(response.status()).toBe(200); return response.json(); };
    const before = await get('/api/test/state');
    await page.route(`**${searchPath}`, async route => {
      const response = await route.fetch({ maxRetries: 0 }); expect(response.status()).toBe(200);
      if (state.failSearch) { state.failSearch = false; await route.fulfill({ status: 503, json: { detail: 'Controlled replacement read delivery failure' } }); }
      else if (state.hideCap) { const body = await response.json(); delete body.export_max_rows; await route.fulfill({ response, json: body }); }
      else await route.fulfill({ response });
    });
    await page.route(`**${exportPath}`, async route => {
      const mode = state.exportMode;
      const response = await route.fetch({ maxRetries: 0 });
      const raw = await response.body();
      const record = { mode, body: route.request().postDataJSON(), status: response.status(),
        headers: response.headers(), bytes: raw.length, sha256: digest(raw), settled: false };
      if (response.status() === 422) record.error = JSON.parse(raw.toString('utf8'));
      state.exports.push(record);
      if (mode === 'hold' && !state.closing) {
        let release; const gate = new Promise(resolve => { release = resolve; });
        state.held.push({ record, release }); await gate;
      }
      try {
        if (mode === 'failure') await route.fulfill({ status: 503, headers: { 'X-Request-ID': 'csv-read-delivery-failure' }, json: { detail: 'Controlled CSV delivery failure' } });
        else await route.fulfill({ response });
      } catch (error) { state.deliveryErrors.push({ mode, message: error.message }); }
      finally { record.settled = true; }
    });
    const exportButton = () => page.getByRole('button', { name: /^Export \d+ results$/ });
    const exportAlert = () => page.getByRole('alert', { name: 'CSV export', exact: true });
    const input = () => page.getByRole('textbox', { name: 'Search Job Description', exact: true });
    const appliedBody = scope => ({ scope, retrieval_mode: 'lexical' });
    const requestCount = () => state.exports.length;
    const waitSearch = () => page.waitForResponse(r => new URL(r.url()).pathname === searchPath);
    async function verifyDownload(action, expectedRows, expectedBody) {
      const pending = page.waitForEvent('download'); await action();
      const download = await pending; expect(await download.failure()).toBeNull();
      expect(download.suggestedFilename()).toBe('job-search-export.csv');
      const raw = await readFile(await download.path()); const rows = parseCsv(raw.toString('utf8'));
      expect(rows).toEqual(expectedRows); expect(rows.length).toBeGreaterThan(24);
      expect(new Set(rows.map(r => r.job_id)).size).toBe(rows.length);
      expect(rows.every(r => r.description_text === 'Python engineering Saved posting 中文, "quoted". Second paragraph')).toBe(true);
      expect(rows.every(r => r.ai_summary === 'Saved summary 中文, "quoted"\nsecond line')).toBe(true);
      const record = state.exports.at(-1); expect(record.body).toEqual(expectedBody);
      expect(Number(record.headers['x-export-row-count'])).toBe(rows.length);
      await expect(page.getByRole('status', { name: 'CSV export', exact: true })).toHaveText(`CSV prepared: ${rows.length.toLocaleString()} rows; download requested.`);
      csv.push({ rows: rows.length, sha256: digest(raw), bytes: raw.length, applied: expectedBody });
    }
    try {
      // Actual total and advertised cap prevent an oversized request.
      let pending = waitSearch(); await page.goto('/#jobs');
      let result = await (await pending).json(); expect(result.total).toBe(18823); expect(result.export_max_rows).toBe(10000);
      await expect(exportButton()).toBeDisabled();
      await expect(page.getByRole('status', { name: 'Export scope', exact: true })).toContainText('10,000 rows');
      await page.getByRole('button', { name: 'Open export filters', exact: true }).click();
      await expect(page.locator('#job-browser-draft-filters select, #job-browser-draft-filters input').first()).toBeFocused();
      expect(requestCount()).toBe(0);
      // Compatible optional metadata omission reveals the real server422.
      state.hideCap = true; pending = waitSearch(); await page.reload(); await pending;
      await expect(exportButton()).toBeEnabled(); await exportButton().click();
      await expect(exportAlert()).toContainText('18,823 rows'); await expect(exportAlert()).toContainText('10,000-row limit');
      expect(state.exports[0].status).toBe(422); expect(requestCount()).toBe(1);
      expect(state.exports[0].error.detail).toMatchObject({ code: 'job_search_export_too_large', details: { total: 18823, max_rows: 10000 } });
      await exportAlert().scrollIntoViewIfNeeded(); await page.screenshot({ path: info.outputPath('csv-recovery-limit.png') });
      await expect(exportButton()).toBeDisabled();
      state.hideCap = false; state.failSearch = true;
      await input().fill('NoCsvRecoveryMatchToken'); await page.getByRole('button', { name: 'New search', exact: true }).click();
      await expect(page.getByRole('alert', { name: 'Job results read', exact: true })).toBeVisible();
      await expect(exportAlert()).toBeVisible(); await expect(exportButton()).toBeDisabled();
      pending = waitSearch(); await page.getByRole('button', { name: 'Retry job results', exact: true }).click();
      result = await (await pending).json(); expect(result.total).toBe(0);
      await expect(page.getByRole('status', { name: 'Empty job results', exact: true })).toContainText('No Jobs Found');
      await expect(exportAlert()).toHaveCount(0); await expect(exportButton()).toBeDisabled(); expect(requestCount()).toBe(1);
      // A real canonical scope is larger than one page but below the CSV cap.
      pending = waitSearch(); await page.goto('/#jobs?skill_ids=python');
      result = await (await pending).json(); expect(result.total).toBeGreaterThan(24); expect(result.total).toBeLessThan(10000);
      await expect(exportButton()).toBeEnabled();
      const expectedBody = appliedBody(result.applied_scope);
      const oracle = await page.request.post(api + exportPath, { data: expectedBody }); expect(oracle.status()).toBe(200);
      const expectedRows = parseCsv(await oracle.text()); expect(expectedRows).toHaveLength(result.total);
      await input().fill('Unapplied CSV draft 中文');
      state.exportMode = 'hold'; await exportButton().click();
      await expect.poll(() => state.held.length).toBe(1);
      await expect(page.getByRole('button', { name: 'Preparing CSV…', exact: true })).toBeDisabled();
      await page.getByRole('button', { name: 'Preparing CSV…', exact: true }).evaluate(button => { button.click(); button.click(); });
      expect(requestCount()).toBe(2);
      await page.clock.fastForward(60000);
      await expect(exportAlert()).toContainText('Export timed out after 60 seconds. Try again.');
      await expect(exportAlert().getByRole('button', { name: 'Copy diagnostic ID', exact: true })).toBeVisible();
      await exportAlert().scrollIntoViewIfNeeded(); await page.screenshot({ path: info.outputPath('csv-recovery-timeout.png') });
      state.held[0].release(); await expect.poll(() => state.held[0].record.settled).toBe(true); expect(downloads).toHaveLength(0);
      state.exportMode = 'pass'; await verifyDownload(() => exportButton().click(), expectedRows, expectedBody);
      await expect(input()).toHaveValue('Unapplied CSV draft 中文'); await expect(exportAlert()).toHaveCount(0);
      // An actual CSV is fetched before controlled transient503 delivery.
      state.exportMode = 'failure'; await exportButton().click(); await expect(exportAlert()).toContainText('Controlled CSV delivery failure');
      expect(downloads).toHaveLength(1); const failures = requestCount();
      await expect(exportButton()).toBeEnabled(); expect(requestCount()).toBe(failures);
      state.exportMode = 'pass'; await verifyDownload(() => exportButton().click(), expectedRows, expectedBody);
      // A newly applied real zero search cancels a held old successful CSV.
      state.exportMode = 'hold'; await exportButton().click(); await expect.poll(() => state.held.length).toBe(2);
      await input().fill('AnotherNoCsvRecoveryMatchToken'); pending = waitSearch();
      await page.getByRole('button', { name: 'New search', exact: true }).click();
      expect((await (await pending).json()).total).toBe(0); await expect(exportButton()).toBeDisabled();
      state.held[1].release(); await expect.poll(() => state.held[1].record.settled).toBe(true);
      expect(downloads).toHaveLength(2); await expect(exportAlert()).toHaveCount(0);
      // Route departure also suppresses late output, then a fresh export works.
      pending = waitSearch(); await page.goto('/#jobs?skill_ids=python'); await pending; await expect(exportButton()).toBeEnabled();
      await exportButton().click(); await expect.poll(() => state.held.length).toBe(3);
      await page.getByRole('button', { name: 'Dashboard', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
      state.held[2].release(); await expect.poll(() => state.held[2].record.settled).toBe(true); expect(downloads).toHaveLength(2);
      state.exportMode = 'pass'; pending = waitSearch(); await page.goto('/#jobs?skill_ids=python');
      result = await (await pending).json(); await expect(exportButton()).toBeEnabled();
      await verifyDownload(() => exportButton().click(), expectedRows, appliedBody(result.applied_scope));
      await expect(exportAlert()).toHaveCount(0); expect(downloads).toHaveLength(3);
      const geometry = await page.locator('main').evaluate(main => ({ width: main.clientWidth, scroll: main.scrollWidth,
        rootFont: getComputedStyle(document.documentElement).fontSize }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1); expect(geometry.rootFont).toBe(`${16 * scale}px`);
      const after = await get('/api/test/state'); expect(after).toEqual(before); expect(commands).toEqual([]); expect(errors).toEqual([]);
      await page.getByRole('status', { name: 'CSV export', exact: true }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath('csv-recovery-final.png') });
      await writeFile(info.outputPath('csv-recovery-report.json'), JSON.stringify({ width, scale, project: info.project.name,
        before, after, exports: state.exports, deliveryErrors: state.deliveryErrors, csv, geometry, commands, errors,
        downloads: downloads.length, cases: ['preflight', 'server422', 'failed-replacement', 'zero', 'applied-draft', 'timeout', 'retry', 'transient503', 'no-overlap', 'new-search-cancel', 'route-cancel', 'fresh-after-cancel'] }, null, 2) + '\n');
    } finally {
      state.closing = true;
      for (const held of state.held) held.release();
      await page.unrouteAll({ behavior: 'wait' });
    }
  });
}
