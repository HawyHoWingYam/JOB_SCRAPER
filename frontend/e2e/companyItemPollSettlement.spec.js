import { expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { test } from './routeLifecycle';
import { expectWholeWords } from './textGeometryAssertions';

const api = process.env.COMPANY_ITEM_SETTLEMENT_API;
const evidence = process.env.COMPANY_ITEM_SETTLEMENT_RESEARCH;
function gate() { let release; const wait = new Promise(resolve => { release = resolve; }); return { wait, release }; }

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Company item reads settle before polls at ${width}/${scale * 100}%`, async ({ page, request, routes }, info) => {
    test.skip(!api || !evidence, 'Requires task-owned public HTTP/PG fixture');
    const get = async path => { const response = await request.get(`${api}${path}`); expect(response.status()).toBe(200); return response.json(); };
    const actual = await get('/api/companies/enrichment-runs/current');
    expect(actual.status).toBe('completed_with_failures');
    const before = await get('/api/test/company-run-state'); expect(Object.keys(before)).toHaveLength(44);
    const calls = [], errors = [], commands = [], records = [], gates = [];
    let running = false, holdItems = null, itemFailure = null;
    const statusPath = `/api/companies/enrichment-runs/${actual.id}`;
    const exactReads = () => calls.filter(call => call.path === statusPath).length;
    const itemReads = () => calls.filter(call => call.path.startsWith(`${statusPath}/items?`));
    const hold = () => { holdItems = gate(); gates.push(holdItems); return holdItems; };
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const req = route.request(), url = new URL(req.url()), path = url.pathname + url.search;
      const isItem = url.pathname === `${statusPath}/items`, held = isItem ? holdItems : null;
      const failure = isItem ? itemFailure : null, deliveredRunning = running;
      const record = { path, method: req.method(), held: Boolean(held), failure, deliveredRunning };
      calls.push(record);
      if (req.method() !== 'GET') { commands.push(path); await route.abort(); return; }
      const response = await route.fetch({ url: `${api}${path}`, maxRetries: 0 }); expect(response.status()).toBe(200);
      if (held) await held.wait;
      const isRun = url.pathname === statusPath || url.pathname.endsWith('/enrichment-runs/current');
      const payload = isRun && deliveredRunning ? { ...await response.json(), status: 'running' } : null;
      try {
        if (failure) await route.fulfill({ response, status: 503, headers: { 'content-type': 'application/json', 'x-request-id': 'owned-company-item-failure' }, json: { detail: failure } });
        else if (payload) await route.fulfill({ response, json: payload });
        else await route.fulfill({ response });
      } catch (error) {
        if (!/closed|canceled|cancelled|aborted|Invalid Interception/i.test(error.message)) throw error;
        record.obsoleteDelivery = true;
      }
      record.drained = true;
    });
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(value => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${value * 100}%`;
    }, { once: true }), scale);
    await page.clock.install({ time: new Date('2026-10-12T00:00:00Z') });
    const refresh = page.getByRole('button', { name: /Refresh(ing)? run status/, exact: false });
    const card = page.getByRole('button', { name: 'Open details for Saved Company 29 香港', exact: true });
    const draft = page.getByRole('textbox', { name: 'Search companies', exact: true });
    const snapshot = async label => records.push({ label, exactReads: exactReads(), itemReads: itemReads().length,
      refreshBusy: await refresh.getAttribute('aria-busy'), card: await card.textContent() });
    const visibility = async hidden => page.evaluate(value => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    try {
      await page.goto('/#companies'); await page.getByLabel('Status', { exact: true }).selectOption('all');
      await expect(card).toContainText('Failed'); await expect(refresh).toHaveAttribute('aria-busy', 'false');
      await expect(draft).toBeEnabled(); await draft.fill('Later unapplied Company draft');
      // Let the lazy view mount before freezing timers for cadence assertions.
      await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 100));
      running = true; const first = hold(); const beforeHeld = itemReads().length;
      await refresh.focus(); await page.keyboard.press('Enter');
      await expect(draft).toBeDisabled(); await expect.poll(() => itemReads().length).toBeGreaterThan(beforeHeld);
      await expect(refresh).toHaveAttribute('aria-busy', 'true');
      await card.focus();
      const initialExact = exactReads(), initialItems = itemReads().length;
      await page.clock.runFor(6000); expect(exactReads()).toBe(initialExact); expect(itemReads()).toHaveLength(initialItems);
      await expect(card).toBeFocused(); await expect(draft).toHaveValue('Later unapplied Company draft'); await expect(card).toContainText('Failed'); await snapshot('initial-slow-read');
      await visibility(true); await page.clock.runFor(4000); await visibility(false);
      await page.clock.runFor(4000); expect(exactReads()).toBe(initialExact); expect(itemReads()).toHaveLength(initialItems);
      await snapshot('visible-resume-deferred');
      const second = hold(); first.release();
      await expect(card).toContainText('Failed'); await expect.poll(exactReads).toBe(initialExact + 1);
      await expect.poll(() => itemReads().length).toBe(initialItems + 1);
      await page.clock.runFor(6000); expect(exactReads()).toBe(initialExact + 1); expect(itemReads()).toHaveLength(initialItems + 1);
      await expect(card).toBeFocused(); await snapshot('slow-resume-items');
      holdItems = null; second.release(); await expect(refresh).toHaveAttribute('aria-busy', 'false');
      await expect(card).toContainText('Failed');
      await card.click(); const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText('Saved useful description for Saved Company 29 香港.');
      await expect(dialog).toContainText('Saved failure evidence remains available.');
      await page.keyboard.press('Escape'); await expect(card).toBeFocused();

      itemFailure = 'Owned slow Company item delivery unavailable';
      await page.clock.runFor(1999); expect(exactReads()).toBe(initialExact + 1);
      await page.clock.runFor(1); await expect(page.getByRole('alert')).toContainText(itemFailure);
      await expect(refresh).toHaveAttribute('aria-busy', 'false'); await expect(card).toContainText('Failed');
      await expect(page.getByRole('alert')).toContainText('owned-company-item-failure');
      await snapshot('item-failure-keeps-saved-outcome');
      itemFailure = null;
      const timeout = hold(); const exactBeforeTimeout = exactReads();
      await page.clock.runFor(2000); await expect(refresh).toHaveAttribute('aria-busy', 'true');
      await expect.poll(exactReads).toBe(exactBeforeTimeout + 1);
      const timeoutItems = itemReads().length;
      await page.clock.runFor(14999); expect(exactReads()).toBe(exactBeforeTimeout + 1); expect(itemReads()).toHaveLength(timeoutItems);
      await page.clock.runFor(1); await expect(page.getByRole('alert')).toContainText('timed out');
      await expect(refresh).toHaveAttribute('aria-busy', 'false'); await expect(card).toContainText('Failed');
      await snapshot('actual-client-deadline-releases-poll');
      holdItems = null; timeout.release();
      await page.clock.runFor(2000); await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(refresh).toHaveAttribute('aria-busy', 'false'); await expect(card).toContainText('Failed');
      await snapshot('next-poll-recovers');

      // A real accepted-list scope change must still cancel obsolete items.
      itemFailure = 'Obsolete prior-page failure'; const oldPage = hold();
      await page.clock.runFor(2000); await expect(refresh).toHaveAttribute('aria-busy', 'true');
      const oldItems = itemReads().length;
      itemFailure = null; const newPage = hold();
      await page.getByRole('button', { name: 'Next', exact: true }).click();
      const pageTwo = page.getByRole('button', { name: 'Open details for Saved Company 04 香港', exact: true });
      await expect(pageTwo).toBeVisible(); await expect.poll(() => itemReads().length).toBe(oldItems + 1);
      oldPage.release(); await expect.poll(() => calls.filter(call => call.failure === 'Obsolete prior-page failure').every(call => call.drained)).toBe(true);
      await expect(page.getByRole('alert')).toHaveCount(0); await expect(refresh).toHaveAttribute('aria-busy', 'true');
      const exactPageTwo = exactReads(); await page.clock.runFor(6000); expect(exactReads()).toBe(exactPageTwo);
      holdItems = null; newPage.release(); await expect(refresh).toHaveAttribute('aria-busy', 'false');
      await expect(pageTwo).toContainText('AI Ready'); await expect(draft).toHaveValue('Later unapplied Company draft');
      records.push({ label: 'accepted-list-scope-replacement', exactReads: exactReads(), itemReads: itemReads().length });
      running = false; await page.clock.runFor(2000); await expect(draft).toBeEnabled();
      await draft.fill('No matching saved Company'); await draft.press('Enter');
      await expect(page.getByText('No companies matched the current query.', { exact: true })).toBeVisible();
      const emptyItemReads = itemReads().length, emptyExact = exactReads();
      running = true; await refresh.focus(); await page.keyboard.press('Enter');
      await expect(draft).toBeDisabled(); const emptyRunningExact = exactReads();
      expect(emptyRunningExact).toBe(emptyExact + 1);
      await page.clock.runFor(2000); await expect.poll(exactReads).toBe(emptyRunningExact + 1); expect(itemReads()).toHaveLength(emptyItemReads);
      records.push({ label: 'empty-scope-still-polls', exactReads: exactReads(), itemReads: itemReads().length });
      running = false; await page.clock.runFor(2000); await expect(draft).toBeEnabled();
      await draft.fill(''); await draft.press('Enter'); await expect(card).toContainText('Failed');
      await expect(page.getByRole('status', { name: 'Latest Company run' })).toContainText('2 succeeded, 1 failed');
      await expect(refresh).toHaveAttribute('aria-busy', 'false');
      const terminalExact = exactReads(); await page.clock.runFor(6000); expect(exactReads()).toBe(terminalExact);
      await expectWholeWords(refresh, 4); const geometry = await refresh.evaluate(node => ({ font: getComputedStyle(node).fontSize,
        width: node.clientWidth, scroll: node.scrollWidth, main: [document.querySelector('main').clientWidth, document.querySelector('main').scrollWidth] }));
      expect(geometry.main[1]).toBeLessThanOrEqual(geometry.main[0] + 1); expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
      if (width === 320 && scale === 2) { await mkdir(evidence, { recursive: true }); await refresh.scrollIntoViewIfNeeded(); await refresh.screenshot({ path: `${evidence}/${info.project.name}-settled-refresh.png` }); }
      await card.click(); await expect(dialog).toContainText('Saved useful description'); await page.keyboard.press('Escape'); await expect(card).toBeFocused();
      await page.clock.resume();
      await page.reload(); await page.getByLabel('Status', { exact: true }).selectOption('all');
      await expect(card).toContainText('Failed'); await expect(refresh).toHaveAttribute('aria-busy', 'false');
      await routes.remove(); const after = await get('/api/test/company-run-state'); expect(after).toEqual(before);
      expect(await get('/api/companies/enrichment-runs/current')).toEqual(actual);
      expect(commands).toEqual([]); expect(errors).toEqual([]);
      await mkdir(evidence, { recursive: true }); await writeFile(`${evidence}/native-${info.project.name}-${width}-${scale}.json`, JSON.stringify({ before, after, actual, calls, records, commands, errors, geometry }, null, 2) + '\n');
    } finally { for (const held of gates) held.release(); }
  });
}
