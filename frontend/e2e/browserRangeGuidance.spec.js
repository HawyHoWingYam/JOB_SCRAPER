import { expect } from '@playwright/test';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { test } from './routeLifecycle';
import { JOB_BROWSER_SESSION_KEY } from '../src/components/jobBrowserSessionStorage';

const api = process.env.BROWSER_RANGE_READ_API;
const evidenceDir = process.env.BROWSER_RANGE_EVIDENCE_DIR;
const layouts = [1366, 760, 320].flatMap(width => [1, 2].map(scale => ({ width, scale, forced: false })));
layouts.push({ width: 320, scale: 2, forced: true });

async function dateValue(page, offsetDays = 0) {
  return page.evaluate(offset => {
    const date = new Date(); date.setDate(date.getDate() + offset);
    return `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, '0')}-${`${date.getDate()}`.padStart(2, '0')}`;
  }, offsetDays);
}

for (const layout of layouts) test(`actual Browser date correction, search, edit, export and retry at ${layout.width}px ${layout.scale * 100}%${layout.forced ? ' system colors' : ''}`, async ({ page, routes }) => {
  test.skip(!api, 'Requires explicit actual read-only Job Search API.');
  test.setTimeout(150_000);
  const apiBase = new URL(api);
  expect(apiBase.origin).toBe('http://127.0.0.1:8000');
  expect(apiBase.pathname).toBe('/');
  expect(apiBase.search).toBe('');
  expect(apiBase.hash).toBe('');
  await page.setViewportSize({ width: layout.width, height: 900 });
  await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
    document.documentElement.style.fontSize = `${scale * 100}%`;
  }, { once: true }), layout.scale);
  if (layout.forced) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });

  const reads = [], commands = [], errors = [], exports = [];
  let heldSearch = null;
  page.on('pageerror', error => errors.push(error.message));
  await routes.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    const allowedRead = request.method() === 'GET'
      || (request.method() === 'POST' && ['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(path));
    if (!allowedRead) { commands.push(`${request.method()} ${path}`); await route.abort(); return; }

    const requestUrl = new URL(request.url());
    const response = await route.fetch({
      url: new URL(`${requestUrl.pathname}${requestUrl.search}`, apiBase).href,
      maxRetries: 0,
    });
    if (path === '/api/jobs/search/export') {
      const body = await response.body();
      exports.push({ method: request.method(), request: request.postDataJSON(), status: response.status(),
        bytes: body.length, rowCount: response.headers()['x-export-row-count'] || null });
      await route.fulfill({ response });
      return;
    }

    const payload = await response.json();
    const item = { path, method: request.method(), request: request.postData() ? request.postDataJSON() : null,
      status: response.status(), payload, delivery: 'actual' };
    if (path === '/api/jobs/search') {
      reads.push(item);
      const plan = heldSearch; heldSearch = null;
      if (plan) {
        plan.item = item; await plan.gate;
        await route.fulfill({ status: 503, json: { detail: 'Controlled date search delivery unavailable' } });
        return;
      }
    }
    if (path === '/api/jobs/search/facets') reads.push(item);
    if (![200, 422].includes(response.status())) throw new Error(`Unexpected ${path} status ${response.status()}`);
    await route.fulfill({ response });
  });

  const armFailure = () => {
    const plan = { item: null }; plan.gate = new Promise(resolve => { plan.release = resolve; });
    heldSearch = plan; return plan;
  };

  await page.goto('/#jobs');
  await expect(page.locator('.job-card')).toHaveCount(24);
  await expect(page.getByRole('status', { name: 'Refreshing filter counts' })).toHaveCount(0);
  const input = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
  const toggle = page.getByRole('button', { name: 'Filters', exact: true });
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
  const dateFrom = page.getByLabel('Date From', { exact: true });
  const dateTo = page.getByLabel('Date To', { exact: true });
  const expFrom = page.getByLabel('Job experience from', { exact: true });
  const expTo = page.getByLabel('Job experience to', { exact: true });
  const searches = () => reads.filter(item => item.path === '/api/jobs/search');
  const initialSearchCount = searches().length;
  const originalSession = await page.evaluate(key => sessionStorage.getItem(key), JOB_BROWSER_SESSION_KEY);

  const last7 = page.getByRole('button', { name: 'Last 7 days', exact: true });
  await last7.click();
  expect(await dateTo.inputValue()).toBe(await dateValue(page));
  expect(await dateFrom.inputValue()).toBe(await dateValue(page, -6));
  expect(last7).toHaveAttribute('aria-pressed', 'true');
  expect(searches()).toHaveLength(initialSearchCount);
  expect(await page.evaluate(key => sessionStorage.getItem(key), JOB_BROWSER_SESSION_KEY)).toBe(originalSession);
  const selectedDates = [await dateFrom.inputValue(), await dateTo.inputValue()];
  const editDates = page.getByRole('button', { name: 'Edit dates', exact: true });
  await editDates.focus(); await page.keyboard.press('Enter');
  await expect(dateFrom).toBeFocused();
  expect([await dateFrom.inputValue(), await dateTo.inputValue()]).toEqual(selectedDates);
  expect(last7).toHaveAttribute('aria-pressed', 'true');

  const today = await dateValue(page);
  const rangeStart = await dateValue(page, -6);
  await dateFrom.fill(await dateValue(page, 1));
  await dateTo.fill(today);
  await expFrom.fill('5'); await expTo.fill('3');
  const dateAlert = page.getByRole('alert');
  await expect(dateAlert).toContainText('Date from must be on or before date to.');
  const rangeAction = page.getByRole('button', { name: 'Correct range', exact: true });
  const targetHeights = await Promise.all(
    [dateFrom, dateTo, expFrom, expTo, editDates, rangeAction]
      .map(target => target.evaluate(element => element.getBoundingClientRect().height)),
  );
  expect(Math.min(...targetHeights)).toBeGreaterThanOrEqual(44);
  const deckBounds = await page.locator('.filter-deck').boundingBox();
  const fieldBounds = await Promise.all(
    [dateFrom, dateTo, expFrom, expTo, rangeAction]
      .map(target => target.boundingBox()),
  );
  for (const bounds of fieldBounds) {
    expect(bounds.x).toBeGreaterThanOrEqual(deckBounds.x);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(deckBounds.x + deckBounds.width + 1);
  }
  await expect(dateFrom).toHaveAttribute('aria-invalid', 'true');
  await expect(dateTo).toHaveAttribute('aria-invalid', 'true');
  await expect(dateFrom).toHaveAccessibleDescription(/job post calendar date/i);
  await expect(dateFrom).toHaveAccessibleDescription(/Date from must be on or before date to/);
  await expect(expFrom).not.toHaveAttribute('aria-invalid');
  await expect(page.getByRole('button', { name: 'New search', exact: true })).toBeDisabled();

  await toggle.click();
  await rangeAction.focus(); await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true'); await expect(dateFrom).toBeFocused();
  await dateFrom.fill(rangeStart);
  await expect(dateAlert).toContainText('Experience from must be on or before experience to.');
  await expect(dateFrom).not.toHaveAttribute('aria-invalid'); await expect(dateTo).not.toHaveAttribute('aria-invalid');
  await expect(expFrom).toHaveAttribute('aria-invalid', 'true'); await expect(expTo).toHaveAttribute('aria-invalid', 'true');
  await page.getByRole('button', { name: 'Correct range', exact: true }).click(); await expect(expFrom).toBeFocused();
  await expFrom.fill('0'); await expTo.fill('1');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expFrom.fill(''); await expTo.fill('');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(expFrom).not.toHaveAttribute('aria-invalid'); await expect(expTo).not.toHaveAttribute('aria-invalid');
  expect(searches()).toHaveLength(initialSearchCount);

  await page.getByRole('button', { name: 'New search', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Export [1-9]\d* results$/ })).toBeEnabled();
  const firstRequest = searches().at(-1);
  expect(firstRequest.status).toBe(200);
  expect(firstRequest.request.scope.layers[0].structured_filters).toMatchObject({
    posted_date_from: rangeStart, posted_date_to: today,
  });
  await expect(page.locator('.job-card')).not.toHaveCount(0);
  const firstLayerId = firstRequest.payload.applied_scope.layers[0].client_id;
  const appliedSession = await page.evaluate(key => sessionStorage.getItem(key), JOB_BROWSER_SESSION_KEY);

  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Export [1-9]\d* results$/ }).click();
  const download = await downloadEvent;
  const exportRecord = exports.at(-1);
  expect(exportRecord.status).toBe(200); expect(Number(exportRecord.rowCount)).toBeGreaterThan(0);
  expect(exportRecord.request.scope.layers[0].client_id).toBe(firstLayerId);
  expect(exportRecord.request.scope.layers[0].structured_filters).toMatchObject({
    posted_date_from: rangeStart, posted_date_to: today,
  });
  const csv = await readFile(await download.path(), 'utf8');
  expect(csv).toContain('posted_date'); expect(csv.trim().split('\n').length).toBeGreaterThan(1);

  await page.reload(); await expect(page.getByRole('button', { name: /^Export [1-9]\d* results$/ })).toBeEnabled();
  expect(searches().at(-1).payload.applied_scope.layers[0].client_id).toBe(firstLayerId);
  expect(searches().at(-1).request.scope.layers[0].structured_filters).toMatchObject({
    posted_date_from: rangeStart, posted_date_to: today,
  });
  expect(await page.evaluate(key => sessionStorage.getItem(key), JOB_BROWSER_SESSION_KEY)).toBe(appliedSession);

  await page.getByRole('group', { name: 'Layer 1', exact: true }).getByRole('button', { name: 'Edit layer', exact: true }).click();
  await page.getByRole('button', { name: 'Edit dates', exact: true }).click(); await expect(dateFrom).toBeFocused();
  await dateFrom.fill(today);
  await page.getByRole('button', { name: 'Apply layer changes', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Export [1-9]\d* results$/ })).toBeEnabled();
  expect(searches().at(-1).payload.applied_scope.layers[0].client_id).toBe(firstLayerId);
  expect(searches().at(-1).request.scope.layers[0].structured_filters.posted_date_from).toBe(today);

  await page.getByRole('group', { name: 'Layer 1', exact: true }).getByRole('button', { name: 'Edit layer', exact: true }).click();
  await page.getByRole('button', { name: 'Edit dates', exact: true }).click();
  await dateFrom.fill(rangeStart);
  const priorRows = await page.locator('.job-card').allTextContents();
  const priorSession = await page.evaluate(key => sessionStorage.getItem(key), JOB_BROWSER_SESSION_KEY);
  const failed = armFailure();
  await page.getByRole('button', { name: 'Apply layer changes', exact: true }).click();
  await expect.poll(() => Boolean(failed.item)).toBe(true);
  const failedRequest = failed.item.request;
  failed.release();
  await expect(page.getByRole('alert', { name: 'Job results read', exact: true })).toBeVisible();
  expect(await page.locator('.job-card').allTextContents()).toEqual(priorRows);
  expect(await page.evaluate(key => sessionStorage.getItem(key), JOB_BROWSER_SESSION_KEY)).toBe(priorSession);
  const readCount = searches().length;
  await page.getByRole('button', { name: 'Retry job results', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Export [1-9]\d* results$/ })).toBeEnabled();
  expect(searches()).toHaveLength(readCount + 1);
  expect(searches().at(-1).request).toEqual(failedRequest);
  expect(searches().at(-1).payload.applied_scope.layers[0].client_id).toBe(firstLayerId);
  expect(commands).toEqual([]); expect(errors).toEqual([]);

  const result = { viewport: layout, dateRange: { from: rangeStart, to: today },
    search: firstRequest, export: exportRecord, download: { suggestedFilename: download.suggestedFilename(), bytes: exportRecord.bytes },
    failedRequest, retryRequest: searches().at(-1), commands, errors };
  if (evidenceDir) { await mkdir(evidenceDir, { recursive: true }); await writeFile(`${evidenceDir}/date-range-${layout.width}-${layout.scale}${layout.forced ? '-forced' : ''}.json`, JSON.stringify(result, null, 2) + '\n'); }
});
