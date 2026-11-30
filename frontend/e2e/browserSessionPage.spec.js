import { expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { test } from './routeLifecycle';

const api = process.env.BROWSER_PAGE_API;
const research = process.env.BROWSER_PAGE_RESEARCH;
const key = 'job-browser-applied-scope:v1';

for (const width of [1366, 320]) for (const scale of [1, 2]) {
  for (const mode of ['lexical', 'semantic', 'hybrid']) {
    test(`Accepted ${mode} page survives return and reload at ${width}/${scale * 100}%`, async ({ page, routes }, info) => {
      test.skip(!api, 'Requires an owned PG public API with controlled query vectors');
      const state = async () => {
        const response = await page.request.get(`${api}/api/test/page-state`);
        expect(response.status()).toBe(200); return response.json();
      };
      const before = await state();
      const reads = [], commands = [], errors = [];
      let failReads = false;
      page.on('pageerror', error => errors.push(error.message));
      await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
        const request = route.request(), url = new URL(request.url());
        if (request.method() !== 'GET' && !['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(url.pathname)) {
          commands.push(url.pathname); await route.abort(); return;
        }
        const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
        expect(response.status()).toBe(200);
        const exported = url.pathname === '/api/jobs/search/export';
        reads.push({ path: url.pathname, body: request.postData() ? request.postDataJSON() : null,
          data: exported ? await response.text() : await response.json(),
          count: response.headers()['x-export-row-count'] || null });
        if (url.pathname === '/api/jobs/search' && failReads) {
          await route.fulfill({ status: 503, json: { detail: 'Controlled accepted-page delivery failure' } });
        } else await route.fulfill({ response });
      });
      await page.setViewportSize({ width, height: 900 });
      if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
      await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = `${scale * 100}%`;
      }, { once: true }), scale);
      const input = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
      const selector = page.getByRole('combobox', { name: 'Search mode', exact: true });
      const searches = () => reads.filter(read => read.path === '/api/jobs/search');
      const saved = () => page.evaluate(key => JSON.parse(sessionStorage.getItem(key)), key);
      const ready = async count => {
        await expect(input).not.toHaveAttribute('readonly', '');
        await expect(page.locator('.job-card')).toHaveCount(count);
        await expect(page.getByRole('status', { name: 'Refreshing filter counts' })).toHaveCount(0);
        await expect(page.getByRole('alert', { name: 'Job results read' })).toHaveCount(0);
      };
      const exported = async count => {
        const download = page.waitForEvent('download');
        await page.getByRole('button', { name: `Export ${count} results`, exact: true }).click();
        const file = await download;
        expect(file.suggestedFilename()).toMatch(/\.csv$/);
        const csv = await readFile(await file.path(), 'utf8');
        const receipt = reads.filter(read => read.path === '/api/jobs/search/export').at(-1);
        expect(csv).toBe(receipt.data); expect(receipt.count).toBe(String(count));
        expect(csv.match(/^page-review-\d{5},/gm)).toHaveLength(count);
        expect(csv).toContain('平台 Engineer'); expect(csv).toContain('""quoted""');
        return receipt;
      };
      await page.goto('/#jobs'); await ready(24);
      await expect(selector.locator(`option[value="${mode}"]`)).toBeEnabled();
      await selector.selectOption(mode); await input.fill('PageReview');
      await page.getByRole('button', { name: 'New search', exact: true }).click(); await ready(24);
      const next = page.getByRole('button', { name: 'Next', exact: true });
      await next.focus(); await page.keyboard.press('Enter'); await ready(24);
      await expect.poll(async () => (await saved()).page).toBe(2);
      const accepted = searches().at(-1).data;
      const ids = accepted.jobs.map(job => job.id);
      expect(searches().at(-1).body).toMatchObject({ page: 2, retrieval_mode: mode });
      const csv = await exported(55);
      expect(csv.body).toMatchObject({ scope: accepted.applied_scope, retrieval_mode: mode });
      await input.fill('Unapplied Rust'); await selector.selectOption(mode === 'lexical' ? 'hybrid' : 'lexical');
      const navigation = page.getByRole('navigation', { name: 'Main navigation' });
      await navigation.getByRole('button', { name: 'Companies', exact: true }).click();
      await page.getByRole('heading', { name: 'Companies', exact: true }).waitFor();
      await navigation.getByRole('button', { name: 'Job Browser', exact: true }).click(); await ready(24);
      expect(searches().at(-1).body).toMatchObject({ page: 2, retrieval_mode: mode });
      expect(searches().at(-1).data.jobs.map(job => job.id)).toEqual(ids);
      await page.reload(); await ready(24);
      expect(searches().at(-1).body).toMatchObject({ page: 2, retrieval_mode: mode });
      expect(searches().at(-1).data.applied_scope).toEqual(accepted.applied_scope);
      const opener = page.getByRole('button', { name: /^View Page review/ }).first();
      await opener.focus(); await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.getByRole('button', { name: 'Close job details', exact: true }).click();
      await expect(opener).toBeFocused(); expect((await saved()).page).toBe(2);
      failReads = true; await page.reload();
      await expect(page.getByRole('alert', { name: 'Job results read' })).toContainText('Controlled accepted-page delivery failure');
      expect((await saved()).page).toBe(2);
      await input.fill('Later unapplied review'); failReads = false;
      await page.getByRole('button', { name: 'Retry job results', exact: true }).click(); await ready(24);
      expect(searches().at(-1).body).toMatchObject({ page: 2, retrieval_mode: mode });
      await expect(input).toHaveValue('Later unapplied review');
      const retryCsv = await exported(55); expect(retryCsv.data).toBe(csv.data);
      await page.evaluate(key => {
        const value = JSON.parse(sessionStorage.getItem(key)); value.page = 4;
        sessionStorage.setItem(key, JSON.stringify(value));
      }, key);
      const prior = searches().length;
      await page.reload(); await ready(7);
      const correctedPages = searches().slice(prior).map(read => read.body.page);
      // Development StrictMode can start an aborted initial read as well as its
      // replacement. Require one correction, without hiding either real read.
      expect(correctedPages.at(-1)).toBe(3);
      expect(correctedPages.slice(0, -1)).toEqual(Array(correctedPages.length - 1).fill(4));
      expect(correctedPages.length).toBeGreaterThanOrEqual(2);
      expect(correctedPages.length).toBeLessThanOrEqual(info.project.name === 'development' ? 3 : 2);
      expect((await saved()).page).toBe(3);
      await page.goto('/#jobs?source_site=jobsdb'); await ready(19);
      expect(searches().at(-1).body).toMatchObject({ page: 1, retrieval_mode: 'lexical' });
      expect(searches().at(-1).data.applied_scope.layers[0].structured_filters.source_site).toBe('jobsdb');
      await exported(19);
      await input.fill('UnmatchedPageReviewToken');
      await page.getByRole('button', { name: 'New search', exact: true }).click(); await ready(0);
      expect(searches().at(-1).data.total).toBe(0); expect((await saved()).page).toBe(1);
      await input.fill('PageReview');
      await page.getByRole('button', { name: 'New search', exact: true }).click(); await ready(24);
      const bad = JSON.stringify({ version: 1, scope: { layers: [null] }, page: 4 });
      failReads = true;
      await page.evaluate(({ key, bad }) => {
        sessionStorage.setItem(key, bad); window.location.hash = '#jobs?return=1';
      }, { key, bad });
      await expect(page.getByRole('alert', { name: 'Job results read' })).toContainText('Controlled accepted-page delivery failure');
      await expect(page.getByRole('alert', { name: 'Saved search restoration' })).toBeVisible();
      failReads = false;
      await page.getByRole('button', { name: 'Next', exact: true }).click(); await ready(24);
      expect(searches().at(-1).body.page).toBe(2);
      expect(searches().at(-1).body.scope.layers[0].text_expression).toBe('PageReview');
      expect(await page.evaluate(key => sessionStorage.getItem(key), key)).toBe(bad);
      await expect(page.getByRole('alert', { name: 'Saved search restoration' })).toBeVisible();
      await input.fill('PageReview');
      await page.getByRole('button', { name: 'New search', exact: true }).click(); await ready(24);
      expect((await saved()).page).toBe(1);
      await expect(page.getByRole('alert', { name: 'Saved search restoration' })).toHaveCount(0);
      const after = await state(); expect(after).toEqual(before);
      expect(commands).toEqual([]); expect(errors).toEqual([]);
      const geometry = await page.locator('#main-content').evaluate(main => ({ width: main.clientWidth, scroll: main.scrollWidth }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
      if (research) {
        await mkdir(research, { recursive: true });
        await writeFile(`${research}/native-${info.project.name}-${mode}-${width}-${scale}.json`, JSON.stringify({
          width, scale, mode, publicSearches: searches().map(read => ({ page: read.body.page, total: read.data.total,
            retrieval_mode: read.body.retrieval_mode })), tables: Object.keys(before).length, geometry,
          noCommands: true, noPageErrors: true, unchangedTables: true,
          queryEncoding: 'Controlled constant fixture; actual PostgreSQL/retrieval routes',
        }, null, 2));
      }
    });
  }
}
