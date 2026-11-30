import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { harness, initialScope } from './literalJobBrowserHarness';
import { expectWholeWords } from './textGeometryAssertions';
import { installLocalStorageFaults, readRawLocalStorage, setLocalStorageFault } from './browserLocalStorageFaults';

const key = 'job-browser-search-history:v1';
const entry = mode => ({ scope: initialScope, retrieval_mode: mode, submitted_at: '2026-10-10T00:00:00.000Z' });

async function installHistory(page, { mode = 'lexical', fault = '', raw = JSON.stringify({ version: 1, entries: [entry(mode)] }) } = {}) {
  await installLocalStorageFaults(page, { key, raw, fault, seedKey: 'history-persistence-seeded' });
}

const rawHistory = page => readRawLocalStorage(page, key);
const setFault = setLocalStorageFault;
const history = page => page.locator('details.recent-searches').filter({ has: page.getByText('Recent searches', { exact: true }) });
const error = page => page.getByRole('alert', { name: 'Recent search history', exact: true });
const retry = page => page.getByRole('button', { name: 'Retry recent searches', exact: true });
const clear = page => page.getByRole('button', { name: 'Clear history', exact: true });

async function checkpoint(page, h, label) {
  const region = history(page);
  const controls = await region.getByRole('button').evaluateAll(buttons => buttons.map(button => {
    const rect = button.getBoundingClientRect();
    return { name: button.textContent.trim(), width: rect.width, height: rect.height };
  }));
  const data = await h.record(label, { history: {
    raw: await rawHistory(page), session: await h.stored(), hash: new URL(page.url()).hash,
    draft: await h.input.inputValue(), mode: await page.getByLabel('Search mode', { exact: true }).inputValue(),
    summary: await region.locator('.recent-searches-count').textContent(),
    entries: await region.locator('.recent-search-item').allTextContents(),
    error: await error(page).count() ? await error(page).textContent() : null,
    reads: h.reads.length, searches: h.searches().length, controls,
  } });
  await expectWholeWords(region.locator('summary'), 4);
  for (const control of controls) {
    expect(control.width, `${control.name} width`).toBeGreaterThanOrEqual(44);
    expect(control.height, `${control.name} height`).toBeGreaterThanOrEqual(44);
  }
  for (const control of await region.getByRole('button').all()) await expectWholeWords(control, 4);
  return data;
}

for (const kind of ['setItem', 'removeItem', 'clear-focus']) {
  test(`History persistence baseline ${kind}`, async ({ page, routes }, info) => {
    await installHistory(page);
    const h = await harness(page, routes, info);
    try {
      await history(page).locator('summary').click(); const original = await rawHistory(page);
      if (kind === 'setItem') {
        await setFault(page, kind); await h.input.fill('100%');
        await page.getByRole('button', { name: 'New search', exact: true }).click(); await h.ready(2);
        await h.record('write-failure');
        expect(await rawHistory(page)).toBe(original);
        await expect(history(page).locator('.recent-searches-count')).toHaveText('1 previously loaded');
        await expect(error(page)).toContainText('could not be saved');
      } else {
        if (kind === 'removeItem') await setFault(page, kind);
        await clear(page).focus(); await page.keyboard.press('Enter'); await h.record(kind);
        if (kind === 'removeItem') {
          expect(await rawHistory(page)).toBe(original);
          await expect(history(page).locator('.recent-search-item')).toHaveCount(1);
          await expect(error(page)).toContainText('could not be cleared');
          await expect(clear(page)).toBeFocused();
        } else {
          expect(await rawHistory(page)).toBeNull();
          await expect(history(page).locator('summary')).toBeFocused();
        }
      }
      await h.finish();
    } finally { h.release(); }
  });
}

