import { test, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const api = process.env.DRAFT_COUNT_NATIVE_API;
const evidence = process.env.DRAFT_COUNT_EVIDENCE_DIR;
const sessionKey = 'job-browser-applied-scope:v1';
const initialScope = { layers: [{ client_id: 'complete-root', text_expression: 'Calendar',
  structured_filters: { location: 'Hong Kong', salary_min: 0, salary_max: 0 } }] };

for (const width of [1366, 760, 320]) for (const scale of [100, 200]) {
  test(`complete draft count ${width}px ${scale}%`, async ({ page }, info) => {
    test.skip(!api, 'Requires owned PostgreSQL draft-count harness.');
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 200) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    const reads = [], errors = [];
    let failNext = false;
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const request = route.request(), pathname = new URL(request.url()).pathname;
      expect(request.method() === 'GET' || (request.method() === 'POST' && ['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(pathname))).toBe(true);
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      const record = { pathname, method: request.method(), body: request.postDataJSON(), status: response.status(),
        result: pathname === '/api/jobs/search' ? await response.json() : null,
        csv: pathname === '/api/jobs/search/export' ? await response.text() : null,
        rowCount: response.headers()['x-export-row-count'] || null };
      reads.push(record);
      if (pathname === '/api/jobs/search' && failNext) {
        failNext = false; record.delivered = 503;
        await route.fulfill({ status: 503, json: { detail: 'Controlled reset delivery failure' } });
      } else await route.fulfill({ response });
    });
    const state = async () => (await (await page.request.get(`${api}/api/test/draft-count-state`)).json());
    const before = await state(); expect(Object.keys(before.snapshot)).toHaveLength(44);
    await page.addInitScript(({ key, scope }) => {
      if (sessionStorage.getItem(key) === null) sessionStorage.setItem(key, JSON.stringify({ version: 1, scope, retrieval_mode: 'lexical' }));
    }, { key: sessionKey, scope: initialScope });
    await page.goto('/#jobs');
    await page.evaluate(next => { document.documentElement.style.fontSize = `${16 * next / 100}px`; }, scale);
    const input = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
    const status = page.getByRole('status', { name: 'Search draft', exact: true });
    const searches = () => reads.filter(row => row.pathname === '/api/jobs/search');
    const edit = () => page.getByRole('group', { name: 'Layer 1', exact: true }).getByRole('button', { name: 'Edit layer', exact: true });
    const settled = async () => {
      await expect(page.getByRole('status', { name: 'Refreshing filter counts', exact: true })).toHaveCount(0);
      await expect(page.getByText('Checking search availability…', { exact: true })).toHaveCount(0);
    };
    const download = async count => {
      const event = page.waitForEvent('download');
      await page.getByRole('button', { name: `Export ${count} results`, exact: true }).click();
      const bytes = await readFile(await (await event).path(), 'utf8');
      const exported = reads.filter(row => row.pathname === '/api/jobs/search/export').at(-1);
      expect(exported.rowCount).toBe(String(count)); expect(bytes).toBe(exported.csv);
      return { bytes, exported };
    };
    await expect(page.getByRole('button', { name: 'Export 27 results', exact: true })).toBeEnabled();
    await settled();
    const initial = searches().at(-1).result; expect(initial.total).toBe(27);
    const session = await page.evaluate(key => sessionStorage.getItem(key), sessionKey);
    const hash = await page.evaluate(() => location.hash), readCount = reads.length;
    await edit().click(); await expect(input).toHaveValue('Calendar');
    await expect(status).toContainText('No unapplied changes');
    await page.getByRole('button', { name: 'Reset filters', exact: true }).click();
    await expect(status).toContainText('2 unapplied changes');
    await expect(page.getByText('2 pending changes', { exact: true })).toBeVisible();
    await expect(input).toHaveValue('Calendar');
    const resetStatus = await status.textContent();
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await expect(status).toContainText('2 unapplied changes');
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await expect(page.getByText('2 pending changes', { exact: true })).toBeVisible();
    expect(reads).toHaveLength(readCount);
    expect(await page.evaluate(key => sessionStorage.getItem(key), sessionKey)).toBe(session);
    expect(await page.evaluate(() => location.hash)).toBe(hash);
    const geometry = await status.evaluate(element => {
      const rect = element.getBoundingClientRect(); return { left: rect.left, right: rect.right, width: innerWidth };
    });
    expect(geometry.left).toBeGreaterThanOrEqual(0); expect(geometry.right).toBeLessThanOrEqual(width);
    if (evidence) {
      await mkdir(evidence, { recursive: true }); await status.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(evidence, `${info.project.name}-${width}-${scale}-draft.png`) });
    }
    const retainedCsv = await download(27); expect(retainedCsv.exported.body.scope).toEqual(initial.applied_scope);
    expect(retainedCsv.bytes).not.toContain('Calendar undated');
    const readsBeforeDiscard = reads.length;
    await page.getByRole('button', { name: 'Discard draft', exact: true }).click();
    await expect(status).toContainText('No unapplied changes');
    expect(reads).toHaveLength(readsBeforeDiscard);
    expect(await page.evaluate(key => sessionStorage.getItem(key), sessionKey)).toBe(session);
    await edit().click(); await page.getByRole('button', { name: 'Reset filters', exact: true }).click();
    await expect(status).toContainText('2 unapplied changes');
    failNext = true;
    await page.getByRole('button', { name: 'Apply layer changes', exact: true }).click();
    await expect(page.getByRole('alert', { name: 'Job results read', exact: true })).toContainText('Controlled reset delivery failure');
    await expect(status).toContainText('2 unapplied changes');
    const submitted = searches().at(-1); expect(submitted.result.total).toBe(28); expect(submitted.delivered).toBe(503);
    expect(await page.evaluate(key => sessionStorage.getItem(key), sessionKey)).toBe(session);
    await input.fill('Calendar ordinary');
    await expect(status).toContainText('3 unapplied changes');
    await page.getByRole('button', { name: 'Retry job results', exact: true }).click();
    await expect(page.getByRole('alert', { name: 'Job results read', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Export 28 results', exact: true })).toBeEnabled();
    await settled();
    const retried = searches().at(-1); expect(retried.body).toEqual(submitted.body);
    await expect(input).toHaveValue('Calendar ordinary'); await expect(status).toContainText('1 unapplied change');
    const retryStatus = await status.textContent();
    const next = page.waitForResponse(response => new URL(response.url()).pathname === '/api/jobs/search');
    await page.getByRole('button', { name: 'Next', exact: true }).click(); expect((await next).status()).toBe(200);
    await expect(page.getByRole('article')).toHaveCount(4);
    const opener = page.getByRole('button', { name: /^View Calendar .* at Calendar Company$/ }).first();
    await opener.click(); await expect(page.getByRole('dialog')).toBeVisible(); await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0); await expect(opener).toBeFocused(); await expect(input).toHaveValue('Calendar ordinary');
    const resetCsv = await download(28); expect(resetCsv.exported.body.scope).toEqual(retried.result.applied_scope);
    expect(resetCsv.bytes).toContain('Calendar undated'); expect(resetCsv.bytes).toContain('Kowloon');
    const newRead = page.waitForResponse(response => new URL(response.url()).pathname === '/api/jobs/search');
    await page.getByRole('button', { name: 'New search', exact: true }).click(); expect((await newRead).status()).toBe(200);
    await expect(page.getByRole('button', { name: 'Export 24 results', exact: true })).toBeEnabled();
    await settled();
    const later = searches().at(-1).result; expect(later.total).toBe(24);
    await expect(status).toContainText('No unapplied changes'); await expect(input).toHaveValue('');
    const laterCsv = await download(24); expect(laterCsv.exported.body.scope).toEqual(later.applied_scope);
    await page.reload(); await expect(page.getByRole('button', { name: 'Export 24 results', exact: true })).toBeEnabled();
    await page.evaluate(next => { document.documentElement.style.fontSize = `${16 * next / 100}px`; }, scale);
    await settled(); await expect(status).toContainText('No unapplied changes');
    const after = await state(); expect(after).toEqual(before); expect(errors).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (evidence) {
      const stem = `${info.project.name}-${width}-${scale}`;
      await writeFile(path.join(evidence, `${stem}.json`), JSON.stringify({ before, after, initial, submitted, retried, later, resetStatus, retryStatus, geometry, reads, errors }, null, 2));
      for (const [count, value] of [[27, retainedCsv], [28, resetCsv], [24, laterCsv]]) await writeFile(path.join(evidence, `${stem}-${count}.csv`), value.bytes);
      await page.screenshot({ path: path.join(evidence, `${stem}.png`), fullPage: true });
    }
  });
}
