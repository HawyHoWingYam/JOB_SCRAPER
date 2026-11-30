import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { harness, initialScope } from './literalJobBrowserHarness';
import { expectWholeWords } from './textGeometryAssertions';
import { installLocalStorageFaults, readRawLocalStorage, replaceRawLocalStorage, setLocalStorageFault } from './browserLocalStorageFaults';

const key = 'job-browser-saved-searches:v1';
const historyKey = 'job-browser-search-history:v1';
const savedEntry = (mode = 'lexical', index = 0) => ({ id: `named-fixture-${index}`,
  name: index ? `Saved criterion ${index}` : 'Daily criteria 中文', scope: initialScope,
  retrieval_mode: mode, saved_at: '2026-10-10T00:00:00.000Z', date_policy: 'fixed', ordering: 'server_default' });
const payload = (mode = 'lexical', count = 1) => JSON.stringify({ version: 1, entries: Array.from({ length: count }, (_, index) => savedEntry(mode, index)) });
const saved = page => page.locator('details.saved-searches');
const nameInput = page => saved(page).getByLabel('Search name', { exact: true });
const retry = page => saved(page).getByRole('button', { name: 'Retry saved searches', exact: true });
const error = page => saved(page).getByRole('alert', { name: 'Saved searches', exact: true });
const save = page => saved(page).getByRole('button', { name: 'Save named search', exact: true });
const remove = (page, name) => saved(page).getByRole('button', { name: `Remove saved search ${name}`, exact: true });
const restore = (page, name) => saved(page).getByRole('button', { name: `Restore ${name}`, exact: false });
const raw = page => readRawLocalStorage(page, key);

async function installNamed(page, { mode = 'lexical', fault = '', raw = payload(mode) } = {}) {
  await installLocalStorageFaults(page, { key, raw, fault, seedKey: 'named-storage-seeded' });
}

async function checkpoint(page, h, label) {
  const region = saved(page);
  const controls = await region.getByRole('button').evaluateAll(buttons => buttons.map(button => {
    const rect = button.getBoundingClientRect();
    return { name: button.getAttribute('aria-label') || button.textContent.trim(), width: rect.width, height: rect.height };
  }));
  const data = await h.record(label, { named: {
    raw: await raw(page), historyRaw: await readRawLocalStorage(page, historyKey),
    session: await h.stored(), hash: new URL(page.url()).hash, draft: await h.input.inputValue(),
    mode: await page.getByLabel('Search mode', { exact: true }).inputValue(), name: await nameInput(page).inputValue(),
    source: await region.locator('.saved-search-source input:checked').inputValue(),
    summary: await region.locator('.saved-searches-count').textContent(),
    entries: await region.locator('.recent-search-item').allTextContents(),
    error: await error(page).count() ? await error(page).textContent() : null,
    reads: h.reads.length, searches: h.searches().length, controls,
  } });
  await expectWholeWords(region.locator('summary'), 4);
  for (const control of controls) {
    expect(control.width, `${control.name} width`).toBeGreaterThanOrEqual(44);
    expect(control.height, `${control.name} height`).toBeGreaterThanOrEqual(44);
  }
  for (const button of await region.getByRole('button').all()) await expectWholeWords(button, 4);
  return data;
}

for (const kind of ['unknown', 'retained', 'retry-focus']) {
  test(`Named storage baseline ${kind}`, async ({ page, routes }, info) => {
    await installNamed(page, { fault: kind === 'unknown' ? 'getItem' : '', raw: kind === 'retry-focus' ? '{invalid' : payload() });
    const h = await harness(page, routes, info);
    try {
      await saved(page).locator('summary').click();
      if (kind === 'unknown') {
        await h.record('unknown-named-count'); await expect(saved(page).locator('.saved-searches-count')).toHaveText('Unavailable');
      } else if (kind === 'retained') {
        await setLocalStorageFault(page, 'setItem'); await nameInput(page).fill('Failed candidate'); await save(page).click();
        await h.record('retained-named-count'); await expect(saved(page).locator('.saved-searches-count')).toHaveText('1 previously loaded');
      } else {
        await replaceRawLocalStorage(page, key, payload()); await retry(page).focus(); await page.keyboard.press('Enter');
        await h.record('retry-owned-settlement'); await expect(nameInput(page)).toBeFocused();
      }
      await h.finish();
    } finally { h.release(); }
  });
}

