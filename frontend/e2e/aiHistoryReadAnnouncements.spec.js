import { expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { test } from './routeLifecycle';
import { expectWholeWords } from './textGeometryAssertions';

const api = process.env.AI_HISTORY_ANNOUNCEMENT_API;
const evidence = process.env.AI_HISTORY_ANNOUNCEMENT_RESEARCH;
const runId = 'owned-paged-run';
const gate = () => { let release; const wait = new Promise(resolve => { release = resolve; }); return { wait, release }; };
const pendingName = /^(Loading run|Refreshing run|Refreshing history)/;

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`AI History current read announcements at ${width}/${scale * 100}%`, async ({ page, request, routes }, info) => {
    test.skip(!api || !evidence, 'Requires owned public HTTP/PG evidence fixture');
    const get = async path => { const response = await request.get(`${api}${path}`); expect(response.status()).toBe(200); return response.json(); };
    const before = await get('/api/test/ai-history-response-state'); expect(Object.keys(before)).toHaveLength(44);
    const actual = await get(`/api/ai/runs/${runId}?include_job_ids=false&include_excluded_job_ids=false`);
    expect(actual.status).toBe('completed_with_failures');
    const calls = [], commands = [], errors = [], frames = [], gates = [];
    let held = { history: gate(), details: gate(), items: gate() }, fault = null, deliveredStatus = null;
    gates.push(...Object.values(held));
    const ownerFor = url => url.pathname === '/api/ai/runs' && url.searchParams.get('limit') === '20' ? 'history'
      : url.pathname === `/api/ai/runs/${runId}` ? 'details'
        : url.pathname === `/api/ai/runs/${runId}/items` ? 'items' : null;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const req = route.request(), url = new URL(req.url()), path = url.pathname + url.search;
      const owner = ownerFor(url), deliveryGate = held[owner], failed = Boolean(owner && fault === owner), status = deliveredStatus;
      calls.push({ path, method: req.method(), owner, held: Boolean(deliveryGate), failed, status });
      if (req.method() !== 'GET' && !(req.method() === 'POST' && url.pathname === '/api/ai/pending/preview')) {
        commands.push(path); await route.abort(); return;
      }
      const response = await route.fetch({ url: `${api}${path}`, maxRetries: 0 });
      const payload = owner ? await response.json() : null;
      if (deliveryGate) await deliveryGate.wait;
      // Declare live-status delivery on a terminal read-only corpus; never run a worker.
      if (status && owner === 'details') payload.status = status;
      if (status && owner === 'history') payload.runs.find(run => run.id === runId).status = status;
      const delivery = failed ? { response, status: 503, headers: { 'content-type': 'application/json', 'x-request-id': `announcement-${owner}` }, json: { detail: 'Owned controlled read delivery failed' } }
        : status && ['details', 'history'].includes(owner) ? { response, json: payload } : { response };
      try { await route.fulfill(delivery); } catch (error) {
        if (!/closed|canceled|cancelled|aborted|Invalid Interception/i.test(error.message)) throw error;
      }
    });
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(value => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${100 * value}%`;
    }, { once: true }), scale);
    await page.clock.install();
    await page.goto(`/#ai?run=${runId}`);
    const history = page.getByRole('region', { name: 'Run history and inspection', exact: true });
    const inspection = history.getByRole('region', { name: `Inspect run ${runId}`, exact: true });
    const states = history.locator('p[role="status"]');
    const rows = inspection.locator('.ai-history-items li');
    const refresh = history.getByRole('button', { name: 'Refresh history', exact: true });
    const key = async name => { const button = history.getByRole('button', { name, exact: true }); await button.focus(); await page.keyboard.press('Enter'); return button; };
    const settled = async () => { await expect(history.getByRole('status', { name: pendingName })).toHaveCount(0); await expect(refresh).toBeEnabled(); };
    const cdp = await page.context().newCDPSession(page);
    const observe = async (label, expectedLive, expectedTexts) => {
      await expect(states).toHaveCount(3);
      if (expectedTexts) await expect(states).toHaveText(expectedTexts);
      const dom = await states.evaluateAll(nodes => {
        window.__historyStatusNodes ||= nodes;
        return nodes.map((node, index) => ({ text: node.textContent, name: node.getAttribute('aria-label'),
          live: node.getAttribute('aria-live'), atomic: node.getAttribute('aria-atomic'),
          persistent: node === window.__historyStatusNodes[index],
          busyAncestors: (() => { let parent = node, count = 0; while (parent) { if (parent.getAttribute('aria-busy') === 'true') count++; parent = parent.parentElement; } return count; })(),
        }));
      });
      expect(dom.map(node => node.live)).toEqual(expectedLive);
      for (const node of dom) { expect(node.name).toBe(node.text); expect(node.atomic).toBe('true'); expect(node.persistent).toBe(true); expect(node.busyAncestors).toBe(0); }
      const { nodes } = await cdp.send('Accessibility.getFullAXTree');
      const ax = dom.filter(node => node.text).map(node => {
        const matches = nodes.filter(item => !item.ignored && item.role?.value === 'status' && item.name?.value === node.text);
        expect(matches).toHaveLength(1); const match = matches[0];
        const properties = Object.fromEntries((match.properties || []).map(property => [property.name, property.value.value]));
        // Chromium may omit explicit off in AX; DOM remains authoritative for off.
        if (node.live === 'polite') { expect(properties.live).toBe('polite'); expect(properties.atomic).toBe(true); }
        else expect(properties.live).toBeUndefined();
        return { name: match.name.value, properties, backendDOMNodeId: match.backendDOMNodeId };
      });
      frames.push({ label, dom, ax });
    };
    try {
      await expect(history.getByRole('status', { name: 'Loading run items…', exact: true })).toBeVisible();
      await observe('initial-pending', ['polite', 'polite', 'polite']);
      held.history.release(); delete held.history;
      await expect(states.nth(0)).toContainText('Run history loaded.');
      await observe('history-only-complete', ['polite', 'polite', 'polite']);
      held.details.release(); delete held.details;
      await expect(states.nth(1)).toContainText('details loaded. Status: completed with failures.');
      await observe('details-complete-items-pending', ['polite', 'polite', 'polite']);
      held.items.release(); delete held.items; await settled(); await expect(rows).toHaveCount(50);
      await observe('initial-complete', ['polite', 'polite', 'polite']);
      await expect(inspection.getByRole('heading', { name: `Run details: ${runId}` })).toBeFocused();

      const first = await rows.locator('strong').allTextContents();
      held = { items: gate() }; gates.push(held.items);
      await key('Next items'); await expect(states.nth(2)).toContainText('Refreshing run items. Previous items remain visible.');
      expect(await rows.locator('strong').allTextContents()).toEqual(first);
      await observe('page2-retained-pending', ['polite', 'polite', 'polite']);
      await inspection.getByLabel('Item outcome').focus();
      held.items.release(); held = {}; await settled();
      await expect(states.nth(2)).toHaveText('50 of 120 failed items loaded. Page 2 of 3.');
      await observe('page2-complete', ['polite', 'polite', 'polite']);
      await expect(inspection.getByLabel('Item outcome')).toBeFocused();

      fault = 'items'; await key('Refresh history'); await settled();
      await expect(inspection.getByRole('alert')).toContainText('announcement-items');
      await expect(inspection.getByText('Page 2 of 3', { exact: true })).toBeVisible();
      await observe('retained-item-failure', ['polite', 'polite', 'off']);
      const previousCalls = calls.length; fault = null;
      const retry = await key('Retry run items'); await settled();
      expect(calls.slice(previousCalls).map(call => call.path)).toEqual([`/api/ai/runs/${runId}/items?page=2&page_size=50&status=failed`]);
      await expect(retry).toHaveCount(0); await expect(inspection.getByRole('alert')).toHaveCount(0);
      await observe('exact-item-recovery', ['polite', 'polite', 'polite']);

      await inspection.getByLabel('Item outcome').focus();
      await inspection.getByLabel('Item outcome').selectOption('running'); await settled();
      await expect(states.nth(2)).toHaveText('No running run items match this outcome.');
      await observe('empty-outcome-complete', ['polite', 'polite', 'polite']);
      await expect(inspection.getByLabel('Item outcome')).toBeFocused();
      await inspection.getByLabel('Item outcome').selectOption('failed'); await settled();

      deliveredStatus = 'running'; await key('Refresh history'); await settled();
      await expect(inspection.getByRole('button', { name: 'Stop this run' })).toBeEnabled();
      await observe('explicit-live-read', ['polite', 'polite', 'polite']);
      held = { history: gate(), details: gate(), items: gate() }; gates.push(...Object.values(held));
      const beforePoll = calls.filter(call => call.owner).length;
      await page.clock.runFor(5000);
      await expect(states.nth(1)).toContainText('Refreshing run details');
      await observe('automatic-poll-pending', ['off', 'off', 'off']);
      await expect.poll(() => calls.filter(call => call.owner).length).toBe(beforePoll + 3);
      await page.clock.runFor(10000); expect(calls.filter(call => call.owner).length).toBe(beforePoll + 3);
      for (const value of Object.values(held)) value.release(); held = {}; await settled();
      await observe('automatic-same-state-complete', ['off', 'off', 'off']);
      deliveredStatus = 'RUNNING'; await page.clock.runFor(5000); await settled();
      await expect(states.nth(1)).toContainText('Status: RUNNING.');
      await observe('case-only-poll-complete', ['off', 'off', 'off']);
      deliveredStatus = null; await page.clock.runFor(5000); await settled();
      await expect(states.nth(1)).toContainText('Status: completed with failures.');
      await observe('automatic-terminal-transition', ['off', 'polite', 'off']);
      const afterTerminal = calls.filter(call => call.owner).length;
      await page.clock.runFor(10000); expect(calls.filter(call => call.owner).length).toBe(afterTerminal);

      for (let index = 0; index < 3; index++) {
        const status = states.nth(index); await expectWholeWords(status, 2);
        const geometry = await status.evaluate(node => ({ width: node.clientWidth, scroll: node.scrollWidth,
          font: getComputedStyle(node).fontSize, main: [document.querySelector('main').clientWidth, document.querySelector('main').scrollWidth] }));
        expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1); expect(geometry.main[1]).toBeLessThanOrEqual(geometry.main[0] + 1);
        expect(geometry.font).toBe(`${16 * scale}px`); frames.push({ label: `geometry-${index}`, geometry });
        if (width === 320 && scale === 2) { await status.scrollIntoViewIfNeeded(); await status.screenshot({ path: `${evidence}/${info.project.name}-status-${index}.png` }); }
      }

      // Unmount after actual HTTP response is captured; old failure must stay silent.
      held = { items: gate() }; gates.push(held.items); fault = 'items'; await key('Refresh history');
      await expect(states.nth(2)).toContainText('Refreshing run items');
      await inspection.getByRole('link', { name: 'Close run details' }).click();
      held.items.release(); held = {}; fault = null;
      await expect(inspection).toHaveCount(0); await expect(history.getByRole('alert')).toHaveCount(0);
      await history.getByRole('link', { name: 'owned-empty-run', exact: true }).click();
      const empty = history.getByRole('region', { name: 'Inspect run owned-empty-run', exact: true });
      await expect(empty.getByRole('status', { name: 'No failed run items match this outcome.' })).toBeVisible();
      await expect(empty.getByRole('heading', { name: 'Run details: owned-empty-run' })).toBeFocused();
      await empty.getByRole('link', { name: 'Close run details' }).click();
      await history.getByRole('link', { name: runId, exact: true }).click(); await settled();
      await page.evaluate(() => { delete window.__historyStatusNodes; });
      await observe('reopen-current-owner', ['polite', 'polite', 'polite']);
      await page.reload(); await settled(); await expect(rows).toHaveCount(50);
      await page.evaluate(() => { delete window.__historyStatusNodes; });
      await observe('reload-current-owner', ['polite', 'polite', 'polite']);
      await routes.remove();
      const after = await get('/api/test/ai-history-response-state'); expect(after).toEqual(before);
      expect(await get(`/api/ai/runs/${runId}?include_job_ids=false&include_excluded_job_ids=false`)).toEqual(actual);
      expect(commands).toEqual([]); expect(errors).toEqual([]);
      await mkdir(evidence, { recursive: true });
      await writeFile(`${evidence}/native-${info.project.name}-${width}-${scale}.json`, JSON.stringify({ before, after, calls, commands, errors, frames }, null, 2) + '\n');
    } finally { for (const value of gates) value.release(); }
  });
}
