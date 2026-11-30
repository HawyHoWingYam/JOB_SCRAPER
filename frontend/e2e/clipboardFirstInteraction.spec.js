import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { installClipboard } from './diagnosticClipboard.js';

for (const owner of ['diagnostic', 'run']) for (const action of ['pointer', 'Enter', 'Space']) {
  test(`First visible ${owner} copy ${action}`, async ({ page, context }, info) => {
    const evidence = process.env.CLIPBOARD_READINESS_EVIDENCE_DIR;
    if (!evidence) throw Error('Use the owned clipboard readiness runner');
    await mkdir(evidence, { recursive: true });
    const browser = await installClipboard(page, context);
    const errors = [], requests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', req => { if (new URL(req.url()).pathname.startsWith('/api/')) requests.push(req.url()); });
    await page.addInitScript(() => {
      const gate = { commits: 0, active: true, held: [], painted: 0, passiveRuns: 0, events: [], layoutMs: 0,
        release() { this.active = false; for (const post of this.held.splice(0)) post(); },
        afterCommit() {
          this.commits += 1;
          // Force the installed Scheduler's 5ms host yield after committed DOM;
          // then retain its exact subsequent posted task until explicit release.
          const start = performance.now();
          while (performance.now() - start < 7) { /* controlled layout work */ }
          this.layoutMs = performance.now() - start;
          requestAnimationFrame(() => { this.painted = 1; requestAnimationFrame(() => { this.painted = 2; }); });
        } };
      window.__clipboardReadiness = gate;
      const NativeChannel = window.MessageChannel;
      window.MessageChannel = function () {
        const channel = new NativeChannel();
        const post = channel.port2.postMessage.bind(channel.port2);
        channel.port2.postMessage = (...args) => {
          if (gate.active && gate.commits > 0) gate.held.push(() => post(...args));
          else post(...args);
        };
        return channel;
      };
      window.MessageChannel.prototype = NativeChannel.prototype;
      document.addEventListener('click', event => {
        const label = event.target.closest('button')?.getAttribute('aria-label');
        if (label?.startsWith('Copy ')) gate.events.push({ label, trusted: event.isTrusted });
      }, true);
    });
    const identity = owner === 'run' ? '00000000-0000-4000-8000-000000000173' : 'first-visible-diagnostic-173';
    const name = owner === 'run' ? `Copy run UUID ${identity}` : 'Copy diagnostic ID';
    const button = page.getByRole('button', { name, exact: true });
    const stem = `${info.project.name}-${owner}-${action}`;
    try {
      await page.goto('/e2e/fixtures/clipboardReadinessHarness.html?owner=' + owner);
      await expect(button).toBeVisible();
      await expect.poll(() => page.evaluate(() => ({ committed: window.__clipboardReadiness.commits,
        held: window.__clipboardReadiness.held.length, painted: window.__clipboardReadiness.painted,
        passiveRuns: window.__clipboardReadiness.passiveRuns })))
        .toEqual({ committed: 1, held: 1, painted: 2, passiveRuns: 0 });
      const before = await page.evaluate(() => ({ committed: window.__clipboardReadiness.commits,
        held: window.__clipboardReadiness.held.length, painted: window.__clipboardReadiness.painted,
        passiveRuns: window.__clipboardReadiness.passiveRuns }));
      await expect(button).toHaveAttribute('aria-busy', 'false');
      if (action === 'pointer') await button.click();
      else { await button.focus(); await page.keyboard.press(action); }
      const first = await page.evaluate(() => ({ calls: [...window.__diagnosticCopy.calls],
        events: [...window.__clipboardReadiness.events], held: window.__clipboardReadiness.held.length,
        layoutMs: window.__clipboardReadiness.layoutMs }));
      await page.screenshot({ path: path.join(evidence, stem + '-first.png') });
      await page.evaluate(() => window.__clipboardReadiness.release());
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      expect(await page.evaluate(() => window.__clipboardReadiness.passiveRuns)).toBe(1);
      if (first.calls.length === 0) await button.click();
      await expect(page.getByRole('status')).toContainText(owner === 'run' ? `Copied run UUID ${identity}.` : 'Copied');
      const clipboardText = await page.evaluate(() => window.__diagnosticCopy.read());
      expect(clipboardText).toBe(identity);
      const result = { browser, owner, action, before, first, clipboardText, errors, requests,
        calls: await page.evaluate(() => window.__diagnosticCopy.calls) };
      await writeFile(path.join(evidence, stem + '-result.json'), JSON.stringify(result, null, 2));
      expect(errors).toEqual([]); expect(requests).toEqual([]);
      expect(first.events).toEqual([{ label: name, trusted: true }]);
      expect(first.calls).toEqual([identity]);
    } finally { await page.evaluate(() => window.__clipboardReadiness?.release()); }
  });
}
