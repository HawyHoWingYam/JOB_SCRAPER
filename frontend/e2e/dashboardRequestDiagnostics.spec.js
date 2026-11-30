import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const api = process.env.DASHBOARD_DIAGNOSTIC_API;
const evidence = process.env.DASHBOARD_DIAGNOSTIC_EVIDENCE_DIR;
const streams = [
  { key: 'overview', path: '/api/stats/overview', name: 'Operational overview read', retry: 'Retry overview', heading: 'Dashboard' },
  { key: 'telemetry', path: '/api/ai/overview', name: 'AI telemetry read', retry: 'Retry AI telemetry', heading: 'AI run telemetry' },
  { key: 'skills', path: '/api/stats/skills', name: 'Skills read', retry: 'Retry skills', heading: 'Top Matched Canonical Skills' },
];

for (const family of ['initial', 'stale']) for (const width of [1366, 760, 320]) for (const scale of [100, 200]) {
  test('Dashboard diagnostics ' + family + ' ' + width + 'px ' + scale + '%', async ({ page, context, routes }, info) => {
    test.skip(!api, 'Requires owned PostgreSQL Dashboard diagnostics API.');
    const stem = info.project.name + '-' + family + '-' + width + '-' + scale;
    const modes = Object.fromEntries(streams.map(stream => [stream.key, family === 'initial' ? 'first' : 'ready']));
    const ids = Object.fromEntries(streams.map(stream => [stream.key, Object.fromEntries(['first', 'replacement'].map(stage =>
      [stage, 'dashboard-' + stream.key + '-' + stage + '-' + 'diagnostic-segment-'.repeat(8)]))]));
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 200) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = 16 * scale / 100 + 'px';
    }, { once: true }), scale);
    const requests = [], records = [], copies = [], errors = [], held = new Map(), timestamps = {};
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (new URL(request.url()).pathname.startsWith('/api/')) requests.push({ path: new URL(request.url()).pathname, method: request.method() });
    });
    await routes.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), url = new URL(request.url());
      expect(request.method()).toBe('GET');
      const stream = streams.find(stream => stream.path === url.pathname)
        || (url.pathname === '/api/task-control-board' ? { key: 'navigation' } : null);
      expect(stream).toBeTruthy();
      const mode = stream.key === 'navigation' ? 'ready' : modes[stream.key], gate = held.get(stream.key);
      const response = await route.fetch({ maxRetries: 0 });
      expect(response.status()).toBe(200); const result = await response.json();
      const diagnosticId = mode === 'ready' ? null : ids[stream.key][mode];
      records.push({ key: stream.key, query: url.search, method: request.method(), status: response.status(),
        delivered: diagnosticId ? 503 : 200, diagnosticId, result });
      if (gate) { gate.entered = true; await gate.promise; }
      if (diagnosticId) await route.fulfill({ status: 503, headers: { 'X-Request-ID': diagnosticId },
        json: { detail: 'Dashboard delivery temporarily unavailable.' } });
      else await route.fulfill({ response });
    });
    const state = async () => {
      const response = await page.request.get(api + '/api/test/scheduler-diagnostics-state');
      expect(response.ok()).toBe(true); return response.json();
    };
    const picture = async suffix => {
      if (!evidence) return;
      await mkdir(evidence, { recursive: true });
      await page.screenshot({ path: path.join(evidence, stem + '-' + suffix + '.png'), fullPage: true });
    };
    const copy = async (scope, id) => {
      await expect(scope.getByText(id, { exact: true })).toBeVisible();
      const button = scope.getByRole('button', { name: 'Copy diagnostic ID', exact: true });
      await button.scrollIntoViewIfNeeded(); const rectangle = await button.boundingBox();
      expect(rectangle.width).toBeGreaterThanOrEqual(44); expect(rectangle.height).toBeGreaterThanOrEqual(44);
      expect(rectangle.x).toBeGreaterThanOrEqual(0); expect(rectangle.x + rectangle.width).toBeLessThanOrEqual(width);
      expect(await scope.locator('code').evaluate(node => getComputedStyle(node).userSelect)).toBe('all');
      const count = requests.length;
      await button.focus(); await page.keyboard.press('Enter');
      await expect(scope.getByText('Copied', { exact: true })).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(id); expect(requests).toHaveLength(count);
      const hit = await button.evaluate(node => {
        const r = node.getBoundingClientRect();
        return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('button') === node;
      });
      expect(hit).toBe(true); await button.click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(id); expect(requests).toHaveLength(count);
      copies.push({ id, rectangle, hit, requestsBefore: count, requestsAfter: requests.length });
    };
    const before = await state();
    await page.goto('/#dashboard');
    const refresh = page.getByRole('button', { name: 'Refresh', exact: true });
    await expect(refresh).toHaveAttribute('aria-busy', 'false');
    const retained = page.getByRole('article', { name: 'Retained Jobs', exact: true });
    const python = page.getByRole('button', { name: /Browse retained Jobs matched to Python/ });
    if (family === 'stale') {
      await expect(python).toBeVisible(); await expect(retained).toContainText('1');
      for (const stream of streams) {
        const entry = page.getByRole('list', { name: 'Dashboard data status' }).getByRole('listitem').filter({ hasText: stream.key === 'overview' ? 'Operational overview' : stream.key === 'telemetry' ? 'AI run telemetry' : 'Skills' });
        timestamps[stream.key] = (await entry.locator('small').textContent()).match(/^Updated at (.+)\.$/)[1];
        modes[stream.key] = 'first';
      }
      await refresh.click(); await expect(refresh).toHaveAttribute('aria-busy', 'false');
    }
    const initialCounts = Object.fromEntries(streams.map(stream => [stream.key, requests.filter(row => row.path === stream.path).length]));
    for (const stream of streams) {
      const alert = page.getByRole('alert', { name: stream.name, exact: true });
      await copy(alert, ids[stream.key].first);
      if (family === 'stale') await expect(alert).toContainText('Last successful update: ' + timestamps[stream.key]);
    }
    await picture('failed');
    for (let index = 0; index < streams.length; index++) {
      const stream = streams[index];
      let release; const gate = { promise: new Promise(resolve => { release = resolve; }), entered: false };
      held.set(stream.key, gate); modes[stream.key] = 'replacement';
      const retry = page.getByRole('button', { name: stream.retry, exact: true });
      await retry.click(); await expect.poll(() => gate.entered).toBe(true);
      const pending = page.getByRole('status', { name: stream.name, exact: true });
      await expect(pending).toContainText('Previous failure: Dashboard delivery temporarily unavailable.');
      await expect(pending.getByText('Copied', { exact: true })).toBeVisible(); await expect(retry).toBeFocused();
      expect(requests.filter(row => row.path === stream.path)).toHaveLength(initialCounts[stream.key] + 1);
      await retry.press('Enter'); await retry.press('Space');
      expect(requests.filter(row => row.path === stream.path)).toHaveLength(initialCounts[stream.key] + 1);
      if (family === 'stale') {
        await expect(python).toBeVisible(); await expect(retained).toContainText('1');
        await expect(pending).toContainText('Last successful update: ' + timestamps[stream.key]);
      }
      held.delete(stream.key); release();
      const replaced = page.getByRole('alert', { name: stream.name, exact: true });
      await expect(replaced.getByText(ids[stream.key].replacement, { exact: true })).toBeVisible();
      await expect(replaced.getByText('Copied', { exact: true })).toHaveCount(0);
      if (family === 'stale') await expect(replaced).toContainText('Last successful update: ' + timestamps[stream.key]);
      await copy(replaced, ids[stream.key].replacement);
      for (const other of streams.slice(index + 1)) await expect(page.getByRole('alert', { name: other.name, exact: true }).getByText('Copied', { exact: true })).toBeVisible();
      modes[stream.key] = 'ready'; await retry.click();
      await expect(page.getByRole('alert', { name: stream.name, exact: true })).toHaveCount(0);
      await expect(page.getByRole('heading', { name: stream.heading, exact: true })).toBeFocused();
      expect(requests.filter(row => row.path === stream.path)).toHaveLength(initialCounts[stream.key] + 2);
    }
    await expect(python).toBeVisible(); await expect(retained).toContainText('1');
    await expect(page.getByRole('button', { name: 'Copy diagnostic ID', exact: true })).toHaveCount(0);
    await picture('recovered');
    await page.reload(); await expect(python).toBeVisible();
    await expect(refresh).toHaveAttribute('aria-busy', 'false');
    await expect(page.getByRole('button', { name: 'Copy diagnostic ID', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Scheduler', exact: true }).click();
    await expect(page.locator('.task-control-board').getByRole('heading', { name: 'Scheduler', exact: true })).toBeVisible();
    await expect(page.locator('.dashboard-container')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Copy diagnostic ID', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Dashboard', exact: true }).click();
    await expect(python).toBeVisible(); await expect(refresh).toHaveAttribute('aria-busy', 'false');
    await expect(page.getByRole('button', { name: 'Copy diagnostic ID', exact: true })).toHaveCount(0);
    const geometry = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth,
      font: getComputedStyle(document.documentElement).fontSize }));
    expect(geometry.scroll).toBeLessThanOrEqual(width); expect(geometry.font).toBe(16 * scale / 100 + 'px');
    const after = await state(); expect(Object.keys(before.snapshot)).toHaveLength(44); expect(after).toEqual(before); expect(errors).toEqual([]);
    if (evidence) await writeFile(path.join(evidence, stem + '.json'), JSON.stringify({ before, after, ids, requests,
      records, copies, initialCounts, timestamps, geometry, errors }, null, 2));
  });
}
