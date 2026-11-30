import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { readFile, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';

const api = process.env.SHRINK_PAGE_API, searchPath = '/api/jobs/search', exportPath = `${searchPath}/export`;
const sessionKey = 'job-browser-applied-scope:v1', historyKey = 'job-browser-search-history:v1';
const digest = value => createHash('sha256').update(value).digest('hex');
const parseCsv = text => new Promise((resolve, reject) => {
  const child = execFile('python3', ['-c', 'import csv,io,json,sys; print(json.dumps(list(csv.DictReader(io.StringIO(sys.stdin.read())))))'],
    { encoding: 'utf8', timeout: 10000, maxBuffer: 64 * 1024 * 1024 }, (error, output) => {
      if (error) reject(error); else { try { resolve(JSON.parse(output)); } catch (error) { reject(error); } }
    });
  child.stdin.on('error', reject); child.stdin.end(text);
});
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

for (const mode of ['lexical', 'semantic', 'hybrid']) for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`actual shrinking page ${mode} at ${width} text${scale}`, async ({ page, routes }, info) => {
    test.skip(!api, 'Requires freshly owned actual HTTP/PG changing corpus');
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true }), scale);
    const reads = [], exports = [], csv = [], commands = [], errors = [], plans = [], gates = [];
    let held = null;
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith('/api/') && !path.startsWith('/api/test/') && request.method() !== 'GET'
        && ![searchPath, `${searchPath}/facets`, exportPath].includes(path)) commands.push(path);
    });
    const state = async () => { const r = await page.request.get(api + '/api/test/state'); expect(r.status()).toBe(200); return r.json(); };
    const plan = async steps => {
      const r = await page.request.post(api + '/api/test/recovery-plan', { data: { steps } });
      expect(r.status()).toBe(200); plans.push(await r.json());
    };
    const before = await state();
    await routes.route(`**${searchPath}`, async route => {
      const body = route.request().postDataJSON(), control = held;
      const response = await route.fetch({ maxRetries: 0 }); expect(response.status()).toBe(200);
      const original = await response.json();
      const read = { body, original, deliveredStatus: 200 }; reads.push(read);
      if (control && body.page === 2 && original.total === 25) {
        held = null; control.started.resolve(read); await control.release.promise;
        read.deliveredStatus = 503;
        await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Controlled correction delivery unavailable' }) });
      } else await route.fulfill({ response });
    });
    await routes.route(`**${exportPath}`, async route => {
      const response = await route.fetch({ maxRetries: 0 }); expect(response.status()).toBe(200);
      const raw = await response.body(); exports.push({ body: route.request().postDataJSON(),
        rows: Number(response.headers()['x-export-row-count']), bytes: raw.length, sha256: digest(raw) });
      await route.fulfill({ response });
    });
    const input = () => page.getByRole('textbox', { name: 'Search Job Description', exact: true });
    const selector = () => page.getByRole('combobox', { name: 'Search mode', exact: true });
    const next = () => page.getByRole('button', { name: 'Next', exact: true });
    const alert = () => page.getByRole('alert', { name: 'Job results read', exact: true });
    const ready = async (rows, total, current) => {
      await expect(page.locator('.job-card')).toHaveCount(rows);
      await expect(page.getByRole('status', { name: 'Loading job results', exact: true })).toHaveCount(0);
      await expect(page.getByRole('status', { name: 'Refreshing filter counts', exact: true })).toHaveCount(0);
      await expect(page.locator('.query-console-results')).toContainText(String(total));
      await expect(page.locator('.query-console-results')).toContainText(`${current} / ${Math.max(1, Math.ceil(total / 24))}`);
    };
    const store = () => page.evaluate(({ sessionKey, historyKey }) => ({ session: sessionStorage.getItem(sessionKey),
      history: localStorage.getItem(historyKey), hash: location.hash }), { sessionKey, historyKey });
    const submit = async () => {
      const filters = page.getByRole('button', { name: 'Filters', exact: true });
      if (await filters.getAttribute('aria-expanded') !== 'true') await filters.click();
      await page.getByLabel('Date From', { exact: true }).fill('2026-10-02');
      await input().fill('Python'); await selector().selectOption(mode);
      await page.getByRole('button', { name: 'New search', exact: true }).click(); await ready(24, 73, 1);
      await next().click(); await ready(24, 73, 2); await next().click(); await ready(24, 73, 3);
    };
    const expectedSteps = [{ page: 4, retained: 49 }, { page: 3, retained: 25 }];
    async function download(count, expectedScope) {
      const oracle = await page.request.post(api + exportPath, { data: { scope: expectedScope, retrieval_mode: mode } });
      expect(oracle.status()).toBe(200); const expected = await parseCsv(await oracle.text()); expect(expected).toHaveLength(count);
      const pending = page.waitForEvent('download');
      await page.getByRole('button', { name: /^Export \d+ results$/ }).click(); const file = await pending;
      expect(file.suggestedFilename()).toBe('job-search-export.csv'); expect(await file.failure()).toBeNull();
      const raw = await readFile(await file.path()), rows = await parseCsv(raw.toString('utf8'));
      expect(rows).toEqual(expected); expect(rows).toHaveLength(count); expect(new Set(rows.map(r => r.job_id)).size).toBe(count);
      expect(rows.every(r => r.ai_summary === 'Saved summary 中文, "quoted"\nsecond line')).toBe(true);
      expect(rows.every(r => r.description_text === 'Python engineering Saved posting 中文, "quoted". Second paragraph')).toBe(true);
      const receipt = exports.at(-1); expect(receipt).toMatchObject({ body: { scope: expectedScope, retrieval_mode: mode }, rows: count, sha256: digest(raw) });
      await expect(page.getByRole('status', { name: 'CSV export', exact: true })).toHaveText(`CSV prepared: ${count} rows; download requested.`);
      csv.push({ ...receipt, job_ids: rows.map(r => r.job_id) });
    }
    try {
      await page.goto('/#jobs'); await expect(page.locator('.job-card')).toHaveCount(24);
      await expect(selector().locator(`option[value="${mode}"]`)).toBeEnabled();
      // A real73->49->25 transition causes strict descent4->3->2.
      await plan([]); await submit(); const first = reads.length;
      await plan(expectedSteps); await next().click(); await ready(1, 25, 2);
      expect(reads.slice(first).map(r => [r.body.page, r.original.total, r.original.jobs.length])).toEqual([[4, 49, 0], [3, 25, 0], [2, 25, 1]]);
      const scope = reads.at(-1).body.scope; await download(25, scope);
      const job = reads.at(-1).original.jobs[0], opener = page.getByRole('button', { name: `View ${job.title} at ${job.company_name}`, exact: true });
      await opener.click(); await expect(page.getByRole('dialog')).toContainText(job.title);
      await page.getByRole('button', { name: 'Close job details', exact: true }).click(); await expect(opener).toBeFocused();
      await page.reload(); await ready(1, 25, 2); expect(reads.at(-1).body.retrieval_mode).toBe(mode);
      // Correction503 retains accepted page3/73 while corpus already has25.
      await plan([]); await submit(); const start = reads.length;
      const accepted = await store(), time = await page.locator('.query-result-read-state time').getAttribute('datetime');
      const toolbar = await page.locator('.query-console-results').textContent();
      await page.locator('.job-card').first().evaluate(card => { window.shrinkCard = card; });
      const control = { started: deferred(), release: deferred() }; gates.push(control); held = control;
      await plan(expectedSteps); await next().click(); const failed = await control.started.promise;
      await expect(page.locator('.job-card')).toHaveCount(24); expect(await store()).toEqual(accepted);
      await expect(page.getByRole('button', { name: 'Export 73 results', exact: true })).toBeDisabled();
      control.release.resolve(); await expect(alert()).toContainText('Controlled correction delivery unavailable');
      expect(reads.slice(start).map(r => [r.body.page, r.original.total, r.deliveredStatus])).toEqual([[4, 49, 200], [3, 25, 200], [2, 25, 503]]);
      expect(await page.locator('.job-card').first().evaluate(card => card === window.shrinkCard)).toBe(true);
      expect(await store()).toEqual(accepted); await expect(page.locator('.query-result-read-state time')).toHaveAttribute('datetime', time);
      expect(await page.locator('.query-console-results').textContent()).toBe(toolbar);
      await alert().scrollIntoViewIfNeeded(); await page.screenshot({ path: info.outputPath('shrinking-page-error.png') });
      await download(25, failed.body.scope); await expect(page.getByRole('button', { name: 'Export 73 results', exact: true })).toBeEnabled();
      await input().fill('Later unapplied 中文'); const laterMode = mode === 'lexical' ? 'hybrid' : 'lexical'; await selector().selectOption(laterMode);
      const retryStart = reads.length; await page.getByRole('button', { name: 'Retry job results', exact: true }).focus(); await page.keyboard.press('Enter');
      await ready(1, 25, 2); await expect(alert()).toHaveCount(0);
      expect(reads.slice(retryStart).map(r => [r.body.page, r.original.total])).toEqual([[4, 25], [2, 25]]);
      expect(reads[retryStart].body).toEqual({ ...failed.body, page: 4 });
      expect(reads[retryStart + 1].body).toEqual(failed.body);
      await expect(input()).toHaveValue('Later unapplied 中文'); await expect(selector()).toHaveValue(laterMode);
      await download(25, failed.body.scope);
      // Real zero during the same descending correction needs no further read.
      await plan([]); await submit(); const zeroStart = reads.length;
      await plan([...expectedSteps, { page: 2, retained: 0 }]); await next().click(); await ready(0, 0, 1);
      expect(reads.slice(zeroStart).map(r => [r.body.page, r.original.total])).toEqual([[4, 49], [3, 25], [2, 0]]);
      await expect(page.getByRole('status', { name: 'Empty job results', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Export 0 results', exact: true })).toBeDisabled();
      expect(JSON.parse((await store()).session).page).toBe(1);
      const zero = await page.request.post(api + exportPath, { data: { scope: reads.at(-1).body.scope, retrieval_mode: mode } });
      expect(zero.status()).toBe(200); expect(zero.headers()['x-export-row-count']).toBe('0'); expect(await parseCsv(await zero.text())).toEqual([]);
      await plan([]); await page.reload(); await ready(24, 73, 1); await expect(alert()).toHaveCount(0);
      const after = await state(); expect(after).toEqual(before); expect(commands).toEqual([]); expect(errors).toEqual([]);
      const geometry = await page.locator('main').evaluate(main => ({ width: main.clientWidth, scroll: main.scrollWidth,
        font: getComputedStyle(document.documentElement).fontSize })); expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
      expect(geometry.font).toBe(`${scale * 16}px`); await page.screenshot({ path: info.outputPath('shrinking-page-final.png') });
      await writeFile(info.outputPath('shrinking-page-report.json'), JSON.stringify({ mode, width, scale, project: info.project.name,
        before, after, reads, exports, csv, plans, geometry, commands, errors,
        cases: ['actual-multiple-shrink', 'complete-corrected-csv', 'detail-focus-return', 'corrected-page-reload',
          'pending-retained-page', 'failed-correction', 'changed-corpus-retained-csv', 'original-page-keyboard-retry',
          'later-draft-mode-retained', 'complete-retried-csv', 'zero-during-correction', 'zero-header-csv', 'reset-reload'] }, null, 2) + '\n');
    } finally {
      gates.forEach(control => control.release.resolve()); await routes.remove(); await plan([]);
    }
  });
}
