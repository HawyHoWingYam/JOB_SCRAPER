import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import { mkdir, writeFile } from 'node:fs/promises';

const api = process.env.AI_OVERVIEW_SNAPSHOT_API;
const evidence = process.env.AI_OVERVIEW_SNAPSHOT_EVIDENCE;
const number = value => value.toLocaleString('en-US');

for (const [width, scale] of [[1366, 1], [1366, 2], [760, 1], [760, 2], [320, 1], [320, 2]]) {
  for (const surface of ['dashboard', 'ai']) {
    test(`actual snapshot overview survives retry refresh reload on ${surface} at ${width}px ${scale * 100}%`, async ({ page, request, routes }, testInfo) => {
      test.skip(!api, 'Requires explicitly owned PostgreSQL overview API.');
      const beforeResponse = await request.get(`${api}/api/test/overview-state`);
      expect(beforeResponse.status()).toBe(200);
      const before = await beforeResponse.json();
      expect(Object.keys(before)).toHaveLength(44);
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(value => document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = `${value * 100}%`;
      }, { once: true }), scale);
      let mode = 'failure', release, gate;
      const commands = [], calls = [], errors = [], delivered = [];
      page.on('pageerror', error => errors.push(error.message));
      await routes.route(/^https?:\/\/[^/]+\/api\//, async (route, req) => {
        const url = new URL(req.url()), path = url.pathname + url.search;
        calls.push({ path, method: req.method(), mode });
        if (req.method() !== 'GET' && !(req.method() === 'POST' && url.pathname === '/api/ai/pending/preview')) {
          commands.push(path); await route.fulfill({ status: 405, json: { detail: 'Read-only overview check' } }); return;
        }
        const delivery = mode;
        const response = await route.fetch({ url: `${api}${path}`, maxRetries: 0 });
        expect(response.status()).toBe(200);
        if (url.pathname === '/api/ai/overview') {
          delivered.push({ path, delivery, payload: await response.json() });
          if (delivery === 'held-failure') await gate;
          if (delivery.includes('failure')) {
            await route.fulfill({ status: 503, json: { detail: 'Controlled overview delivery failure' } }); return;
          }
        }
        await route.fulfill({ response });
      });
      const status = surface === 'dashboard'
        ? page.getByRole('list', { name: 'Dashboard data status' }).locator('li').filter({ hasText: 'AI run telemetry' })
        : page.getByLabel('AI overview read status', { exact: true });
      const retry = page.getByRole('button', { name: surface === 'dashboard' ? 'Retry AI telemetry' : 'Retry AI console', exact: true });
      const refresh = () => page.getByRole('button', { name: surface === 'dashboard' ? 'Refresh' : 'Refresh AI console', exact: true });
      const failed = surface === 'dashboard'
        ? page.getByRole('article', { name: 'Failed AI Jobs', exact: true }).locator('strong')
        : page.getByLabel('AI enrichment summary').getByRole('group', { name: 'Failed jobs', exact: true });
      const phases = [];
      async function record(phase) {
        const bounds = await page.locator('main').evaluate(main => ({
          mainClient: main.clientWidth, mainScroll: main.scrollWidth,
          documentWidth: document.documentElement.scrollWidth, viewport: innerWidth,
        }));
        expect(bounds.mainScroll).toBeLessThanOrEqual(bounds.mainClient + 1);
        expect(bounds.documentWidth).toBeLessThanOrEqual(width);
        phases.push({ phase, bounds, calls: calls.length, status: await status.textContent() });
      }
      try {
        await page.goto(`/#${surface}`);
        await expect(status).toContainText('Unavailable');
        await record('initial-failure');
        mode = 'actual'; await retry.click();
        await expect(status).toContainText('Current');
        const actual = delivered.at(-1).payload;
        expect(actual.failed_jobs).toBe(5000);
        expect(actual.failed_items).toBe(5000);
        expect(actual.active_runs).toBe(0);
        await expect(failed).toContainText(number(actual.failed_jobs));
        if (surface === 'dashboard') {
          await expect(page.getByRole('article', { name: 'Active AI runs' }).locator('strong')).toHaveText(number(actual.active_runs));
          await expect(page.getByRole('article', { name: 'Last completed AI run' })).toContainText(actual.last_completed_run.id);
        } else {
          await expect(page.getByLabel('AI enrichment summary').getByRole('group', { name: 'Pending / eligible' })).toContainText(`${number(actual.pending_jobs)} / ${number(actual.ai_eligible_jobs)}`);
        }
        await record('recovered');
        gate = new Promise(resolve => { release = resolve; }); mode = 'held-failure';
        await refresh().click();
        await expect(status).toContainText('Refreshing');
        await expect(failed).toContainText(number(actual.failed_jobs));
        await record('retained-pending');
        release(); await expect(status).toContainText('Stale');
        await expect(failed).toContainText(number(actual.failed_jobs));
        await record('retained-failure');
        mode = 'actual'; await retry.click(); await expect(status).toContainText('Current');
        expect(delivered.at(-1).payload).toEqual(actual);
        await page.reload(); await expect(status).toContainText('Current');
        await expect(failed).toContainText(number(actual.failed_jobs));
        expect(delivered.at(-1).payload).toEqual(actual);
        await record('reloaded');
        const afterResponse = await request.get(`${api}/api/test/overview-state`);
        expect(afterResponse.status()).toBe(200);
        expect(await afterResponse.json()).toEqual(before);
        expect(commands).toEqual([]); expect(errors).toEqual([]);
        if (evidence) {
          await mkdir(evidence, { recursive: true });
          const stem = `${testInfo.project.name}-${surface}-${width}-${scale}`;
          await writeFile(`${evidence}/${stem}.json`, JSON.stringify({ phases, calls, delivered, before, commands, errors }, null, 2) + '\n');
          if (width === 320 && scale === 2) {
            await page.screenshot({ path: `${evidence}/${stem}.png`, fullPage: true });
            const metrics = surface === 'dashboard'
              ? page.getByRole('region', { name: 'AI run telemetry' })
              : page.getByLabel('AI enrichment summary');
            await metrics.screenshot({ path: `${evidence}/${stem}-metrics.png` });
          }
        }
      } finally { release?.(); }
    });
  }
}
