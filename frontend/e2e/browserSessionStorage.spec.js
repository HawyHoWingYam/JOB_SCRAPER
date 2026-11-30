import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { test } from './routeLifecycle';

const api = process.env.BROWSER_SESSION_API;
const failures = ['setItem', 'removeItem', 'getItem', 'getter'];

for (const failure of failures) {
  for (const { width, scale } of [{ width: 1366, scale: 1 }, { width: 320, scale: 2 }]) {
    test(`actual search and CSV survive session ${failure} at ${width}px ${scale * 100}%`, async ({ page, routes }) => {
      test.skip(!api, 'Requires explicit owned job_detail_evidence_smoke_api.py');
      expect((await (await page.request.get(`${api}/health`)).json()).service).toBe('job-detail-evidence-smoke-api');
      const state = async () => {
        const response = await page.request.get(`${api}/api/test/evidence-state`);
        expect(response.ok()).toBeTruthy();
        return response.json();
      };
      const before = await state();
      const reads = [], commands = [], errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
        const request = route.request(), url = new URL(request.url());
        if (request.method() !== 'GET' && !['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(url.pathname)) {
          commands.push(url.pathname);
          await route.abort();
          return;
        }
        const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
        expect(response.status()).toBe(200);
        reads.push({ path: url.pathname, body: request.postData() ? request.postDataJSON() : null,
          result: url.pathname === '/api/jobs/search' ? await response.json() : null });
        await route.fulfill({ response });
      });
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(({ failure, scale }) => {
        document.addEventListener('DOMContentLoaded', () => {
          document.documentElement.style.fontSize = `${scale * 100}%`;
        }, { once: true });
        window.__sessionFailures = 0;
        const storage = window.sessionStorage;
        if (failure === 'getter') {
          Object.defineProperty(window, 'sessionStorage', { get() {
            window.__sessionFailures += 1;
            throw new DOMException('Unavailable', 'InvalidStateError');
          } });
        } else {
          const original = Storage.prototype[failure];
          Storage.prototype[failure] = function (...args) {
            if (this === storage && args[0] === 'job-browser-applied-scope:v1') {
              window.__sessionFailures += 1;
              throw new DOMException('Session unavailable', failure === 'setItem' ? 'QuotaExceededError' : 'InvalidStateError');
            }
            return original.apply(this, args);
          };
        }
      }, { failure, scale });
      const input = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
      const searches = () => reads.filter(read => read.path === '/api/jobs/search');
      const facets = () => reads.filter(read => read.path === '/api/jobs/search/facets');
      const ready = async count => {
        await expect(input).not.toHaveAttribute('readonly', '');
        await expect(page.locator('.job-card')).toHaveCount(count);
        await expect(page.getByRole('alert', { name: 'Job results read', exact: true })).toHaveCount(0);
        await expect(page.getByRole('status', { name: 'Refreshing filter counts' })).toHaveCount(0);
      };
      const submit = async (query, name, count) => {
        await input.fill(query);
        await page.getByRole('button', { name, exact: true }).focus();
        await page.keyboard.press('Enter');
        await ready(count);
        await expect(input).toHaveValue('');
      };
      await page.goto('/#jobs');
      await ready(5);
      const initialSearches = searches().length;
      const initialFacets = facets().length;
      await submit('Evidence', 'New search', 3);
      await submit('Python', 'Narrow current results', 1);
      await page.getByRole('group', { name: 'Layer 1', exact: true }).getByRole('button', { name: 'Edit layer' }).click();
      await submit('posting', 'Apply layer changes', 1);
      await expect(input).toBeFocused();
      expect(searches().at(-1).body.scope.layers.map(layer => [layer.client_id, layer.text_expression])).toEqual([
        ['root', 'posting'], ['refine-1', 'Python'],
      ]);
      await expect(page.getByRole('status', { name: 'Search draft' })).not.toContainText('Editing');
      await input.fill('Unapplied different query');
      const applied = searches().at(-1).result.applied_scope;
      const downloadPromise = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export 1 results', exact: true }).click();
      const csv = await readFile(await (await downloadPromise).path(), 'utf8');
      expect(csv).toMatch(/^job_id,original_job_url,title,/);
      expect(csv.trim().split('\n')).toHaveLength(2);
      expect(csv).toContain('evidence-stale,https://hk.jobsdb.com/job/evidence-stale,Evidence Stale Role,');
      expect(csv).not.toContain('evidence-current,');
      expect(csv).not.toContain('evidence-peer,');
      expect(reads.find(read => read.path === '/api/jobs/search/export').body.scope).toEqual(applied);
      await expect(input).toHaveValue('Unapplied different query');
      await page.getByRole('button', { name: 'View Evidence Stale Role at Evidence Company', exact: true }).click();
      await expect(page.getByRole('dialog').getByRole('heading', { name: 'Evidence Stale Role', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Close job details' }).click();
      await expect(page.getByRole('button', { name: 'View Evidence Stale Role at Evidence Company', exact: true })).toBeFocused();
      await expect(input).toHaveValue('Unapplied different query');
      await page.getByRole('group', { name: 'Layer 2', exact: true }).getByRole('button', { name: 'Remove layer' }).click();
      await ready(1);
      await page.getByRole('button', { name: 'Clear all layers' }).click();
      await ready(5);
      await expect(input).toHaveValue('');
      expect(searches()).toHaveLength(initialSearches + 5);
      expect(facets()).toHaveLength(initialFacets + 5);
      expect(searches().at(-1).body.scope).toEqual({ layers: [] });
      const toggle = page.getByRole('button', { name: 'Filters', exact: true });
      if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
      await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('manual');
      await page.getByRole('button', { name: 'New search', exact: true }).click();
      await ready(1);
      await expect(page).toHaveURL(/#jobs\?source_site=manual$/);
      const storageFailuresBeforeReload = await page.evaluate(() => window.__sessionFailures);
      expect(storageFailuresBeforeReload).toBeGreaterThan(0);
      await page.reload();
      await ready(1);
      await expect(page.getByRole('article', { name: 'Evidence Manual Job at Manual Evidence Company', exact: true })).toBeVisible();
      expect(searches().at(-1).body.scope.layers[0].structured_filters.source_site).toBe('manual');
      // Explicit routes remain authoritative even when persistence failed.
      expect((await state()).snapshot).toEqual(before.snapshot);
      expect((await state()).manual_requests).toEqual(before.manual_requests);
      expect(commands).toEqual([]);
      expect(errors).toEqual([]);
      // Explicit routes skip stored-scope reads and do not remove a nonempty scope.
      if (['setItem', 'getter'].includes(failure)) {
        expect(await page.evaluate(() => window.__sessionFailures)).toBeGreaterThan(0);
      }
      const geometry = await page.locator('#main-content').evaluate(main => ({ width: main.clientWidth, scroll: main.scrollWidth }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
      console.log(JSON.stringify({ failure, width, scale, storageFailuresBeforeReload,
        searches: searches().length, facets: facets().length, geometry }));
    });
  }
}
