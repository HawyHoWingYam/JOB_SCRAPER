import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { test } from './routeLifecycle';

const api = process.env.BROWSER_AI_FRESHNESS_API;
const labels = {
  current: 'AI analysis matches saved job facts',
  stale: 'AI analysis may be out of date',
  not_enriched: 'No saved AI analysis yet',
};

for (const { width, scale } of [{ width: 1366, scale: 1 }, { width: 320, scale: 2 }]) {
  test(`actual card AI evidence, retained retry, detail and CSV at ${width}px ${scale * 100}%`, async ({ page, routes }, info) => {
    test.skip(!api, 'Requires an explicitly owned PostgreSQL evidence API');
    expect((await (await page.request.get(`${api}/health`)).json()).service).toBe('job-detail-evidence-smoke-api');
    const state = async () => (await page.request.get(`${api}/api/test/evidence-state`)).json();
    const before = await state();
    const reads = [], commands = [], errors = [];
    let failNext = false;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET' && !['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(url.pathname)) {
        commands.push(url.pathname); await route.abort(); return;
      }
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      reads.push({ path: url.pathname, body: request.postData() ? request.postDataJSON() : null,
        result: url.pathname === '/api/jobs/search' ? await response.json() : null });
      if (url.pathname === '/api/jobs/search' && failNext) {
        failNext = false;
        await route.fulfill({ status: 503, json: { detail: 'Controlled AI card read delivery failure' } });
      } else await route.fulfill({ response });
    });
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true }), scale);
    const input = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
    const ready = async () => {
      await expect(page.locator('.job-card')).toHaveCount(5);
      await expect(input).not.toHaveAttribute('readonly', '');
      await expect(page.getByRole('status', { name: 'Refreshing filter counts' })).toHaveCount(0);
    };
    await page.goto('/#jobs'); await ready();
    const initial = reads.find(read => read.path === '/api/jobs/search').result;
    expect(new Set(initial.jobs.map(job => job.job_intelligence_freshness))).toEqual(new Set(Object.keys(labels)));
    for (const job of initial.jobs) {
      const card = page.getByRole('article', { name: `${job.title} at ${job.company_name}`, exact: true });
      await expect(card.locator('.job-ai-freshness')).toHaveText(labels[job.job_intelligence_freshness]);
      const detail = await (await page.request.get(`${api}/api/jobs/${job.id}`)).json();
      expect(detail.job_intelligence_freshness).toBe(job.job_intelligence_freshness);
    }
    const geometry = await page.locator('.job-ai-freshness').evaluateAll(elements => ({
      mainWidth: document.querySelector('#main-content').clientWidth,
      mainScroll: document.querySelector('#main-content').scrollWidth,
      statuses: elements.map(element => ({ width: element.clientWidth, scroll: element.scrollWidth,
        font: parseFloat(getComputedStyle(element).fontSize), text: element.textContent })),
    }));
    expect(geometry.mainScroll).toBeLessThanOrEqual(geometry.mainWidth + 1);
    expect(geometry.statuses.every(status => status.scroll <= status.width + 1 && status.font === 14 * scale)).toBe(true);
    const stale = initial.jobs.find(job => job.job_intelligence_freshness === 'stale');
    const opener = page.getByRole('button', { name: `View ${stale.title} at ${stale.company_name}`, exact: true });
    const connectedOpener = await opener.elementHandle();
    await opener.focus(); await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toContainText('Job Intelligence may be out of date for the current job facts.');
    await page.getByRole('button', { name: 'Close job details', exact: true }).click();
    await expect(opener).toBeFocused();
    expect(await connectedOpener.evaluate(element => element.isConnected)).toBe(true);
    const session = await page.evaluate(() => sessionStorage.getItem('job-browser-applied-scope:v1'));
    failNext = true;
    await page.getByRole('button', { name: 'New search', exact: true }).click();
    await expect(page.getByRole('alert', { name: 'Job results read', exact: true })).toBeVisible();
    await expect(page.locator('.job-card')).toHaveCount(5);
    await expect(page.getByText(labels.stale, { exact: true })).toBeVisible();
    const failedScope = reads.filter(read => read.path === '/api/jobs/search').at(-1).body.scope;
    await input.fill('Later unapplied draft');
    await page.getByRole('button', { name: 'Retry job results', exact: true }).focus(); await page.keyboard.press('Enter');
    await ready();
    expect(reads.filter(read => read.path === '/api/jobs/search').at(-1).body.scope).toEqual(failedScope);
    await expect(input).toHaveValue('Later unapplied draft');
    await expect(page.getByRole('alert', { name: 'Job results read', exact: true })).toHaveCount(0);
    expect(session).toBeNull();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export 5 results', exact: true }).click();
    const csv = await readFile(await (await download).path(), 'utf8');
    for (const job of initial.jobs) expect(csv).toContain(job.job_id);
    expect(csv.split('\n')[0]).not.toContain('job_intelligence_freshness');
    await opener.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `/tmp/browser-ai-oct9t-${info.project.name}-${width}.png` });
    const after = await state();
    expect(after.snapshot).toEqual(before.snapshot);
    expect(after.manual_requests).toEqual(before.manual_requests);
    expect(commands).toEqual([]); expect(errors).toEqual([]);
    console.log(JSON.stringify({ project: info.project.name, width, scale, geometry, cards: initial.jobs.length, unchangedTables: Object.keys(after.snapshot).length }));
  });
}
