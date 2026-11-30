import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const api = process.env.RANKED_CSV_API;
const searchPath = '/api/jobs/search';
const exportPath = `${searchPath}/export`;
const digest = buffer => createHash('sha256').update(buffer).digest('hex');
const parseCsv = text => JSON.parse(execFileSync('python3', ['-c',
  'import csv,io,json,sys; print(json.dumps(list(csv.DictReader(io.StringIO(sys.stdin.read())))))'],
{ input: text, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));

for (const mode of ['semantic', 'hybrid']) for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`actual ranked CSV ${mode} recovery at ${width} text${scale}`, async ({ page, routes }, info) => {
    test.skip(!api, 'Requires freshly owned actual PostgreSQL and internal retrieval HTTP');
    await page.setViewportSize({ width, height: 900 });
    await page.clock.install();
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true }), scale);
    const state = { failSearch: false, exportMode: 'pass', closing: false, exports: [], held: [], deliveryErrors: [], searches: [] };
    const errors = [], commands = [], downloads = [], csv = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('download', d => downloads.push(d));
    page.on('request', r => {
      const path = new URL(r.url()).pathname;
      if (path.startsWith('/api/') && r.method() !== 'GET' && ![searchPath, `${searchPath}/facets`, exportPath].includes(path)) commands.push(path);
    });
    const get = async path => { const response = await page.request.get(api + path); expect(response.status()).toBe(200); return response.json(); };
    const before = await get('/api/test/state'), fixture = await get('/api/test/ranked-fixture');
    expect(fixture.current_retained).toBeGreaterThan(2000);
    await routes.route(`**${searchPath}`, async route => {
      const response = await route.fetch({ maxRetries: 0 }); expect(response.status()).toBe(200);
      const data = await response.json(); state.searches.push({ body: route.request().postDataJSON(), data });
      if (state.failSearch) { state.failSearch = false; await route.fulfill({ status: 503, json: { detail: 'Controlled ranked read delivery failure' } }); }
      else await route.fulfill({ response });
    });
    await routes.route(`**${exportPath}`, async route => {
      const delivery = state.exportMode;
      const response = await route.fetch({ maxRetries: 0 }); expect(response.status()).toBe(200);
      const raw = await response.body();
      const record = { delivery, body: route.request().postDataJSON(), status: response.status(),
        headers: response.headers(), bytes: raw.length, sha256: digest(raw), settled: false };
      state.exports.push(record);
      if (delivery === 'hold' && !state.closing) {
        let release; const gate = new Promise(resolve => { release = resolve; });
        state.held.push({ record, release }); await gate;
      }
      try {
        if (delivery === 'failure') await route.fulfill({ status: 503, headers: { 'X-Request-ID': 'ranked-csv-delivery-failure' }, json: { detail: 'Controlled ranked CSV delivery failure' } });
        else await route.fulfill({ response });
      } catch (error) { state.deliveryErrors.push({ delivery, message: error.message }); }
      finally { record.settled = true; }
    });
    const exportButton = () => page.getByRole('button', { name: /^Export \d+ results$/ });
    const exportAlert = () => page.getByRole('alert', { name: 'CSV export', exact: true });
    const input = () => page.getByRole('textbox', { name: 'Search Job Description', exact: true });
    const modeSelect = () => page.getByRole('combobox', { name: 'Search mode', exact: true });
    const waitSearch = () => page.waitForResponse(r => new URL(r.url()).pathname === searchPath);
    const ready = async count => {
      await expect(page.locator('.job-card')).toHaveCount(count);
      await expect(input()).not.toHaveAttribute('readonly', '');
      await expect(page.getByRole('status', { name: 'Refreshing filter counts', exact: true })).toHaveCount(0);
      await expect(page.getByRole('status', { name: 'Loading job results', exact: true })).toHaveCount(0);
    };
    async function search(action) {
      const pending = waitSearch(); await action(); const result = await (await pending).json();
      await ready(result.jobs.length); return result;
    }
    async function restore() {
      await page.getByRole('button', { name: 'Reset filters', exact: true }).click();
      await input().fill('Python'); await modeSelect().selectOption(mode);
      const result = await search(() => page.getByRole('button', { name: 'New search', exact: true }).click());
      expect(result).toMatchObject({ total: 1000, result_kind: 'ranked', result_limit: 1000,
        ranked_candidate_count: mode === 'semantic' ? 1000 : 2000 });
      await expect(page.getByRole('status', { name: 'Export scope', exact: true })).toContainText('applied ranked set, up to 1,000 results');
      return result;
    }
    async function zeroDraft() {
      const filters = page.getByRole('button', { name: 'Filters', exact: true });
      if (await filters.getAttribute('aria-expanded') !== 'true') await filters.click();
      await page.getByLabel('Date From', { exact: true }).fill('2026-11-01');
      await input().fill('Python'); await modeSelect().selectOption(mode);
    }
    async function download(expectedRows, expectedBody) {
      const pending = page.waitForEvent('download'); await exportButton().click(); const file = await pending;
      expect(await file.failure()).toBeNull(); expect(file.suggestedFilename()).toBe('job-search-export.csv');
      const raw = await readFile(await file.path()), rows = parseCsv(raw.toString('utf8'));
      expect(rows).toEqual(expectedRows); expect(rows).toHaveLength(1000);
      const record = state.exports.at(-1); expect(record.body).toEqual(expectedBody);
      expect(Number(record.headers['x-export-row-count'])).toBe(1000); expect(digest(raw)).toBe(record.sha256);
      await expect(page.getByRole('status', { name: 'CSV export', exact: true })).toHaveText('CSV prepared: 1,000 rows; download requested.');
      csv.push({ rows: rows.length, sha256: digest(raw), bytes: raw.length, applied: expectedBody });
    }
    try {
      await search(() => page.goto('/#jobs')); await expect(modeSelect().locator(`option[value="${mode}"]`)).toBeEnabled();
      const filters = page.getByRole('button', { name: 'Filters', exact: true }); await filters.click();
      let result = await restore(); const scope = result.applied_scope;
      const expectedBody = { scope, retrieval_mode: mode };
      // Independently traverse all ranked pages, then compare complete order with CSV.
      const all = [];
      for (let p = 1; p <= 10; p++) {
        const response = await page.request.post(api + searchPath, { data: { ...expectedBody, page: p, page_size: 100, include_facets: false } });
        expect(response.status()).toBe(200); const body = await response.json();
        expect(body.total).toBe(1000); expect(body.jobs).toHaveLength(100); all.push(...body.jobs);
      }
      expect(new Set(all.map(job => job.id)).size).toBe(1000);
      expect(all.every(job => fixture.saved[job.id] < 2400 && fixture.saved[job.id] % 17 !== 0)).toBe(true);
      const oracle = await page.request.post(api + exportPath, { data: expectedBody }); expect(oracle.status()).toBe(200);
      const expectedRows = parseCsv(await oracle.text()); expect(expectedRows).toHaveLength(1000);
      expect(expectedRows.map(row => row.title)).toEqual(all.map(job => job.title));
      expect(expectedRows.map(row => row.original_job_url)).toEqual(all.map(job => `https://hk.jobsdb.com/job/count-work-${String(fixture.saved[job.id]).padStart(5, '0')}`));
      expect(expectedRows.every(row => row.description_text === 'Python engineering Saved posting 中文, "quoted". Second paragraph')).toBe(true);
      expect(expectedRows.every(row => row.ai_summary === 'Saved summary 中文, "quoted"\nsecond line')).toBe(true);
      expect(expectedRows.every(row => row.company_ai_description === 'Saved company evidence 中文, "quoted"\nsecond line')).toBe(true);
      for (const [index, row] of expectedRows.entries()) {
        const saved = fixture.saved[all[index].id], suffix = String(saved).padStart(5, '0');
        expect(row).toMatchObject({ job_id: `count-work-${suffix}`, title: `Count work role ${suffix} 香港`,
          company_name: 'Count work company 香港', posted_date: '2026-10-01T00:00:00', location: '' });
        const skillNames = Array.from({ length: 8 }, (_, offset) => (saved + offset) % 60)
          .map(code => code === 0 ? 'Python' : `Canonical Skill ${String(code).padStart(2, '0')}`);
        expect(row.skills.split(' | ').sort()).toEqual(skillNames.sort());
      }
      // Native page navigation retains later draft text/mode, export keeps applied mode.
      await input().fill('Unapplied ranked draft 中文'); await modeSelect().selectOption('lexical');
      result = await search(() => page.getByRole('button', { name: 'Next', exact: true }).click());
      expect(result.page).toBe(2); expect(result.jobs.map(job => job.id)).toEqual(all.slice(24, 48).map(job => job.id));
      await expect(input()).toHaveValue('Unapplied ranked draft 中文'); await expect(modeSelect()).toHaveValue('lexical');
      await download(expectedRows, expectedBody);
      // Actual zero response is failed in delivery first; retained ranked scope stays exportable.
      await zeroDraft(); state.failSearch = true;
      await page.getByRole('button', { name: 'New search', exact: true }).click();
      await expect(page.getByRole('alert', { name: 'Job results read', exact: true })).toContainText('Controlled ranked read delivery failure');
      await expect(page.locator('.job-card')).toHaveCount(24); await expect(exportButton()).toBeEnabled();
      await download(expectedRows, expectedBody);
      result = await search(() => page.getByRole('button', { name: 'Retry job results', exact: true }).click());
      expect(result).toMatchObject({ total: 0, result_kind: 'ranked', ranked_candidate_count: 0 });
      await expect(exportButton()).toBeDisabled();
      const zero = await page.request.post(api + exportPath, { data: { scope: result.applied_scope, retrieval_mode: mode } });
      expect(zero.status()).toBe(200); expect(zero.headers()['x-export-row-count']).toBe('0'); expect(parseCsv(await zero.text())).toEqual([]);
      result = await restore(); const active = { scope: result.applied_scope, retrieval_mode: mode };
      await input().fill('Unapplied ranked draft 中文'); await modeSelect().selectOption('lexical');
      state.exportMode = 'hold'; await exportButton().click(); await expect.poll(() => state.held.length).toBe(1);
      await page.getByRole('button', { name: 'Preparing CSV…', exact: true }).evaluate(button => { button.click(); button.click(); });
      expect(state.exports).toHaveLength(3); await page.clock.fastForward(60000);
      await expect(exportAlert()).toContainText('Export timed out after 60 seconds. Try again.');
      await exportAlert().scrollIntoViewIfNeeded(); await page.screenshot({ path: info.outputPath('ranked-csv-timeout.png') });
      state.held[0].release(); await expect.poll(() => state.held[0].record.settled).toBe(true); expect(downloads).toHaveLength(2);
      state.exportMode = 'pass'; await download(expectedRows, active);
      await expect(input()).toHaveValue('Unapplied ranked draft 中文'); await expect(modeSelect()).toHaveValue('lexical');
      state.exportMode = 'failure'; await exportButton().click(); await expect(exportAlert()).toContainText('Controlled ranked CSV delivery failure');
      expect(state.exports).toHaveLength(5); expect(downloads).toHaveLength(3);
      state.exportMode = 'pass'; await download(expectedRows, active);
      state.exportMode = 'hold'; await exportButton().click(); await expect.poll(() => state.held.length).toBe(2);
      await zeroDraft(); result = await search(() => page.getByRole('button', { name: 'New search', exact: true }).click());
      expect(result.total).toBe(0); state.held[1].release(); await expect.poll(() => state.held[1].record.settled).toBe(true);
      expect(downloads).toHaveLength(4); await expect(exportAlert()).toHaveCount(0);
      result = await restore(); await exportButton().click(); await expect.poll(() => state.held.length).toBe(3);
      await page.getByRole('button', { name: 'Dashboard', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
      state.held[2].release(); await expect.poll(() => state.held[2].record.settled).toBe(true); expect(downloads).toHaveLength(4);
      state.exportMode = 'pass'; result = await search(() => page.goto('/#jobs'));
      expect(result.total).toBe(1000); expect(state.searches.at(-1).body.retrieval_mode).toBe(mode);
      result = await search(() => page.reload()); expect(result.total).toBe(1000); expect(state.searches.at(-1).body.retrieval_mode).toBe(mode);
      await download(expectedRows, { scope: result.applied_scope, retrieval_mode: mode });
      const geometry = await page.locator('main').evaluate(main => ({ width: main.clientWidth, scroll: main.scrollWidth,
        rootFont: getComputedStyle(document.documentElement).fontSize }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1); expect(geometry.rootFont).toBe(`${16 * scale}px`);
      const after = await get('/api/test/state'); expect(after).toEqual(before); expect(commands).toEqual([]); expect(errors).toEqual([]);
      await page.getByRole('status', { name: 'CSV export', exact: true }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath('ranked-csv-final.png') });
      await writeFile(info.outputPath('ranked-csv-report.json'), JSON.stringify({ mode, width, scale, project: info.project.name,
        before, after, exports: state.exports, searches: state.searches, deliveryErrors: state.deliveryErrors, csv, geometry, commands, errors,
        pages: all.map(job => ({ id: job.id, title: job.title, savedIndex: fixture.saved[job.id] })), downloads: downloads.length,
        cases: ['ranked-bounds', 'all-pages', 'draft-mode', 'native-page', 'failed-search', 'zero-retry', 'zero-csv', 'timeout', 'explicit-retry', 'transient503', 'no-overlap', 'new-search-cancel', 'route-cancel', 'reload-export'] }, null, 2) + '\n');
    } finally {
      state.closing = true; for (const held of state.held) held.release(); await routes.remove();
    }
  });
}
