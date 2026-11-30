import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';

const api = process.env.AI_HISTORY_DIAGNOSTIC_API;
const itemPath = runId => `/api/ai/runs/${runId}/items?status=failed`;
const historyPath = '/api/ai/runs?limit=20&include_job_ids=false&include_excluded_job_ids=false';

for (const [width, scale] of [[1366, 1], [1366, 2], [760, 1], [760, 2], [320, 1], [320, 2]]) {
  test(`history read diagnostics preserve native recovery at ${width}px ${scale * 100}%`, async ({ page, request, routes }) => {
    test.skip(!api, 'Requires an explicit public read-only AI API corpus');
    const historyResponse = await request.get(`${api}/api/ai/runs?limit=20`);
    expect(historyResponse.ok()).toBeTruthy();
    const originalHistory = await historyResponse.json();
    const run = originalHistory.runs.find(value => value.failed_items > 50
      && !['waiting', 'pending', 'running', 'stopping'].includes(value.status));
    expect(run).toBeTruthy();
    const originalRun = await (await request.get(`${api}/api/ai/runs/${run.id}`)).json();
    const originalItems = await (await request.get(`${api}${itemPath(run.id)}`)).json();
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(size => {
      window.diagnosticCopies = [];
      window.rejectDiagnosticCopy = false;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async value => {
          if (window.rejectDiagnosticCopy) throw new Error('Controlled clipboard unavailable');
          window.diagnosticCopies.push(value);
        },
      } });
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = `${size * 100}%`;
      }, { once: true });
    }, scale);
    const calls = [], commands = [], failures = {}, styles = [];
    page.on('request', req => { if (req.url().includes('JobBrowser.css')) styles.push(req.url()); });
    await routes.route(/https?:\/\/[^/]+\/api\//, async route => {
      const req = route.request(), url = new URL(req.url());
      const path = url.pathname + url.search;
      const method = req.method();
      if (method === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: {
          'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-allow-headers': 'Content-Type, X-Request-ID',
        } });
        return;
      }
      calls.push({ path, method });
      if (method !== 'GET' && !(method === 'POST' && url.pathname === '/api/ai/pending/preview')) {
        commands.push({ path, method });
        await route.fulfill({ status: 405, json: { detail: 'Read-only verification' } });
        return;
      }
      const response = await route.fetch({ url: `${api}${path}`, maxRetries: 0 });
      const owner = path === historyPath ? 'history'
        : path === `/api/ai/runs/${run.id}?include_job_ids=false&include_excluded_job_ids=false` ? 'run'
          : url.pathname === `/api/ai/runs/${run.id}/items` ? 'items' : null;
      if (owner && failures[owner]) {
        expect(response.ok()).toBeTruthy();
        await route.fulfill({ status: 503, headers: {
          ...response.headers(), 'x-request-id': failures[owner],
          'access-control-expose-headers': 'X-Request-ID',
        }, json: { detail: `Controlled ${owner} read delivery failure` } });
      } else await route.fulfill({ response });
    });
    await page.goto(`/#ai?run=${run.id}`);
    const history = page.getByRole('region', { name: 'Run history and inspection' });
    const inspection = page.getByRole('region', { name: `Inspect run ${run.id}` });
    const rows = inspection.locator('.ai-history-items li');
    await expect(rows).toHaveCount(50);
    await inspection.getByRole('button', { name: 'Next items' }).click();
    await expect(inspection.getByText(/^Page 2 of \d+$/)).toBeVisible();
    const shownRows = await rows.locator('strong').allTextContents();
    const selectedHash = await page.evaluate(() => location.hash);
    const retryCommand = inspection.getByRole('button', { name: /Retry this run’s failed jobs/ });
    const commandState = async () => ({
      count: await retryCommand.count(),
      disabled: await retryCommand.count() ? await retryCommand.isDisabled() : null,
    });
    const originalCommandState = await commandState();
    for (const owner of ['history', 'run', 'items']) {
      const diagnostic = `ai-${owner}-read-${run.id}-failure-correlation-2026-10-09`;
      failures[owner] = diagnostic;
      await history.getByRole('button', { name: 'Refresh history', exact: true }).click();
      const alert = (owner === 'history' ? history : inspection).getByRole('alert')
        .filter({ hasText: `Controlled ${owner} read delivery failure` });
      await expect(history.getByRole('alert')).toHaveCount(1);
      await expect(inspection.getByRole('alert')).toHaveCount(owner === 'history' ? 0 : 1);
      await expect(alert).toContainText(diagnostic);
      await expect(rows).toHaveCount(50);
      expect(await rows.locator('strong').allTextContents()).toEqual(shownRows);
      await expect(inspection.getByText(/^Page 2 of \d+$/)).toBeVisible();
      if (owner === 'run') {
        if (['failed', 'completed_with_failures'].includes(run.status) && run.failed_items > 0) {
          await expect(retryCommand).toBeDisabled();
        } else await expect(retryCommand).toHaveCount(0);
      } else await expect.poll(commandState).toEqual(originalCommandState);
      const copy = alert.getByRole('button', { name: 'Copy diagnostic ID' });
      await copy.scrollIntoViewIfNeeded();
      const bounds = await alert.evaluate(element => {
        const code = element.querySelector('code'), button = element.querySelector('button');
        const box = element.getBoundingClientRect(), copyBox = button.getBoundingClientRect();
        const range = document.createRange(); range.selectNodeContents(code);
        return { display: getComputedStyle(element.querySelector('.request-diagnostic')).display,
          userSelect: getComputedStyle(code).userSelect, width: copyBox.width, height: copyBox.height,
          overflow: [...range.getClientRects(), copyBox].filter(rect => rect.width && (
            rect.left < box.left - 1 || rect.right > box.right + 1
            || rect.top < box.top - 1 || rect.bottom > box.bottom + 1)).length,
          mainClient: document.querySelector('main').clientWidth, mainScroll: document.querySelector('main').scrollWidth };
      });
      expect(bounds.display).toBe('inline-flex'); expect(bounds.userSelect).toBe('all');
      expect(bounds.width).toBeGreaterThanOrEqual(44); expect(bounds.height).toBeGreaterThanOrEqual(44);
      expect(bounds.overflow).toBe(0); expect(bounds.mainScroll).toBeLessThanOrEqual(bounds.mainClient + 1);
      const readsBeforeCopy = calls.length;
      if (owner === 'history') {
        await page.evaluate(() => { window.rejectDiagnosticCopy = true; });
        await copy.focus(); await page.keyboard.press('Enter');
        await expect(alert.getByText('Copy unavailable')).toBeVisible();
        await expect(alert).toContainText(diagnostic);
        await page.evaluate(() => { window.rejectDiagnosticCopy = false; });
      }
      await copy.focus(); await page.keyboard.press('Enter');
      await expect(alert.getByText('Copied', { exact: true })).toBeVisible();
      expect(await page.evaluate(() => window.diagnosticCopies.at(-1))).toBe(diagnostic);
      expect(calls).toHaveLength(readsBeforeCopy);
      const historyReads = calls.filter(value => value.path === historyPath).length;
      const nonItemReads = calls.filter(value => !value.path.includes('/items')).length;
      delete failures[owner];
      const retryName = owner === 'history' ? 'Refresh history' : owner === 'run' ? 'Retry run details' : 'Retry run items';
      const retry = history.getByRole('button', { name: retryName, exact: true });
      await retry.focus(); await page.keyboard.press('Enter');
      await expect(alert).toHaveCount(0);
      await expect(rows).toHaveCount(50);
      await expect(history.getByRole('button', { name: 'Refresh history', exact: true })).toBeEnabled();
      await expect.poll(commandState).toEqual(originalCommandState);
      if (owner !== 'history') expect(calls.filter(value => value.path === historyPath)).toHaveLength(historyReads);
      if (owner === 'items') expect(calls.filter(value => !value.path.includes('/items'))).toHaveLength(nonItemReads);
      expect(await rows.locator('strong').allTextContents()).toEqual(shownRows);
      expect(await page.evaluate(() => location.hash)).toBe(selectedHash);
    }
    expect(styles).toEqual([]); // No Job Browser visit; computed diagnostic styles are checked above.
    expect(commands).toEqual([]);
    const afterRun = await (await request.get(`${api}/api/ai/runs/${run.id}`)).json();
    const afterItems = await (await request.get(`${api}${itemPath(run.id)}`)).json();
    expect(afterRun).toEqual(originalRun); expect(afterItems).toEqual(originalItems);
    console.log(JSON.stringify({ width, scale, runId: run.id, status: run.status,
      failedItems: originalItems.items.length, diagnosticOwners: ['history', 'run', 'items'], commands }));
  });
}
