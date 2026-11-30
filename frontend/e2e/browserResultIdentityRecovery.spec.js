import { expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { test } from './routeLifecycle.js';

const api = process.env.BROWSER_RESULT_IDENTITY_API;
const sessionKey = 'job-browser-applied-scope:v1';
const heldResponses = new WeakMap();
test.afterEach(async ({ page }) => {
  heldResponses.get(page)?.();
  heldResponses.delete(page);
});

function parseCsv(csv) {
  return JSON.parse(execFileSync('python3', ['-c',
    'import csv,io,json,sys; print(json.dumps(list(csv.reader(io.StringIO(sys.stdin.read())))))'],
  { input: csv, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }));
}

async function noticeGeometry(page, width, scale) {
  const result = await page.locator('.query-result-read-error').evaluate(alert => {
    const main = document.querySelector('#main-content'), button = alert.querySelector('button');
    const split = [], overflow = [];
    for (const element of alert.querySelectorAll('p,button')) {
      const bounds = element.getBoundingClientRect();
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode, range = document.createRange();
        if (!node.textContent.trim()) continue;
        range.selectNodeContents(node);
        for (const line of range.getClientRects()) {
          if (line.width && (line.left < bounds.left - 1 || line.right > bounds.right + 1)) overflow.push(node.textContent);
        }
        for (const word of node.textContent.matchAll(/[A-Za-z]{4,}/g)) {
          range.setStart(node, word.index); range.setEnd(node, word.index + word[0].length);
          if ([...range.getClientRects()].filter(rect => rect.width && rect.height).length > 1) split.push(word[0]);
        }
      }
    }
    return { documentWidth: document.documentElement.scrollWidth, mainWidth: main.clientWidth,
      mainScroll: main.scrollWidth, split, overflow, retryFont: parseFloat(getComputedStyle(button).fontSize),
      retryHeight: button.getBoundingClientRect().height };
  });
  expect(result.documentWidth).toBeLessThanOrEqual(width);
  expect(result.mainScroll).toBeLessThanOrEqual(result.mainWidth + 1);
  expect(result.split).toEqual([]); expect(result.overflow).toEqual([]);
  expect(result.retryFont).toBe(14 * scale); expect(result.retryHeight).toBeGreaterThanOrEqual(44);
  return result;
}

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`actual Job identities retain read and detail context at ${width}px ${scale * 100}%`, async ({ page, routes }, info) => {
    test.skip(!api, 'Requires explicit BROWSER_RESULT_IDENTITY_API and an owned test database.');
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true }), scale);
    const state = async () => {
      const response = await page.request.get(`${api}/api/test/identity-state`);
      expect(response.status()).toBe(200); return response.json();
    };
    const before = await state(); expect(Object.keys(before)).toHaveLength(44);
    const reads = [], exports = [], commands = [], errors = [], geometry = [];
    page.on('pageerror', error => errors.push(error.message));
    let delivery = 'duplicate', release = null;
    await routes.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), url = new URL(request.url());
      const method = request.method(), pathname = url.pathname;
      if (method !== 'GET' && !(method === 'POST' && [
        '/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export',
      ].includes(pathname))) {
        commands.push({ method, pathname }); await route.abort(); return;
      }
      const response = await route.fetch({ url: `${api}${pathname}${url.search}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      if (pathname === '/api/jobs/search/export') {
        exports.push({ request: request.postDataJSON(), headers: response.headers() });
        await route.fulfill({ response }); return;
      }
      const payload = await response.json();
      const item = { pathname, method, request: request.postData() ? request.postDataJSON() : null,
        payload, delivery: pathname === '/api/jobs/search' ? delivery : 'actual' };
      reads.push(item);
      if (pathname === '/api/jobs/search' && delivery !== 'actual') {
        const selected = delivery;
        if (selected === 'hold-duplicate') await new Promise(resolve => {
          release = resolve; heldResponses.set(page, resolve);
        });
        const damaged = structuredClone(payload);
        expect(damaged.jobs.length).toBeGreaterThan(1);
        if (selected === 'missing') delete damaged.jobs[1].id;
        else damaged.jobs[1].id = damaged.jobs[0].id;
        item.delivered_ids = damaged.jobs.map(job => job.id ?? null);
        await route.fulfill({ status: 200, json: damaged }); return;
      }
      await route.fulfill({ response });
    });
    const searches = () => reads.filter(item => item.pathname === '/api/jobs/search');
    const stored = () => page.evaluate(key => sessionStorage.getItem(key), sessionKey);
    const cards = page.locator('.job-card'), draft = page.getByPlaceholder('Search Job Description...');
    const metrics = page.locator('.query-console-results');
    const alert = page.getByRole('alert', { name: 'Job results read' });
    const retry = page.getByRole('button', { name: 'Retry job results', exact: true });
    await page.goto('/#jobs');
    await expect(alert).toBeVisible(); await expect(cards).toHaveCount(0);
    await expect(metrics).toHaveText('Matched jobs—Page—');
    await expect(page.getByRole('status', { name: 'Empty job results' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Export results', exact: true })).toBeDisabled();
    geometry.push(await noticeGeometry(page, width, scale));
    const initial = searches().at(-1).request;
    await draft.fill('Later initial draft'); delivery = 'actual';
    await retry.scrollIntoViewIfNeeded(); await retry.focus(); await page.keyboard.press('Enter');
    await expect(alert).toHaveCount(0); await expect(cards).toHaveCount(24);
    expect(searches().at(-1).request).toEqual(initial);
    await expect(draft).toHaveValue('Later initial draft');
    const accepted = searches().at(-1).payload;
    expect(accepted.total).toBe(35);
    const freshness = await page.locator('.query-result-read-state time').getAttribute('datetime');
    const originalSession = await stored();
    await cards.first().evaluate(card => { window.identityRetainedCard = card; });
    const opener = cards.first().locator('.view-btn');
    await draft.fill('IdentityCohort'); delivery = 'hold-duplicate';
    await page.getByRole('button', { name: 'New search', exact: true }).click();
    await expect.poll(() => release !== null).toBe(true);
    await expect(cards).toHaveCount(24);
    await opener.scrollIntoViewIfNeeded(); await opener.focus(); await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('#job-detail-title')).toHaveText(accepted.jobs[0].title);
    expect(reads.some(item => item.pathname === `/api/jobs/${accepted.jobs[0].id}`)).toBe(true);
    release(); release = null;
    await expect(page.locator('.query-result-read-error')).toBeVisible();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('#job-detail-title')).toHaveText(accepted.jobs[0].title);
    expect(await cards.first().evaluate(card => card === window.identityRetainedCard)).toBe(true);
    await expect(page.locator('.query-result-read-state time')).toHaveAttribute('datetime', freshness);
    expect(await stored()).toBe(originalSession);
    await dialog.getByRole('button', { name: 'Close job details', exact: true }).click();
    await expect(dialog).toHaveCount(0); await expect(opener).toBeFocused();
    geometry.push(await noticeGeometry(page, width, scale));
    const submitted = searches().at(-1).request;
    await draft.fill('Later replacement draft'); delivery = 'actual';
    await retry.focus(); await page.keyboard.press('Enter');
    await expect(alert).toHaveCount(0); await expect(cards).toHaveCount(24);
    await expect(page.getByRole('region', { name: 'Job results', exact: true })).toHaveAttribute('aria-busy', 'false');
    await expect(page.getByRole('group', { name: 'Layer 1' })).toContainText('IdentityCohort');
    expect(searches().at(-1).request).toEqual(submitted);
    expect(searches().at(-1).payload.total).toBe(30);
    await expect(draft).toHaveValue('Later replacement draft');
    const shared = searches().at(-1).payload.jobs.filter(job => job.title === 'Identity shared role');
    expect(shared).toHaveLength(2); expect(shared[0].id).not.toBe(shared[1].id);
    // Equal visible titles/company names still target their own persisted Jobs.
    for (const job of shared) {
      const index = searches().at(-1).payload.jobs.findIndex(row => row.id === job.id);
      const ownOpener = cards.nth(index).locator('.view-btn');
      await ownOpener.scrollIntoViewIfNeeded(); await ownOpener.focus(); await page.keyboard.press('Enter');
      await expect(dialog.locator('#job-detail-title')).toHaveText(job.title);
      expect(reads.some(item => item.pathname === `/api/jobs/${job.id}`)).toBe(true);
      await dialog.getByRole('button', { name: 'Close job details', exact: true }).click();
      await expect(dialog).toHaveCount(0); await expect(ownOpener).toBeFocused();
    }
    const pageOne = await cards.allTextContents(), cohortSession = await stored();
    delivery = scale === 1 ? 'duplicate' : 'missing';
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(alert).toBeVisible(); expect(await cards.allTextContents()).toEqual(pageOne);
    await expect(metrics).toContainText('1 /'); expect(await stored()).toBe(cohortSession);
    const nextRequest = searches().at(-1).request;
    expect(nextRequest.page).toBe(2); delivery = 'actual'; await retry.click();
    await expect(alert).toHaveCount(0); await expect(cards).toHaveCount(6);
    await expect(metrics).toContainText('2 /');
    expect(searches().at(-1).request).toEqual(nextRequest);
    await expect(draft).toHaveValue('Later replacement draft');
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export 30 results', exact: true }).click();
    const download = await downloadPromise, csv = await readFile(await download.path(), 'utf8');
    const exportedIds = parseCsv(csv).slice(1).map(row => row[0]);
    expect(exportedIds).toHaveLength(30);
    expect(exportedIds.sort()).toEqual(Array.from({ length: 30 }, (_, index) => `identity-${String(index).padStart(3, '0')}`));
    expect(exports).toHaveLength(1); expect(exports[0].request.scope).toEqual(nextRequest.scope);
    expect(exports[0].request.retrieval_mode).toBe('lexical');
    await page.getByRole('button', { name: 'Edit layer', exact: true }).click();
    await draft.fill('"nonexistent identity recovery sentinel 20261010"');
    await page.getByRole('button', { name: 'Apply layer changes', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'No Jobs Found', exact: true })).toBeVisible();
    expect(searches().at(-1).payload.total).toBe(0); await expect(cards).toHaveCount(0);
    await draft.fill('IdentityCohort'); await page.getByRole('button', { name: 'New search', exact: true }).click();
    await expect(cards).toHaveCount(24); await expect(draft).toHaveValue('');
    const reloadScope = searches().at(-1).request.scope;
    await page.reload(); await expect(cards).toHaveCount(24);
    expect(searches().at(-1).request.scope).toEqual(reloadScope);
    await expect(draft).toHaveValue('');
    const after = await state(); expect(after).toEqual(before);
    expect(commands).toEqual([]); expect(errors).toEqual([]);
    const evidence = info.outputPath('evidence'); await mkdir(evidence, { recursive: true });
    await writeFile(path.join(evidence, 'flow.json'), JSON.stringify({ width, scale, reads, exports, commands, errors,
      before, after, geometry, csv }, null, 2) + '\n');
    if (width === 320 && scale === 2) await page.screenshot({ path: path.join(evidence, 'final.png') });
  });
}
