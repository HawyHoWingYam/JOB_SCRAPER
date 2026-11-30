import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { test } from './routeLifecycle';

const baseApi = process.env.BROWSER_EMPTY_API_BASE;
for (const { width, scale } of [{ width: 1366, scale: 1 }, { width: 320, scale: 2 }]) {
  test(`actual empty corpus to Manual browse and filtered recovery at ${width}px ${scale * 100}%`, async ({ page, routes }, info) => {
    test.skip(!baseApi, 'Requires four fresh owned empty PostgreSQL APIs');
    const origin = new URL(baseApi);
    origin.port = String(Number(origin.port) + (info.project.name === 'loaded' ? 2 : 0) + (width === 320 ? 1 : 0));
    const api = origin.origin;
    expect((await (await page.request.get(`${api}/health`)).json()).service).toBe('job-detail-evidence-smoke-api');
    const state = async () => (await page.request.get(`${api}/api/test/evidence-state`)).json();
    const before = await state();
    expect(before.snapshot.jobs).toEqual([]);
    const reads = [], commands = [], errors = [];
    let failNext = false;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      const readPost = ['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(url.pathname);
      if (request.method() !== 'GET' && !readPost && !(request.method() === 'POST' && url.pathname === '/api/jobs/manual')) {
        commands.push(url.pathname); await route.abort(); return;
      }
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      if (url.pathname.startsWith('/api/jobs') || url.pathname.startsWith('/api/companies')) expect([200, 201]).toContain(response.status());
      reads.push({ path: url.pathname, method: request.method(), body: request.postData() ? request.postDataJSON() : null });
      if (url.pathname === '/api/jobs/search' && failNext) {
        failNext = false;
        await route.fulfill({ status: 503, json: { detail: 'Controlled empty recovery read failure' } });
      } else await route.fulfill({ response });
    });
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true }), scale);
    const empty = page.getByRole('status', { name: 'Empty job results', exact: true });
    const input = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
    const ready = async count => {
      await expect(input).not.toHaveAttribute('readonly', '');
      await expect(page.locator('.job-card')).toHaveCount(count);
      await expect(page.getByRole('status', { name: 'Refreshing filter counts' })).toHaveCount(0);
    };
    await page.goto('/#jobs'); await expect(empty).toContainText('No saved jobs are available'); await ready(0);
    const geometry = await empty.evaluate(panel => {
      const main = document.querySelector('#main-content');
      return { mainWidth: main.clientWidth, mainScroll: main.scrollWidth,
        panelWidth: panel.clientWidth, panelScroll: panel.scrollWidth,
        actions: [...panel.querySelectorAll('a')].map(action => ({ height: action.getBoundingClientRect().height, font: parseFloat(getComputedStyle(action).fontSize) })) };
    });
    expect(geometry.mainScroll).toBeLessThanOrEqual(geometry.mainWidth + 1);
    expect(geometry.panelScroll).toBeLessThanOrEqual(geometry.panelWidth + 1);
    expect(geometry.actions.every(action => action.height >= 44 && action.font === 14 * scale)).toBe(true);
    await empty.scrollIntoViewIfNeeded(); await page.screenshot({ path: `/tmp/browser-empty-oct9s-${info.project.name}-${width}.png` });
    await empty.getByRole('link', { name: 'Open Scheduler', exact: true }).focus(); await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#scheduler$/); await expect(page.getByRole('heading', { name: 'Scheduler', exact: true })).toBeVisible();
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Job Browser', exact: true }).click();
    await expect(empty).toContainText('No saved jobs are available'); await ready(0);
    expect((await state()).snapshot).toEqual(before.snapshot);
    await empty.getByRole('link', { name: 'Add a Manual Job', exact: true }).focus(); await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#add-job$/);
    const title = `Empty recovery ${info.project.name} ${width}`;
    await page.getByLabel('Job Title').fill(title);
    page.once('dialog', dialog => dialog.dismiss());
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Job Browser', exact: true }).click();
    await expect(page).toHaveURL(/#add-job$/); await expect(page.getByLabel('Job Title')).toHaveValue(title);
    expect((await state()).manual_requests).toEqual([]);
    await page.getByLabel('New Company', { exact: true }).check();
    await page.getByLabel('Company Name').fill('Empty Recovery Company');
    await page.getByLabel('Description', { exact: true }).fill('Build Python APIs. 中文職位描述.');
    const createdResponse = page.waitForResponse(response => response.url().endsWith('/api/jobs/manual') && response.request().method() === 'POST');
    await page.getByRole('main').getByRole('button', { name: 'Add Job', exact: true }).click();
    const created = await (await createdResponse).json();
    expect(created.ai_enriched_at).toBeNull();
    await expect(page.getByRole('status')).toContainText('was added successfully');
    await page.getByRole('link', { name: 'Browse jobs', exact: true }).click(); await ready(1);
    await expect(empty).toHaveCount(0);
    const afterCreate = await state(); expect(afterCreate.snapshot.jobs).toHaveLength(1);
    expect(afterCreate.manual_requests).toHaveLength(1);
    const opener = page.getByRole('button', { name: `View ${title} at Empty Recovery Company`, exact: true });
    await opener.focus(); await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toContainText('Origin: Manual Entry');
    await page.getByRole('button', { name: 'Close job details', exact: true }).click(); await expect(opener).toBeFocused();
    await input.fill('ZZZNoMatchingPosting'); failNext = true;
    await page.getByRole('button', { name: 'New search', exact: true }).click();
    await expect(page.getByRole('alert', { name: 'Job results read', exact: true })).toBeVisible();
    await expect(page.locator('.job-card')).toHaveCount(1); await expect(empty).toHaveCount(0);
    await page.getByRole('button', { name: 'Retry job results', exact: true }).focus(); await page.keyboard.press('Enter');
    await ready(0); await expect(empty).toContainText('No jobs match the applied search.');
    await expect(empty.getByRole('link', { name: 'Add a Manual Job' })).toHaveCount(0);
    const applied = await page.evaluate(() => sessionStorage.getItem('job-browser-applied-scope:v1'));
    const count = reads.filter(read => read.path === '/api/jobs/search').length;
    await input.fill('Python');
    await empty.getByRole('button', { name: 'Edit search draft', exact: true }).focus(); await page.keyboard.press('Enter');
    await expect(input).toBeFocused(); await expect(input).toHaveValue('Python');
    expect(reads.filter(read => read.path === '/api/jobs/search')).toHaveLength(count);
    expect(await page.evaluate(() => sessionStorage.getItem('job-browser-applied-scope:v1'))).toBe(applied);
    await page.getByRole('button', { name: 'New search', exact: true }).click(); await ready(1);
    const download = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export 1 results', exact: true }).click();
    const csv = await readFile(await (await download).path(), 'utf8');
    expect(csv).toContain(created.job_id); expect(csv).toContain(title); expect(csv).toContain('中文職位描述');
    expect(csv.trim().split('\n')).toHaveLength(2);
    expect((await state()).snapshot).toEqual(afterCreate.snapshot);
    expect((await state()).manual_requests).toEqual(afterCreate.manual_requests);
    expect(commands).toEqual([]); expect(errors).toEqual([]);
    console.log(JSON.stringify({ width, scale, geometry, savedJobs: afterCreate.snapshot.jobs.length, manualCommands: afterCreate.manual_requests.length }));
  });
}