for (const mode of ['lexical', 'semantic', 'hybrid']) for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`History persistence workflow ${mode} ${width}px ${scale * 100}%`, async ({ page, routes }, info) => {
    await installHistory(page, { mode });
    const h = await harness(page, routes, info, { width, scale, mode });
    try {
      const region = history(page), summary = region.locator('summary'); await summary.click();
      const original = await rawHistory(page); await expect(region.locator('.recent-searches-count')).toHaveText('1 saved locally');
      const initialReads = h.reads.length, initialSession = await h.stored();
      await region.locator('.recent-search-item').click();
      await expect(page.getByRole('region', { name: 'Restored search draft', exact: true })).toContainText('Layer 2: Text: Python');
      expect(h.reads).toHaveLength(initialReads); expect(await h.stored()).toBe(initialSession);
      await setFault(page, 'setItem'); await h.input.fill('100%');
      await page.getByRole('button', { name: 'New search', exact: true }).focus(); await page.keyboard.press('Enter'); await h.ready(2);
      await expect(error(page)).toContainText('could not be saved');
      await expect(region.locator('.recent-searches-count')).toHaveText('1 previously loaded');
      expect(await rawHistory(page)).toBe(original); await checkpoint(page, h, 'failed-write-accepted-results');
      await region.locator('.recent-search-item').click(); await h.input.fill('Later unapplied Rust');
      const accepted = await h.stored(), hash = new URL(page.url()).hash;
      const reads = h.reads.length; await retry(page).focus(); await page.keyboard.press('Space');
      await expect(summary).toBeFocused(); await expect(error(page)).toHaveCount(0);
      expect(await rawHistory(page)).toBe(original); expect(h.reads).toHaveLength(reads);
      await expect(region.locator('.recent-searches-count')).toHaveText('1 saved locally');
      await checkpoint(page, h, 'read-retry-does-not-replay-write');
      await setFault(page, 'removeItem'); await clear(page).focus(); await page.keyboard.press('Enter');
      await expect(error(page)).toContainText('could not be cleared'); await expect(clear(page)).toBeFocused();
      expect(await rawHistory(page)).toBe(original); await checkpoint(page, h, 'failed-clear-retains-history');
      await setFault(page, 'getItem'); await retry(page).focus(); await page.keyboard.press('Enter');
      await expect(error(page)).toContainText('could not be loaded'); await expect(retry(page)).toBeFocused();
      await expect(region.locator('.recent-search-item')).toHaveCount(1); await checkpoint(page, h, 'failed-read-retains-history');
      await setFault(page, ''); await retry(page).focus(); await page.keyboard.press('Space');
      await expect(summary).toBeFocused(); await expect(error(page)).toHaveCount(0);
      await clear(page).focus(); await page.keyboard.press('Enter');
      await expect(summary).toBeFocused(); expect(await rawHistory(page)).toBeNull();
      await expect(page.getByRole('status', { name: 'Recent search history', exact: true })).toContainText('cleared');
      expect(h.reads).toHaveLength(reads); expect(await h.stored()).toBe(accepted); expect(new URL(page.url()).hash).toBe(hash);
      await expect(h.input).toHaveValue('Later unapplied Rust'); await checkpoint(page, h, 'clear-acknowledged');
      await h.exportRows(2);
      const opener = page.getByRole('button', { name: 'View Percent literal at Literal Search Company 中文', exact: true });
      await opener.click(); await expect(page.getByRole('dialog')).toContainText('100% uptime');
      await page.keyboard.press('Escape'); await expect(opener).toBeFocused(); await expect(h.input).toHaveValue('Later unapplied Rust');
      await h.input.fill('100%'); await page.getByRole('button', { name: 'New search', exact: true }).focus(); await page.keyboard.press('Enter');
      await h.ready(2); await expect(region.locator('.recent-searches-count')).toHaveText('1 saved locally');
      const saved = JSON.parse(await rawHistory(page)); expect(saved.entries).toHaveLength(1);
      expect(saved.entries[0].retrieval_mode).toBe(mode);
      expect(saved.entries[0].scope.layers.map(layer => [layer.client_id, layer.text_expression])).toEqual([
        ['literal-root', '100%'], ['meaning-refine', 'Python'],
      ]);
      await checkpoint(page, h, 'explicit-search-saves-after-recovery');
      const calls = h.searches().length, persisted = await rawHistory(page); await region.locator('.recent-search-item').click();
      await expect(h.input).toHaveValue('100%'); await expect(page.getByRole('region', { name: 'Restored search draft', exact: true })).toContainText('100%');
      expect(h.searches()).toHaveLength(calls); expect(await rawHistory(page)).toBe(persisted);
      await page.reload(); await h.ready(2); await history(page).locator('summary').click();
      expect(await rawHistory(page)).toBe(persisted); await expect(history(page).locator('.recent-search-item')).toHaveCount(1);
      await checkpoint(page, h, 'reload-retains-acknowledged-history'); await h.finish();
    } finally { h.release(); }
  });
}

