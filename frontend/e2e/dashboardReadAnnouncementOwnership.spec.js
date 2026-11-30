import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { writeFile } from 'node:fs/promises';
import { expectWholeWords } from './textGeometryAssertions';

const api = process.env.DASHBOARD_ANNOUNCEMENT_API;
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const streams = [
  { key: 'overview', path: '/api/stats/overview', label: 'Operational overview', error: 'Operational overview read', retry: 'Retry overview', heading: 'Dashboard' },
  { key: 'telemetry', path: '/api/ai/overview', label: 'AI run telemetry', error: 'AI telemetry read', retry: 'Retry AI telemetry', heading: 'AI run telemetry' },
  { key: 'skills', path: '/api/stats/skills', label: 'Skills', error: 'Skills read', retry: 'Retry skills', heading: 'Top Matched Canonical Skills' },
];
for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`actual Dashboard read announcements at ${width}/${scale * 100}%`, async ({ page, context, routes }, info) => {
    test.skip(!api, 'Requires fresh exact-owned actual Dashboard API/PostgreSQL');
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true }), scale);
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    const state = async () => { const result = await page.request.get(api + '/api/test/scheduler-diagnostics-state'); expect(result.status()).toBe(200); return result.json(); };
    const before = await state(), holds = new Map(), gates = [], reads = [], commands = [], errors = [], observations = [];
    const hold = (key, failure = false) => { const gate = { started: deferred(), release: deferred(), failure }; holds.set(key, gate); gates.push(gate); return gate; };
    const release = key => { const gate = holds.get(key); holds.delete(key); gate.release.resolve(); };
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET') { commands.push({ path: url.pathname, method: request.method() }); await route.abort(); return; }
      const stream = streams.find(item => item.path === url.pathname), gate = stream && holds.get(stream.key);
      const response = await route.fetch({ url: api + url.pathname + url.search, maxRetries: 0 }); expect(response.status()).toBe(200);
      if (!stream) { await route.fulfill({ response }); return; }
      const original = await response.json(); reads.push({ key: stream.key, query: url.search, original, deliveredStatus: gate?.failure ? 503 : 200 });
      if (gate) { gate.started.resolve(); await gate.release.promise; }
      if (gate?.failure) await route.fulfill({ status: 503, headers: { 'X-Request-ID': `actual-dashboard-${stream.key}-delivery` }, json: { detail: `Controlled ${stream.key} delivery unavailable.` } });
      else await route.fulfill({ response });
    });
    const refresh = () => page.getByRole('button', { name: 'Refresh', exact: true });
    const status = stream => page.getByRole('status', { name: `${stream.label} updates`, exact: true });
    const counts = () => Object.fromEntries(streams.map(stream => [stream.key, reads.filter(read => read.key === stream.key).length]));
    const client = await context.newCDPSession(page); await client.send('Accessibility.enable');
    let generation = 0, owners = new Map();
    async function observe(stage, states) {
      const tree = (await client.send('Accessibility.getFullAXTree')).nodes;
      expect(tree.filter(node => !node.ignored && node.role?.value === 'status' && streams.some(stream => node.name?.value === `${stream.label} updates`))).toHaveLength(3);
      await expect(page.getByRole('list', { name: 'Dashboard data status' }).getByRole('listitem')).toHaveCount(3);
      await expect(page.locator('.dashboard-refresh-status')).toHaveAttribute('aria-live', 'off');
      expect(await page.locator('.dashboard-refresh-status').getAttribute('role')).toBeNull();
      for (const stream of streams) {
        const item = status(stream); await expect(item.locator('strong')).toHaveText(states[stream.key]);
        if (!owners.has(stream.key)) owners.set(stream.key, await item.elementHandle());
        const dom = await item.evaluate((node, owner) => ({ text: node.textContent.replace(/\s+/g, ' ').trim(), label: node.querySelector('.dashboard-section-status-label').textContent,
          state: node.querySelector('strong').textContent, freshness: node.querySelector('small').textContent,
          live: node.getAttribute('aria-live'), atomic: node.getAttribute('aria-atomic'), busyAncestor: Boolean(node.closest('[aria-busy="true"]')), sameOwner: node === owner }), owners.get(stream.key));
        expect(dom.label).toBe(stream.label); expect(dom.live).toBe('polite'); expect(dom.atomic).toBe('true'); expect(dom.busyAncestor).toBe(false); expect(dom.sameOwner).toBe(true);
        const ax = tree.find(node => !node.ignored && node.role?.value === 'status' && node.name?.value === `${stream.label} updates`);
        expect(ax).toBeTruthy(); const properties = Object.fromEntries(ax.properties.map(property => [property.name, property.value?.value]));
        expect(properties.live).toBe('polite'); expect(properties.atomic).toBe(true); expect(properties.busy).not.toBe(true);
        observations.push({ stage, generation, key: stream.key, dom, ax: { role: ax.role.value, name: ax.name.value, backendDOMNodeId: ax.backendDOMNodeId, properties } });
      }
    }
    const all = value => Object.fromEntries(streams.map(stream => [stream.key, value]));
    try {
      streams.forEach(stream => hold(stream.key, stream.key === 'telemetry')); await page.goto('/#dashboard');
      await Promise.all([...holds.values()].map(gate => gate.started.promise)); await observe('initial-pending', all('Loading'));
      release('overview'); await expect(status(streams[0]).locator('strong')).toHaveText('Current');
      await observe('initial-overview-current', { overview: 'Current', telemetry: 'Loading', skills: 'Loading' });
      await expect(refresh()).toHaveAttribute('aria-busy', 'true');
      release('telemetry'); const alert = page.getByRole('alert', { name: 'AI telemetry read', exact: true }); await expect(alert).toBeVisible();
      expect(await alert.evaluate(node => Boolean(node.closest('[aria-busy="true"]')))).toBe(false);
      await observe('initial-telemetry-unavailable', { overview: 'Current', telemetry: 'Unavailable', skills: 'Loading' });
      const initialCounts = counts(), retryGate = hold('telemetry');
      const retry = page.getByRole('button', { name: 'Retry AI telemetry', exact: true }); await retry.focus(); await page.keyboard.press('Enter'); await retryGate.started.promise;
      await expect(retry).toBeFocused(); await expect(retry).toHaveAttribute('aria-busy', 'true'); await retry.press('Enter'); await retry.press('Space');
      expect(counts()).toEqual({ ...initialCounts, telemetry: initialCounts.telemetry + 1 });
      await observe('initial-telemetry-retry', { overview: 'Current', telemetry: 'Loading', skills: 'Loading' });
      release('telemetry'); await expect(status(streams[1]).locator('strong')).toHaveText('Current');
      await expect(page.getByRole('heading', { name: 'AI run telemetry', exact: true })).toBeFocused();
      await observe('initial-telemetry-current', { overview: 'Current', telemetry: 'Current', skills: 'Loading' });
      release('skills'); await expect(refresh()).toHaveAttribute('aria-busy', 'false'); await observe('initial-complete', all('Current'));
      const retained = await page.getByRole('article', { name: 'Retained Jobs', exact: true }).locator('strong').textContent();
      for (const stream of streams) {
        const previousTime = await status(stream).locator('small').textContent(), baseline = counts();
        streams.forEach(item => hold(item.key, item === stream)); await refresh().focus(); await page.keyboard.press('Enter');
        await Promise.all([...holds.values()].map(gate => gate.started.promise)); await observe(`${stream.key}-refresh-pending`, all('Refreshing'));
        expect(counts()).toEqual(Object.fromEntries(Object.entries(baseline).map(([key, count]) => [key, count + 1])));
        const slow = streams.find(item => item !== stream), ready = streams.find(item => item !== stream && item !== slow);
        release(ready.key); release(stream.key);
        const failure = page.getByRole('alert', { name: stream.error, exact: true }); await expect(failure).toBeVisible();
        expect(await failure.evaluate(node => Boolean(node.closest('[aria-busy="true"]')))).toBe(false);
        await expect(failure).toContainText(previousTime.replace(/^Updated at /, '').replace(/\.$/, ''));
        const states = { [stream.key]: 'Stale', [slow.key]: 'Refreshing', [ready.key]: 'Current' };
        await observe(`${stream.key}-stale`, states); await expect(refresh()).toHaveAttribute('aria-busy', 'true');
        const beforeRetry = counts(), gate = hold(stream.key), button = page.getByRole('button', { name: stream.retry, exact: true });
        await button.focus(); await page.keyboard.press('Enter'); await gate.started.promise; await expect(button).toBeFocused();
        await button.press('Enter'); await button.press('Space'); expect(counts()).toEqual({ ...beforeRetry, [stream.key]: beforeRetry[stream.key] + 1 });
        await observe(`${stream.key}-retry-pending`, { ...states, [stream.key]: 'Refreshing' });
        await expect(page.getByRole('status', { name: stream.error, exact: true })).toContainText('Previous failure:');
        release(stream.key); await expect(status(stream).locator('strong')).toHaveText('Current');
        await expect(page.getByRole('heading', { name: stream.heading, exact: true })).toBeFocused();
        await observe(`${stream.key}-retry-current`, { ...states, [stream.key]: 'Current' });
        await expect(refresh()).toHaveAttribute('aria-busy', 'true'); await expect(page.getByRole('article', { name: 'Retained Jobs', exact: true }).locator('strong')).toHaveText(retained);
        release(slow.key); await expect(refresh()).toHaveAttribute('aria-busy', 'false'); await observe(`${stream.key}-complete`, all('Current'));
      }
      const old = hold('overview', true); await refresh().click(); await old.started.promise;
      await page.getByRole('button', { name: 'Scheduler', exact: true }).click(); await expect(page.locator('.dashboard-container')).toHaveCount(0);
      holds.delete('overview'); await page.getByRole('button', { name: 'Dashboard', exact: true }).click(); await expect(refresh()).toHaveAttribute('aria-busy', 'false');
      generation += 1; owners = new Map(); await observe('remount-current', all('Current'));
      old.release.resolve(); await routes.remove(); await expect(page.getByRole('alert')).toHaveCount(0); await observe('obsolete-unmounted-failure-quiet', all('Current'));
      await expectWholeWords(page.locator('.dashboard-section-status-list'), 4);
      const geometry = await page.evaluate(() => ({ width: document.querySelector('main').clientWidth, scroll: document.querySelector('main').scrollWidth, rootFont: getComputedStyle(document.documentElement).fontSize }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1); expect(geometry.rootFont).toBe(`${16 * scale}px`);
      await page.locator('.dashboard-header').screenshot({ path: info.outputPath('dashboard-section-status.png') });
      const captures = [];
      for (const stream of streams) {
        await status(stream).evaluate(node => node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }));
        await expect(status(stream)).toBeVisible();
        const bounds = await status(stream).evaluate(node => {
          const rect = node.getBoundingClientRect(), main = document.querySelector('main').getBoundingClientRect();
          return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, mainTop: main.top, mainBottom: main.bottom,
            hit: node.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)) };
        });
        expect(bounds.top).toBeGreaterThanOrEqual(bounds.mainTop); expect(bounds.bottom).toBeLessThanOrEqual(bounds.mainBottom);
        expect(bounds.hit).toBe(true);
        await page.screenshot({ path: info.outputPath(`dashboard-${stream.key}-status.png`), clip: await status(stream).boundingBox() });
        captures.push({ key: stream.key, ...bounds });
      }
      const after = await state(); expect(Object.keys(before.snapshot)).toHaveLength(44); expect(after).toEqual(before); expect(commands).toEqual([]); expect(errors).toEqual([]);
      await writeFile(info.outputPath('dashboard-read-status-report.json'), JSON.stringify({ project: info.project.name, width, scale, before, after, reads, observations, geometry, captures, commands, errors }, null, 2) + '\n');
    } finally { gates.forEach(gate => gate.release.resolve()); await routes.remove(); await client.detach(); }
  });
}
