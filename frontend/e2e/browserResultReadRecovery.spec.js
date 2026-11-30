import { test, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

const actualReadAPI = process.env.BROWSER_RESULT_READ_API;
const evidenceDir = process.env.BROWSER_RESULT_EVIDENCE_DIR;
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'wait' }));

async function measure(page, name, width, scale) {
  const data = await page.locator('.job-results-area').evaluate(region => {
    const main = document.querySelector('#main-content'), bounds = [], split = [];
    for (const element of region.querySelectorAll('.query-result-read-state,.query-requested-scope p,.query-requested-scope li,.query-result-read-error p,.query-result-read-error button')) {
      if (!element.getClientRects().length) continue;
      const rect = element.getBoundingClientRect(), walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode, range = document.createRange();
        if (!node.textContent.trim()) continue;
        range.selectNodeContents(node);
        for (const line of range.getClientRects()) if (line.width && (line.left < rect.left - 1 || line.right > rect.right + 1)) bounds.push(node.textContent.trim());
        for (const word of node.textContent.matchAll(/[A-Za-z]{4,}/g)) {
          range.setStart(node, word.index); range.setEnd(node, word.index + word[0].length);
          if ([...range.getClientRects()].filter(line => line.width && line.height).length > 1) split.push(word[0]);
        }
      }
    }
    const button = region.querySelector('.query-result-read-error button');
    return { mainClient: main.clientWidth, mainScroll: main.scrollWidth, documentScroll: document.documentElement.scrollWidth,
      bounds, split, retry: button ? { font: parseFloat(getComputedStyle(button).fontSize), height: button.getBoundingClientRect().height } : null };
  });
  expect(data.mainScroll).toBeLessThanOrEqual(data.mainClient + 1);
  expect(data.documentScroll).toBeLessThanOrEqual(width);
  expect(data.bounds).toEqual([]); expect(data.split).toEqual([]);
  if (data.retry) { expect(data.retry.font).toBe(14 * scale); expect(data.retry.height).toBeGreaterThanOrEqual(44); }
  if (evidenceDir) {
    await mkdir(evidenceDir, { recursive: true });
    await writeFile(`${evidenceDir}/${name}-${width}-${scale}.json`, JSON.stringify(data, null, 2) + '\n');
    await page.getByRole('region', { name: 'Job results', exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${evidenceDir}/${name}-${width}-${scale}.png` });
  }
}

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`actual Browser result reads recover submitted conditions at ${width}px ${scale * 100}%`, async ({ page }) => {
    test.skip(!actualReadAPI, 'Requires explicit BROWSER_RESULT_READ_API.');
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${scale * 100}%`; }, { once: true }), scale);
    let delivery = 'fail', release = null;
    const reads = [], commands = [];
    await page.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), path = new URL(request.url()).pathname, method = request.method();
      if (method !== 'GET' && !(method === 'POST' && ['/api/jobs/search', '/api/jobs/search/facets'].includes(path))) {
        commands.push(path); await route.abort(); return;
      }
      const response = await route.fetch({ maxRetries: 0 });
      expect(response.status()).toBe(200);
      const payload = await response.json();
      const item = { path, method, request: request.postData() ? request.postDataJSON() : null, payload, delivery: 'actual' };
      reads.push(item);
      if (path === '/api/jobs/search' && delivery !== 'actual') {
        const selected = delivery; item.delivery = selected;
        if (selected === 'hold-fail') await new Promise(resolve => { release = resolve; });
        await route.fulfill({ status: 503, json: { detail: 'Controlled search delivery unavailable' } }); return;
      }
      await route.fulfill({ response });
    });
    await page.goto('/#jobs');
    const metrics = page.locator('.query-console-results'), draft = page.getByPlaceholder('Search Job Description...');
    const region = page.getByRole('region', { name: 'Job results', exact: true });
    const readError = page.getByRole('alert', { name: 'Job results read' });
    await expect(readError).toBeVisible();
    await expect(metrics).toHaveText('Matched jobs—Page—');
    await expect(page.getByRole('status', { name: 'Empty job results' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Export results', exact: true })).toBeDisabled();
    await measure(page, 'initial-unknown', width, scale);
    const initial = reads.find(item => item.path === '/api/jobs/search').request;
    await draft.fill('Later initial draft'); delivery = 'actual';
    const retry = page.getByRole('button', { name: 'Retry job results', exact: true });
    await retry.scrollIntoViewIfNeeded(); await retry.focus(); await page.keyboard.press('Enter');
    await expect(readError).toHaveCount(0); await expect(page.locator('.job-card')).toHaveCount(24);
    expect(reads.filter(item => item.path === '/api/jobs/search').at(-1).request).toEqual(initial);
    await expect(draft).toHaveValue('Later initial draft');
    await expect(page.getByRole('button', { name: 'Filters', exact: true })).toBeEnabled();
    await expect(page.getByRole('status', { name: 'Filter counts' })).toHaveCount(0);
    const freshness = await page.locator('.query-result-read-state time').getAttribute('datetime');
    await page.locator('.job-card').first().evaluate(card => { window.retainedResultCard = card; });
    await draft.fill('Python'); delivery = 'hold-fail';
    await page.getByRole('button', { name: 'New search', exact: true }).click();
    await expect.poll(() => release !== null).toBe(true);
    await expect(region).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('.job-card')).toHaveCount(24);
    expect(await page.locator('.job-card').first().evaluate(card => card === window.retainedResultCard)).toBe(true);
    await expect(page.getByRole('region', { name: 'Requested job search' })).toContainText('Python');
    await measure(page, 'retained-pending', width, scale);
    release(); release = null; await expect(readError).toBeVisible();
    await expect(page.locator('.query-result-read-state time')).toHaveAttribute('datetime', freshness);
    await expect(page.getByRole('status', { name: 'Job results freshness' })).toContainText('Showing the last loaded results');
    await measure(page, 'retained-failed', width, scale);
    const submitted = reads.filter(item => item.path === '/api/jobs/search').at(-1).request;
    await draft.fill('Later replacement draft'); delivery = 'actual';
    await retry.focus(); await page.keyboard.press('Enter'); await expect(readError).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Layer 1' })).toContainText('Python');
    expect(reads.filter(item => item.path === '/api/jobs/search').at(-1).request).toEqual(submitted);
    await expect(draft).toHaveValue('Later replacement draft');
    const successful = reads.filter(item => item.path === '/api/jobs/search').at(-1).payload;
    expect(successful.total).toBeGreaterThan(24);
    const pageOne = await page.locator('.job-card').allTextContents(); delivery = 'hold-fail';
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect.poll(() => release !== null).toBe(true);
    expect(await page.locator('.job-card').allTextContents()).toEqual(pageOne);
    await expect(metrics).toContainText('1 /'); release(); release = null;
    await expect(readError).toBeVisible();
    const pageTwoRequest = reads.filter(item => item.path === '/api/jobs/search').at(-1).request;
    expect(pageTwoRequest.page).toBe(2); delivery = 'actual';
    await retry.click(); await expect(readError).toHaveCount(0); await expect(metrics).toContainText('2 /');
    expect(reads.filter(item => item.path === '/api/jobs/search').at(-1).request).toEqual(pageTwoRequest);
    await expect(draft).toHaveValue('Later replacement draft');
    await page.getByRole('button', { name: 'Edit layer', exact: true }).click();
    await draft.fill('"nonexistent job result recovery sentinel 20261008"');
    await page.getByRole('button', { name: 'Apply layer changes', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'No Jobs Found', exact: true })).toBeVisible();
    expect(reads.filter(item => item.path === '/api/jobs/search').at(-1).payload.total).toBe(0);
    await expect(page.getByRole('button', { name: 'New search', exact: true })).toBeEnabled();
    await draft.fill('Python'); delivery = 'fail'; await page.getByRole('button', { name: 'New search', exact: true }).click();
    await expect(readError).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Last loaded search found no jobs', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Export 0 results', exact: true })).toBeDisabled();
    await measure(page, 'retained-empty-failed', width, scale);
    delivery = 'actual'; await retry.click(); await expect(readError).toHaveCount(0);
    await expect(page.locator('.job-card')).toHaveCount(24); await expect(draft).toHaveValue('');
    expect(commands).toEqual([]);
    if (evidenceDir) await writeFile(`${evidenceDir}/actual-delivery-${width}-${scale}.json`, JSON.stringify({ reads, commands }, null, 2) + '\n');
  });
}