for (const { width, scale } of [{ width: 1366, scale: 1 }, { width: 320, scale: 2 }]) {
  for (const kind of ['window', 'getItem', 'parse', 'version', 'missing']) {
    test(`History initial ${kind} ${width}px ${scale * 100}%`, async ({ page, routes }, info) => {
      const raw = kind === 'parse' ? '{invalid' : kind === 'version' ? JSON.stringify({ version: 2, entries: [] })
        : kind === 'missing' ? null : JSON.stringify({ version: 1, entries: [entry('lexical')] });
      await installHistory(page, { raw, fault: ['window', 'getItem'].includes(kind) ? kind : '' });
      const h = await harness(page, routes, info, { width, scale });
      try {
        const region = history(page), summary = region.locator('summary'); await summary.click();
        if (kind === 'missing') {
          await expect(region.locator('.recent-searches-count')).toHaveText('None yet'); await expect(error(page)).toHaveCount(0);
          await expect(region).toContainText('No submitted searches yet.');
        } else {
          await expect(region.locator('.recent-searches-count')).toHaveText('Unavailable'); await expect(error(page)).toContainText('could not be loaded');
          await expect(region.getByText('No submitted searches yet.', { exact: true })).toHaveCount(0);
          await checkpoint(page, h, 'initial-history-unavailable');
          const calls = h.reads.length, session = await h.stored();
          if (['window', 'getItem'].includes(kind)) { await setFault(page, ''); await retry(page).focus(); await page.keyboard.press('Enter'); }
          else { await clear(page).focus(); await page.keyboard.press('Space'); }
          await expect(summary).toBeFocused(); await expect(error(page)).toHaveCount(0);
          expect(h.reads).toHaveLength(calls); expect(await h.stored()).toBe(session);
          expect(await rawHistory(page)).toBe(['window', 'getItem'].includes(kind) ? raw : null);
        }
        await checkpoint(page, h, 'initial-history-recovered'); await h.exportRows(1); await h.finish();
      } finally { h.release(); }
    });
  }
  for (const action of ['retry', 'clear']) {
    test(`History unfocused ${action} ${width}px ${scale * 100}%`, async ({ page, routes }, info) => {
      await installHistory(page, { fault: action === 'retry' ? 'getItem' : '' });
      const h = await harness(page, routes, info, { width, scale });
      try {
        await history(page).locator('summary').click(); await h.input.fill('Later untouched draft');
        await setFault(page, ''); const calls = h.reads.length;
        await h.input.focus(); await (action === 'retry' ? retry(page) : clear(page)).evaluate(button => button.click());
        await expect(h.input).toBeFocused(); await expect(h.input).toHaveValue('Later untouched draft'); expect(h.reads).toHaveLength(calls);
        await expect(error(page)).toHaveCount(0); await checkpoint(page, h, 'unfocused-local-recovery'); await h.finish();
      } finally { h.release(); }
    });
  }
}
