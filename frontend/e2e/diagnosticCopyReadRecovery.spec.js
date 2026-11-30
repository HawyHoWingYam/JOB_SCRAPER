import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import { installClipboard, fault, settle, releaseAll } from './diagnosticClipboard.js';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const api = process.env.DIAGNOSTIC_COPY_API;
const artifacts = process.env.DIAGNOSTIC_COPY_EVIDENCE_DIR;
const layouts = [[1366, 1], [1366, 2], [760, 1], [760, 2], [320, 1], [320, 2], [320, 2, true]];
const selected = 'owned-paged-run';

for (const [width, scale, forced = false] of layouts) for (const owner of ['history', 'run', 'items']) {
  test(`Diagnostic copy read recovery ${owner} ${width}px ${scale * 100}%${forced ? ' forced' : ''}`, async ({ page, context, request, routes }, info) => {
    if (!api || !artifacts) throw Error('Use the owned diagnostic-copy production API');
    await mkdir(artifacts, { recursive: true });
    const get = async endpoint => {
      const response = await request.get(api + endpoint); expect(response.status()).toBe(200); return response.json();
    };
    const before = await get('/api/test/diagnostic-copy-state'); expect(Object.keys(before)).toHaveLength(44);
    const browser = await installClipboard(page, context, 'hold', scale);
    await page.setViewportSize({ width, height: 900 });
    if (forced) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    const calls = [], errors = [], states = [];
    let failure = false;
    const diagnostic = `owned-${owner}-diagnostic/opaque+ID-2026-10-11`;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const req = route.request(), url = new URL(req.url()), endpoint = url.pathname + url.search;
      calls.push({ endpoint, method: req.method() });
      if (req.method() !== 'GET') throw Error('Diagnostic recovery must not issue a command');
      const response = await route.fetch({ url: api + endpoint, maxRetries: 0 }); expect(response.status()).toBe(200);
      const isOwner = owner === 'history' ? url.pathname === '/api/ai/runs' && url.searchParams.get('limit') === '20'
        : owner === 'run' ? url.pathname === `/api/ai/runs/${selected}`
          : url.pathname === `/api/ai/runs/${selected}/items`;
      if (failure && isOwner) await route.fulfill({ status: 503, headers: { 'x-request-id': diagnostic },
        json: { detail: `Controlled ${owner} diagnostic delivery failure` } });
      else await route.fulfill({ response });
    });
    await page.goto(`/#ai?run=${selected}`);
    const history = page.getByRole('region', { name: 'Run history and inspection' });
    const inspection = page.getByRole('region', { name: `Inspect run ${selected}` });
    const rows = inspection.locator('.ai-history-items li');
    await expect(rows).toHaveCount(50);
    const originals = await rows.locator('strong').allTextContents();
    failure = true; await history.getByRole('button', { name: 'Refresh history', exact: true }).click();
    const alert = history.getByRole('alert').filter({ hasText: `Controlled ${owner} diagnostic delivery failure` });
    await expect(alert).toContainText(diagnostic); await expect(rows).toHaveCount(50);
    const copy = alert.getByRole('button', { name: 'Copy diagnostic ID', exact: true });
    const status = alert.getByRole('status', { name: `Diagnostic ID copy ${diagnostic}` });
    const prior = calls.length;
    const capture = async label => {
      await copy.scrollIntoViewIfNeeded();
      const geometry = await alert.evaluate(element => {
        const root = element.querySelector('.request-diagnostic'), code = root.querySelector('code');
        const button = root.querySelector('button'), box = button.getBoundingClientRect();
        const status = root.querySelector('[role="status"]');
        return { main: [document.querySelector('main').clientWidth, document.querySelector('main').scrollWidth],
          alert: [element.clientWidth, element.scrollWidth], font: getComputedStyle(root).fontSize,
          codeFont: getComputedStyle(code).fontSize, userSelect: getComputedStyle(code).userSelect,
          button: { width: box.width, height: box.height }, status: status?.textContent,
          statusColor: status && getComputedStyle(status).color, state: status?.dataset.copyState };
      });
      states.push({ label, geometry });
      await page.screenshot({ path: path.join(artifacts, `${info.project.name}-${owner}-${width}-${scale}${forced ? '-forced' : ''}-${label}.png`) });
      expect(geometry.main[1]).toBeLessThanOrEqual(geometry.main[0] + 1);
      expect(geometry.alert[1]).toBeLessThanOrEqual(geometry.alert[0] + 1);
      expect(geometry.font).toBe(`${14 * scale}px`); expect(geometry.codeFont).toBe(`${14 * scale}px`);
      expect(geometry.userSelect).toBe('all'); expect(geometry.button.width).toBeGreaterThanOrEqual(44);
      expect(geometry.button.height).toBeGreaterThanOrEqual(44); return geometry;
    };
    try {
      await copy.focus(); await page.keyboard.press('Enter');
      await expect(copy).toHaveAttribute('aria-busy', 'true'); await expect(status).toContainText('Copying');
      await page.keyboard.press('Enter'); await page.keyboard.press('Space');
      await copy.evaluate(button => { button.click(); button.click(); });
      expect(await page.evaluate(() => window.__diagnosticCopy.calls)).toEqual([diagnostic]);
      await capture('pending'); const later = inspection.getByLabel('Item outcome'); await later.focus();
      await settle(page, 0, 'reject'); await expect(alert.getByText('Copy unavailable', { exact: true })).toBeVisible();
      await expect(later).toBeFocused(); await expect(status).toContainText('Select and copy the diagnostic ID shown above.');
      const failed = await capture('failed'); expect(failed.state).toBe('failed');
      await fault(page, 'success'); await copy.focus(); await page.keyboard.press('Enter');
      await expect(alert.getByText('Copied', { exact: true })).toBeVisible();
      expect(await page.evaluate(() => window.__diagnosticCopy.read())).toBe(diagnostic);
      expect(calls).toHaveLength(prior); await expect(copy).toBeFocused();
      const copied = await capture('copied'); if (!forced) expect(copied.statusColor).not.toBe(failed.statusColor);
      failure = false;
      const retryName = owner === 'history' ? 'Refresh history' : owner === 'run' ? 'Retry run details' : 'Retry run items';
      const retry = history.getByRole('button', { name: retryName, exact: true }); await retry.focus(); await page.keyboard.press('Enter');
      await expect(alert).toHaveCount(0); await expect(rows).toHaveCount(50);
      expect(await rows.locator('strong').allTextContents()).toEqual(originals);
      const retryCommand = inspection.getByRole('button', { name: 'Retry this run’s failed jobs (120)' });
      await expect(retryCommand).toBeEnabled();
      await inspection.getByRole('link', { name: 'Close run details', exact: true }).click();
      await history.getByRole('link', { name: selected, exact: true }).click();
      await expect(inspection.getByRole('heading', { name: `Run details: ${selected}` })).toBeFocused();
      await page.reload(); await expect(rows).toHaveCount(50); await expect(history.getByRole('alert')).toHaveCount(0);
      expect(errors).toEqual([]); expect(calls.every(call => call.method === 'GET')).toBe(true);
      const after = await get('/api/test/diagnostic-copy-state'); expect(after).toEqual(before);
      await writeFile(path.join(artifacts, `${info.project.name}-${owner}-${width}-${scale}${forced ? '-forced' : ''}-read-result.json`),
        JSON.stringify({ browser, owner, width, scale, forced, calls, errors, states, before, after }, null, 2));
    } finally { await releaseAll(page); }
  });
}