for (const mode of ['lexical', 'semantic', 'hybrid']) for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Named storage workflow ${mode} ${width}px ${scale * 100}%`, async ({ page, routes }, info) => {
    await installNamed(page, { mode }); const h = await harness(page, routes, info, { mode, width, scale });
    try {
      const region = saved(page); await region.locator('summary').click(); const original = await raw(page);
      const peer = JSON.stringify({ version: 1, entries: [{ scope: initialScope, retrieval_mode: mode, submitted_at: '2026-10-10T00:00:00Z' }] });
      await replaceRawLocalStorage(page, historyKey, peer);
      await restore(page, 'Daily criteria 中文').click(); await h.input.fill('100%');
      await expect(page.getByRole('region', { name: 'Restored search draft', exact: true })).toContainText('Layer 2: Text: Python');
      const calls = h.reads.length, session = await h.stored(), hash = new URL(page.url()).hash;
      await setLocalStorageFault(page, 'setItem'); await nameInput(page).fill('New applied criteria'); await save(page).focus(); await page.keyboard.press('Enter');
      await expect(error(page)).toContainText('could not be accessed'); await expect(region.locator('.saved-searches-count')).toHaveText('1 previously loaded');
      expect(await raw(page)).toBe(original); await checkpoint(page, h, 'failed-save-retains-acknowledged-list');
      await retry(page).focus(); await page.keyboard.press('Space'); await expect(nameInput(page)).toBeFocused();
      await expect(error(page)).toHaveCount(0); await expect(region.locator('.saved-searches-count')).toHaveText('1 named locally');
      expect(await raw(page)).toBe(original); await checkpoint(page, h, 'retry-does-not-replay-save');
      await setLocalStorageFault(page, 'getItem'); await save(page).focus(); await page.keyboard.press('Enter');
      await retry(page).focus(); await page.keyboard.press('Enter'); await expect(retry(page)).toBeFocused();
      await expect(region.locator('.recent-search-item')).toHaveCount(1); await checkpoint(page, h, 'failed-read-retains-acknowledged-list');
      await setLocalStorageFault(page, ''); await retry(page).focus(); await page.keyboard.press('Space'); await expect(nameInput(page)).toBeFocused();
      await nameInput(page).fill('DAILY CRITERIA 中文'); await save(page).focus(); await page.keyboard.press('Enter');
      await expect(error(page)).toContainText('already uses this name'); await expect(region.locator('.saved-searches-count')).toHaveText('1 named locally');
      expect(await raw(page)).toBe(original); await checkpoint(page, h, 'duplicate-is-known-validation');
      await nameInput(page).fill('New applied criteria'); await save(page).focus(); await page.keyboard.press('Enter');
      await expect(region.getByRole('status', { name: 'Saved searches', exact: true })).toContainText('Saved “New applied criteria”');
      await expect(nameInput(page)).toHaveValue(''); await expect(region.locator('.saved-searches-count')).toHaveText('2 named locally');
      let entries = JSON.parse(await raw(page)).entries;
      expect(entries[0].scope.layers.map(layer => [layer.client_id, layer.text_expression])).toEqual([
        ['literal-root', 'snake_case'], ['meaning-refine', 'Python'],
      ]);
      await region.getByRole('radio', { name: 'New search draft', exact: true }).check();
      await nameInput(page).fill('Draft criteria'); await save(page).focus(); await page.keyboard.press('Enter');
      await expect(region.getByRole('status', { name: 'Saved searches', exact: true })).toContainText('Saved “Draft criteria”');
      entries = JSON.parse(await raw(page)).entries;
      expect(entries[0].scope.layers.map(layer => [layer.client_id, layer.text_expression])).toEqual([
        ['literal-root', '100%'], ['meaning-refine', 'Python'],
      ]);
      expect(entries[0].retrieval_mode).toBe(mode); await checkpoint(page, h, 'complete-draft-save-acknowledged');
      const beforeRemove = await raw(page); await setLocalStorageFault(page, 'setItem');
      await remove(page, 'New applied criteria').focus(); await page.keyboard.press('Enter');
      await expect(remove(page, 'New applied criteria')).toBeFocused(); await expect(region.locator('.saved-searches-count')).toHaveText('3 previously loaded');
      expect(await raw(page)).toBe(beforeRemove); await checkpoint(page, h, 'failed-removal-retains-entries');
      await setLocalStorageFault(page, ''); await retry(page).focus(); await page.keyboard.press('Space'); await expect(nameInput(page)).toBeFocused();
      expect(await raw(page)).toBe(beforeRemove); await checkpoint(page, h, 'retry-does-not-replay-removal');
      await remove(page, 'New applied criteria').focus(); await page.keyboard.press('Enter'); await expect(nameInput(page)).toBeFocused();
      await expect(region.locator('.saved-searches-count')).toHaveText('2 named locally');
      await checkpoint(page, h, 'explicit-removal-acknowledged');
      expect(h.reads).toHaveLength(calls); expect(await h.stored()).toBe(session); expect(new URL(page.url()).hash).toBe(hash);
      expect(await readRawLocalStorage(page, historyKey)).toBe(peer); await expect(h.input).toHaveValue('100%');
      await restore(page, 'Draft criteria').click(); expect(h.reads).toHaveLength(calls);
      await page.getByRole('button', { name: 'New search', exact: true }).focus(); await page.keyboard.press('Enter'); await h.ready(2);
      expect(h.searches().at(-1).body.scope.layers.map(layer => [layer.client_id, layer.text_expression])).toEqual([
        ['literal-root', '100%'], ['meaning-refine', 'Python'],
      ]);
      await h.exportRows(2);
      const opener = page.getByRole('button', { name: 'View Percent literal at Literal Search Company 中文', exact: true });
      await opener.click(); await expect(page.getByRole('dialog')).toContainText('100% uptime'); await page.keyboard.press('Escape'); await expect(opener).toBeFocused();
      const persisted = await raw(page); await checkpoint(page, h, 'applied-inspected-exported');
      await page.reload(); await h.ready(2); await saved(page).locator('summary').click();
      expect(await raw(page)).toBe(persisted); await expect(saved(page).locator('.saved-searches-count')).toHaveText('2 named locally');
      await checkpoint(page, h, 'reload-retains-acknowledged-names'); await h.finish();
    } finally { h.release(); }
  });
}

for (const { width, scale } of [{ width: 1366, scale: 1 }, { width: 320, scale: 2 }]) {
  for (const kind of ['window', 'getItem', 'parse', 'version', 'missing']) {
    test(`Named storage initial ${kind} ${width}px ${scale * 100}%`, async ({ page, routes }, info) => {
      const original = kind === 'missing' ? null : kind === 'parse' ? '{invalid' : kind === 'version' ? JSON.stringify({ version: 99, entries: [] }) : payload();
      await installNamed(page, { raw: original, fault: ['window', 'getItem'].includes(kind) ? kind : '' });
      const h = await harness(page, routes, info, { width, scale });
      try {
        const region = saved(page); await region.locator('summary').click();
        if (kind === 'missing') {
          await expect(region.locator('.saved-searches-count')).toHaveText('0 named locally'); await expect(error(page)).toHaveCount(0);
          await expect(region).toContainText('No named searches saved yet.');
        } else {
          await expect(region.locator('.saved-searches-count')).toHaveText('Unavailable'); await expect(error(page)).toBeVisible();
          await expect(region.getByText('No named searches saved yet.', { exact: true })).toHaveCount(0);
          await nameInput(page).fill('Preserved name'); await checkpoint(page, h, 'initial-collection-unavailable');
          const calls = h.reads.length, session = await h.stored();
          await setLocalStorageFault(page, ''); if (['parse', 'version'].includes(kind)) await replaceRawLocalStorage(page, key, payload());
          await retry(page).focus(); await page.keyboard.press('Space'); await expect(nameInput(page)).toBeFocused();
          await expect(nameInput(page)).toHaveValue('Preserved name'); await expect(region.locator('.saved-searches-count')).toHaveText('1 named locally');
          expect(h.reads).toHaveLength(calls); expect(await h.stored()).toBe(session); expect(await raw(page)).toBe(payload());
        }
        await checkpoint(page, h, 'initial-collection-acknowledged'); await h.exportRows(1); await h.finish();
      } finally { h.release(); }
    });
  }
  for (const kind of ['duplicate', 'limit']) {
    test(`Named storage validation ${kind} ${width}px ${scale * 100}%`, async ({ page, routes }, info) => {
      const count = kind === 'limit' ? 10 : 1, original = payload('lexical', count);
      await installNamed(page, { raw: original, fault: 'getItem' }); const h = await harness(page, routes, info, { width, scale });
      try {
        const region = saved(page); await region.locator('summary').click(); await expect(region.locator('.saved-searches-count')).toHaveText('Unavailable');
        const calls = h.reads.length, session = await h.stored(); await setLocalStorageFault(page, '');
        await nameInput(page).fill(kind === 'duplicate' ? 'DAILY CRITERIA 中文' : 'Eleventh criteria'); await save(page).focus(); await page.keyboard.press('Enter');
        await expect(error(page)).toContainText(kind === 'duplicate' ? 'already uses this name' : '10 saved searches');
        await expect(region.locator('.saved-searches-count')).toHaveText(`${count} named locally`); await expect(region.locator('.recent-search-item')).toHaveCount(count);
        await expect(region.getByRole('status', { name: 'Saved searches', exact: true })).toHaveCount(0);
        expect(await raw(page)).toBe(original); expect(h.reads).toHaveLength(calls); expect(await h.stored()).toBe(session);
        await checkpoint(page, h, 'known-collection-with-rejected-save'); await h.finish();
      } finally { h.release(); }
    });
  }
  for (const action of ['retry', 'remove']) {
    test(`Named storage unfocused ${action} ${width}px ${scale * 100}%`, async ({ page, routes }, info) => {
      await installNamed(page, { fault: action === 'retry' ? 'getItem' : '' }); const h = await harness(page, routes, info, { width, scale });
      try {
        await saved(page).locator('summary').click(); await nameInput(page).fill('Untouched name'); await h.input.fill('Later untouched draft');
        await setLocalStorageFault(page, ''); const calls = h.reads.length;
        await h.input.focus(); await (action === 'retry' ? retry(page) : remove(page, 'Daily criteria 中文')).evaluate(button => button.click());
        await expect(h.input).toBeFocused(); await expect(h.input).toHaveValue('Later untouched draft'); await expect(nameInput(page)).toHaveValue('Untouched name');
        expect(h.reads).toHaveLength(calls); await expect(error(page)).toHaveCount(0);
        await checkpoint(page, h, 'unfocused-local-operation'); await h.finish();
      } finally { h.release(); }
    });
  }
}
