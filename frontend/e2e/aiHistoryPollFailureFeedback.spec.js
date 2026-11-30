import { expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { test } from './routeLifecycle';
import { expectWholeWords } from './textGeometryAssertions';

const api = process.env.AI_HISTORY_POLL_FAILURE_API;
const evidence = process.env.AI_HISTORY_POLL_FAILURE_RESEARCH;
const runId = 'owned-paged-run';
const owners = ['history', 'details', 'items'];
const gate = () => { let release; const wait = new Promise(resolve => { release = resolve; }); return { wait, release }; };
const pendingName = /^(Loading run|Refreshing run|Refreshing history)/;

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`AI History repeated poll failures at ${width}/${scale * 100}%`, async ({ page, request, routes }, info) => {
    test.skip(!api || !evidence, 'Requires owned public HTTP/PG evidence fixture');
    const get = async path => { const response = await request.get(`${api}${path}`); expect(response.status()).toBe(200); return response.json(); };
    const before = await get('/api/test/ai-history-response-state'); expect(Object.keys(before)).toHaveLength(44);
    const actual = await get(`/api/ai/runs/${runId}?include_job_ids=false&include_excluded_job_ids=false`);
    expect(actual.status).toBe('completed_with_failures');
    const calls = [], commands = [], errors = [], frames = [], gates = [];
    let fault = null, held = {}, deliveredStatus = 'running';
    const ownerFor = url => url.pathname === '/api/ai/runs' && url.searchParams.get('limit') === '20' ? 'history'
      : url.pathname === `/api/ai/runs/${runId}` ? 'details'
        : url.pathname === `/api/ai/runs/${runId}/items` ? 'items' : null;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const req = route.request(), url = new URL(req.url()), path = url.pathname + url.search;
      const owner = ownerFor(url), deliveryGate = held[owner], failure = owner && fault?.owner === owner ? { ...fault } : null, status = deliveredStatus;
      calls.push({ owner, path, method: req.method(), held: Boolean(deliveryGate), failure, status });
      if (req.method() !== 'GET' && !(req.method() === 'POST' && url.pathname === '/api/ai/pending/preview')) {
        commands.push(path); await route.abort(); return;
      }
      const response = await route.fetch({ url: `${api}${path}`, maxRetries: 0 });
      const payload = owner ? await response.json() : null;
      if (deliveryGate) await deliveryGate.wait;
      // Saved runs remain terminal; only delivery status drives the frontend poll.
      if (status && owner === 'details') payload.status = status;
      if (status && owner === 'history') payload.runs.find(run => run.id === runId).status = status;
      const delivery = failure ? { response, status: 503, headers: { 'content-type': 'application/json', 'x-request-id': failure.id }, json: { detail: failure.message } }
        : status && ['history', 'details'].includes(owner) ? { response, json: payload } : { response };
      try { await route.fulfill(delivery); } catch (error) {
        if (!/closed|canceled|cancelled|aborted|Invalid Interception/i.test(error.message)) throw error;
      }
    });
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(value => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${value * 100}%`;
    }, { once: true }), scale);
    await page.clock.install(); await page.goto(`/#ai?run=${runId}`);
    const history = page.getByRole('region', { name: 'Run history and inspection', exact: true });
    const inspection = history.getByRole('region', { name: `Inspect run ${runId}`, exact: true });
    const states = history.locator('p[role="status"]');
    const rows = inspection.locator('.ai-history-items li');
    const refresh = history.getByRole('button', { name: 'Refresh history', exact: true });
    const outcome = inspection.getByLabel('Item outcome');
    const stop = inspection.getByRole('button', { name: 'Stop this run', exact: true });
    const settled = async () => { await expect(history.getByRole('status', { name: pendingName })).toHaveCount(0); await expect(refresh).toBeEnabled(); };
    const key = async name => { const button = history.getByRole('button', { name, exact: true }); await button.focus(); await page.keyboard.press('Enter'); return button; };
    const cdp = await page.context().newCDPSession(page);
    const observe = async (label, owner, live, id, pending = false) => {
      const alert = history.getByRole('alert').filter({ hasText: id });
      await expect(alert).toHaveCount(1); await expect(alert).toHaveAttribute('aria-live', live);
      const dom = await alert.evaluate((node, key) => {
        window.__pollFailureOwners ||= {};
        window.__pollFailureOwners[key] ||= node;
        node.dataset.pollFailureOwner = key;
        return { live: node.getAttribute('aria-live'), text: node.textContent,
          persistent: window.__pollFailureOwners[key] === node,
          busyAncestors: (() => { let parent = node, count = 0; while (parent) { if (parent.getAttribute('aria-busy') === 'true') count++; parent = parent.parentElement; } return count; })(),
        };
      }, owner);
      expect(dom.persistent).toBe(true); expect(dom.busyAncestors).toBe(0);
      const { root } = await cdp.send('DOM.getDocument');
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: `[data-poll-failure-owner="${owner}"]` });
      const { node } = await cdp.send('DOM.describeNode', { nodeId });
      const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { backendNodeId: node.backendNodeId, fetchRelatives: false });
      const ax = nodes.find(item => item.backendDOMNodeId === node.backendNodeId);
      expect(ax.ignored).toBe(false); expect(ax.role.value).toBe('alert');
      const properties = Object.fromEntries((ax.properties || []).map(item => [item.name, item.value.value]));
      if (live === 'assertive') expect(properties.live).toBe('assertive'); else expect(properties.live).toBeUndefined();
      const status = await states.evaluateAll(nodes => nodes.map(item => ({ text: item.textContent, name: item.getAttribute('aria-label'), live: item.getAttribute('aria-live') })));
      expect(status).toHaveLength(3);
      for (const item of status) expect(item.name).toBe(item.text);
      if (pending) expect(status[owners.indexOf(owner)].text).toMatch(pendingName);
      frames.push({ label, owner, id, pending, dom, ax: { role: ax.role.value, properties, backendDOMNodeId: ax.backendDOMNodeId }, status });
      return alert;
    };
    try {
      await settled(); await expect(rows).toHaveCount(50); await expect(stop).toBeEnabled();
      const initialRows = await rows.locator('strong').allTextContents();
      await page.evaluate(() => {
        window.__warningMutations = [];
        const region = document.querySelector('.ai-history');
        window.__warningObserver = new MutationObserver(records => {
          for (const record of records) if (record.type === 'childList') {
            for (const node of record.removedNodes) if (node.nodeType === 1 && node.matches('p[role="alert"]')) window.__warningMutations.push({ type: 'removed', owner: node.dataset.pollFailureOwner, text: node.textContent });
          }
        });
        window.__warningObserver.observe(region, { childList: true, subtree: true });
      });
      for (const owner of owners) {
        const message = `Owned ${owner} delivery unavailable`;
        fault = { owner, message, id: `${owner}-first` };
        await page.clock.runFor(5000); await settled();
        let alert = await observe('first-failure', owner, 'assertive', fault.id);
        expect(await rows.locator('strong').allTextContents()).toEqual(initialRows);
        if (owner === 'details') await expect(stop).toBeDisabled(); else await expect(stop).toBeEnabled();

        held = { [owner]: gate() }; gates.push(held[owner]); fault = { owner, message, id: `${owner}-second` };
        const beforePoll = calls.filter(call => call.owner).length;
        await page.clock.runFor(5000);
        await expect(states.nth(owners.indexOf(owner))).toContainText(owner === 'history' ? 'Refreshing history' : `Refreshing run ${owner}`);
        await observe('same-failure-slow-retry', owner, 'off', `${owner}-first`, true);
        await outcome.focus();
        await expect.poll(() => calls.filter(call => call.owner).length).toBe(beforePoll + 3);
        await page.clock.runFor(10000); expect(calls.filter(call => call.owner).length).toBe(beforePoll + 3);
        held[owner].release(); held = {}; await settled();
        alert = await observe('same-failure-new-id', owner, 'off', fault.id);
        await expect(alert).not.toContainText(`${owner}-first`); await expect(outcome).toBeFocused();
        expect(await page.evaluate(key => window.__warningMutations.filter(record => record.owner === key), owner)).toEqual([]);

        // Copy the actual latest ID without a request or Retry/Stop command.
        await page.evaluate(() => {
          window.__diagnosticCopies = [];
          Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { window.__diagnosticCopies.push(value); } } });
        });
        const readsBeforeCopy = calls.length; const copy = alert.getByRole('button', { name: 'Copy diagnostic ID', exact: true });
        await copy.focus(); await page.keyboard.press('Enter');
        await expect.poll(() => page.evaluate(() => window.__diagnosticCopies)).toEqual([fault.id]);
        expect(calls).toHaveLength(readsBeforeCopy);
        fault = { owner, message: `Changed ${owner} delivery failure`, id: `${owner}-changed` };
        await page.clock.runFor(5000); await settled();
        alert = await observe('changed-failure', owner, 'assertive', fault.id);
        await expect(alert).toContainText(fault.message);
        await expect(alert.getByRole('button', { name: 'Copy diagnostic ID', exact: true })).toHaveAttribute('aria-busy', 'false');
        await expect(alert.getByRole('status', { name: /Diagnostic ID copy/ })).toHaveCount(0);
        await expectWholeWords(alert, 4);
        const geometry = await alert.evaluate(node => ({ width: node.clientWidth, scroll: node.scrollWidth,
          font: getComputedStyle(node).fontSize, main: [document.querySelector('main').clientWidth, document.querySelector('main').scrollWidth] }));
        expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1); expect(geometry.main[1]).toBeLessThanOrEqual(geometry.main[0] + 1);
        expect(geometry.font).toBe(`${16 * scale}px`); frames.push({ label: 'geometry', owner, geometry });
        if (width === 320 && scale === 2) { await mkdir(evidence, { recursive: true }); await alert.scrollIntoViewIfNeeded(); await alert.screenshot({ path: `${evidence}/${info.project.name}-${owner}-error.png` }); }

        // Explicit retry clears prior failure and treats a repeated error as new.
        held = { [owner]: gate() }; gates.push(held[owner]);
        fault = { owner, message: fault.message, id: `${owner}-explicit` };
        const explicitStart = calls.length;
        await key(owner === 'history' ? 'Refresh history' : `Retry run ${owner}`);
        await expect(history.getByRole('alert')).toHaveCount(0);
        await expect(states.nth(owners.indexOf(owner))).toHaveAttribute('aria-live', 'polite');
        await expect.poll(() => calls.slice(explicitStart).filter(call => call.owner).length).toBe(owner === 'history' ? 3 : owner === 'details' ? 2 : 1);
        expect(calls.slice(explicitStart).filter(call => call.owner).map(call => call.owner)).toEqual(owner === 'history' ? owners : owner === 'details' ? ['details', 'items'] : ['items']);
        await page.evaluate(key => { delete window.__pollFailureOwners[key]; }, owner);
        held[owner].release(); held = {}; await settled();
        await observe('explicit-same-failure', owner, 'assertive', fault.id);
        fault = { owner, message: fault.message, id: `${owner}-repeated` };
        await page.clock.runFor(5000); await settled();
        await observe('after-explicit-repeat', owner, 'off', fault.id);
        fault = null; await page.clock.runFor(5000); await settled();
        await expect(history.getByRole('alert')).toHaveCount(0);
        expect(await states.nth(owners.indexOf(owner)).getAttribute('aria-live')).toBe('polite');
        await expect(stop).toBeEnabled(); expect(await rows.locator('strong').allTextContents()).toEqual(initialRows);
        await page.clock.runFor(5000); await settled();
        await expect(states.nth(owners.indexOf(owner))).toHaveAttribute('aria-live', 'off');
        frames.push({ label: 'recovered-and-quiet', owner, status: await states.allTextContents() });
        await page.evaluate(key => { delete window.__pollFailureOwners[key]; }, owner);
      }

      // Remove a selected owner during an actual captured automatic failure.
      fault = { owner: 'items', message: 'Removed run delivery failure', id: 'removed-id' };
      held = { items: gate() }; gates.push(held.items); await page.clock.runFor(5000);
      await expect(states.nth(2)).toContainText('Refreshing run items');
      await inspection.getByRole('link', { name: 'Close run details' }).click();
      held.items.release(); held = {}; fault = null; deliveredStatus = null;
      await expect(inspection).toHaveCount(0); await expect(history.getByRole('alert')).toHaveCount(0);
      await history.getByRole('link', { name: 'owned-empty-run', exact: true }).click();
      const empty = history.getByRole('region', { name: 'Inspect run owned-empty-run' });
      await expect(empty.getByRole('status', { name: 'No failed run items match this outcome.' })).toBeVisible();
      await expect(empty.getByRole('heading', { name: 'Run details: owned-empty-run' })).toBeFocused();
      await empty.getByRole('link', { name: 'Close run details' }).click();
      await history.getByRole('link', { name: runId, exact: true }).click(); await settled();
      await expect(history.getByRole('alert')).toHaveCount(0); await page.reload(); await settled(); await expect(rows).toHaveCount(50);
      await routes.remove();
      const after = await get('/api/test/ai-history-response-state'); expect(after).toEqual(before);
      expect(await get(`/api/ai/runs/${runId}?include_job_ids=false&include_excluded_job_ids=false`)).toEqual(actual);
      expect(commands).toEqual([]); expect(errors).toEqual([]);
      await mkdir(evidence, { recursive: true });
      await writeFile(`${evidence}/native-${info.project.name}-${width}-${scale}.json`, JSON.stringify({ before, after, calls, commands, errors, frames,
        warningMutations: await page.evaluate(() => window.__warningMutations || []) }, null, 2) + '\n');
    } finally { for (const value of gates) value.release(); }
  });
}
