import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const api = process.env.SCHEDULER_DIAGNOSTIC_API;
const evidence = process.env.SCHEDULER_DIAGNOSTIC_EVIDENCE_DIR;
const boardPath = '/api/task-control-board';
const name = 'Diagnostic schedules 中文';

for (const kind of ['reads', 'transition', 'confirmation']) for (const width of [1366, 760, 320]) for (const scale of [100, 200]) {
  test('Scheduler diagnostics ' + kind + ' ' + width + 'px ' + scale + '%', async ({ page, context, routes }, info) => {
    test.skip(!api, 'Requires owned PostgreSQL Scheduler diagnostics API.');
    const stem = info.project.name + '-' + kind + '-' + width + '-' + scale;
    const ids = Object.fromEntries(['initial', 'replacement', 'read', 'operation'].map(key =>
      [key, 'scheduler-' + key + '-' + 'diagnostic-segment-'.repeat(8)]));
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 200) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(next => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = (16 * next / 100) + 'px';
    }, { once: true }), scale);
    let mode = kind === 'reads' ? 'initial' : 'ready';
    const requests = [], records = [], copies = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (new URL(request.url()).pathname.startsWith('/api/'))
        requests.push({ pathname: new URL(request.url()).pathname, method: request.method() });
    });
    await routes.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), url = new URL(request.url()), ownMode = mode;
      expect(request.method() === 'GET' || (kind !== 'reads' && request.method() === 'POST' &&
        url.pathname.endsWith(kind === 'transition' ? '/pause' : '/archive'))).toBe(true);
      const response = await route.fetch({ maxRetries: 0 });
      const result = await response.json();
      const controlledRead = url.pathname === boardPath && ownMode !== 'ready';
      const diagnosticId = request.method() === 'POST' ? ids.operation : controlledRead ? ids[ownMode] : null;
      const delivered = controlledRead ? 503 : response.status();
      if (request.method() === 'POST') {
        expect(response.status()).toBe(409);
        expect(result.detail.code).toBe('AUTOMATION_TRANSITION_INVALID');
      } else expect(response.status()).toBe(200);
      records.push({ pathname: url.pathname, query: url.search, method: request.method(),
        body: request.postDataJSON(), status: response.status(), delivered, diagnosticId, result });
      if (controlledRead) await route.fulfill({ status: 503, headers: { 'X-Request-ID': diagnosticId },
        json: { detail: 'Scheduler read delivery temporarily unavailable.' } });
      else if (diagnosticId) await route.fulfill({ response, headers: { ...response.headers(), 'X-Request-ID': diagnosticId } });
      else await route.fulfill({ response });
    });
    const setup = async lifecycle => {
      const response = await page.request.post(api + '/api/test/scheduler-diagnostics-state/' + lifecycle);
      expect(response.ok()).toBe(true); return response.json();
    };
    const state = async () => {
      const response = await page.request.get(api + '/api/test/scheduler-diagnostics-state');
      expect(response.ok()).toBe(true); return response.json();
    };
    await setup('active');
    const board = page.locator('.task-control-board');
    const read = board.getByRole('alert', { name: 'Scheduler read', exact: true });
    const copy = async (scope, id) => {
      await expect(scope.getByText(id, { exact: true })).toBeVisible();
      const button = scope.getByRole('button', { name: 'Copy diagnostic ID', exact: true });
      await button.scrollIntoViewIfNeeded();
      const rectangle = await button.boundingBox();
      expect(rectangle.width).toBeGreaterThanOrEqual(44); expect(rectangle.height).toBeGreaterThanOrEqual(44);
      expect(rectangle.x).toBeGreaterThanOrEqual(0); expect(rectangle.x + rectangle.width).toBeLessThanOrEqual(width);
      expect(await scope.locator('code').evaluate(node => getComputedStyle(node).userSelect)).toBe('all');
      const count = requests.length;
      await button.focus(); await page.keyboard.press('Enter');
      await expect(scope.getByText('Copied', { exact: true })).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(id);
      expect(requests).toHaveLength(count);
      const hit = await button.evaluate(node => {
        const r = node.getBoundingClientRect();
        return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('button') === node;
      });
      expect(hit).toBe(true); await button.click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(id);
      expect(requests).toHaveLength(count);
      copies.push({ id, rectangle, hit, requestsBefore: count, requestsAfter: requests.length });
    };
    let before, setupBefore, modal = null;
    await page.goto('/#scheduler?source=jobsdb');
    if (kind === 'reads') {
      before = await state();
      await copy(read, ids.initial);
      mode = 'replacement';
      await board.getByRole('button', { name: 'Retry', exact: true }).click();
      await expect(read.getByText(ids.replacement, { exact: true })).toBeVisible();
      await expect(read.getByText(ids.initial, { exact: true })).toHaveCount(0);
      await expect(read.getByText('Copied', { exact: true })).toHaveCount(0);
      await copy(read, ids.replacement);
      mode = 'ready'; await board.getByRole('button', { name: 'Retry', exact: true }).click();
      await expect(board.getByRole('heading', { name, exact: true })).toBeVisible();
      await expect(read).toHaveCount(0);
    } else {
      await expect(board.getByRole('heading', { name, exact: true })).toBeVisible();
      setupBefore = await state();
      // Another operator changes the persisted state after this Board snapshot.
      // This explicit owned setup action is never sent by the browser product.
      const changed = await setup(kind === 'transition' ? 'paused' : 'archived');
      before = await state();
      expect(before.automation.lifecycle).toBe(changed.lifecycle);
      const differences = Object.keys(before.snapshot).filter(table =>
        before.snapshot[table].sha256 !== setupBefore.snapshot[table].sha256);
      expect(differences).toEqual(['scrape_schedules']);
      const card = board.getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) });
      if (kind === 'transition') {
        await card.getByRole('button', { name: 'Pause', exact: true }).click();
        const operation = board.getByRole('alert', { name: 'Scheduler operation', exact: true });
        await copy(operation, ids.operation);
        mode = 'read'; await board.getByRole('button', { name: 'Refresh schedules', exact: true }).click();
        await copy(read, ids.read);
        await expect(operation.getByText(ids.operation, { exact: true })).toBeVisible();
        mode = 'ready'; await board.getByRole('button', { name: 'Retry refresh', exact: true }).click();
        await expect(board.getByRole('button', { name: 'Refresh schedules', exact: true })).toBeVisible();
        await expect(read).toHaveCount(0);
        await expect(operation.getByText('Copied', { exact: true })).toBeVisible();
        await expect(card.getByRole('button', { name: 'Resume', exact: true })).toBeEnabled();
      } else {
        const opener = card.getByRole('button', { name: 'Archive', exact: true });
        await opener.click();
        const dialog = page.getByRole('dialog', { name: 'Archive ' + name + '?', exact: true });
        await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
        await dialog.getByRole('button', { name: 'Archive Automation', exact: true }).click();
        const confirmation = dialog.getByRole('alert', { name: 'Confirmation request', exact: true });
        await copy(confirmation, ids.operation);
        const background = board.getByRole('button', { name: 'Refresh schedules', exact: true });
        await background.evaluate(button => button.focus());
        expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
        for (let index = 0; index < 4; index++) {
          await page.keyboard.press(index % 2 ? 'Shift+Tab' : 'Tab');
          expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
        }
        if (evidence) {
          await mkdir(evidence, { recursive: true });
          await page.screenshot({ path: path.join(evidence, stem + '-modal.png'), fullPage: true });
        }
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0); await expect(opener).toBeFocused();
        modal = { backgroundExcluded: true, tabContained: true, explicitClose: true, openerRestored: true };
        await expect(board.getByRole('alert', { name: 'Scheduler operation' })).toHaveCount(0);
        await board.getByRole('button', { name: 'Refresh schedules', exact: true }).click();
        await expect(board.getByRole('heading', { name, exact: true })).toHaveCount(0);
        await board.getByRole('button', { name: 'Show archived (1)', exact: true }).click();
        await expect(board.getByRole('heading', { name, exact: true })).toBeVisible();
      }
      expect(requests.filter(row => row.method === 'POST')).toHaveLength(1);
    }
    if (evidence) {
      await mkdir(evidence, { recursive: true });
      await page.screenshot({ path: path.join(evidence, stem + '-recovered.png'), fullPage: true });
    }
    await page.reload();
    await expect(board.getByRole('button', { name: 'Refresh schedules', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy diagnostic ID', exact: true })).toHaveCount(0);
    await board.getByRole('tab', { name: /CTgoodjobs/ }).click();
    await expect(board.locator('.board-context')).toContainText('CTgoodjobs operations');
    await page.reload(); await expect(board.locator('.board-context')).toContainText('CTgoodjobs operations');
    const geometry = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth,
      font: getComputedStyle(document.documentElement).fontSize }));
    expect(geometry.scroll).toBeLessThanOrEqual(width); expect(geometry.font).toBe(16 * scale / 100 + 'px');
    const after = await state();
    expect(Object.keys(before.snapshot)).toHaveLength(44); expect(after).toEqual(before); expect(errors).toEqual([]);
    if (evidence) await writeFile(path.join(evidence, stem + '.json'), JSON.stringify({ before, after, setupBefore,
      ids, requests, records, copies, geometry, modal, errors }, null, 2));
  });
}
