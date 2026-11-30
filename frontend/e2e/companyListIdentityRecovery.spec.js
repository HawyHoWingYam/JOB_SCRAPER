import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import { setSettingsTextSize } from './settingsReflowAssertions.js';
import { expectWholeWords } from './textGeometryAssertions.js';

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Company list identity stays unambiguous at ${width}/${scale * 100}%`, async ({ page, routes }, testInfo) => {
    const api = process.env.COMPANY_LIST_RESPONSE_API;
    test.skip(!api?.includes(':8014'), 'Requires owned Company read API/PostgreSQL');
    const get = async path => {
      const response = await page.request.get(`${api}${path}`);
      expect(response.status()).toBe(200);
      return response.json();
    };
    const before = await get('/api/test/company-list-state');
    const pending = await get('/api/companies?status=pending&page=1&page_size=25');
    const second = await get('/api/companies?status=pending&page=2&page_size=25');
    const ready = await get('/api/companies?status=ready&page=1&page_size=25');
    const longName = `${'Uninterrupted'.repeat(12)} 香港`;
    const longReady = { ...ready, items: ready.items.map((row, index) => index === 0 ? { ...row, name: longName } : row) };
    expect(pending.items).toHaveLength(25); expect(second.items).toHaveLength(5); expect(ready.items).toHaveLength(4);
    let phase = 'duplicate', gate = null;
    const reads = [], commands = [], errors = [], gates = [];
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET') { commands.push(url.pathname); await route.abort(); return; }
      const ownedPhase = phase, ownedGate = gate;
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      if (url.pathname !== '/api/companies') { await route.fulfill({ response }); return; }
      const data = await response.json();
      let delivered = data;
      if (ownedPhase.startsWith('duplicate')) {
        expect(data.items.length).toBeGreaterThanOrEqual(2);
        delivered = { ...data, items: data.items.map((row, index) => index === 1 ? { ...row, id: data.items[0].id } : row) };
        if (ownedPhase === 'duplicate-page') delivered.total_pages = 0;
      }
      if (ownedPhase === 'long-name') {
        delivered = { ...data, items: data.items.map((row, index) => index === 0 ? { ...row, name: longName } : row) };
      }
      reads.push({ query: url.search, phase: ownedPhase, actualIDs: data.items.map(row => row.id),
        deliveredIDs: delivered.items.map(row => row.id), total: data.total, totalPages: delivered.total_pages });
      if (ownedGate) { ownedGate.started(); await ownedGate.wait; }
      await route.fulfill({ response, json: delivered });
    });
    const hold = nextPhase => {
      phase = nextPhase;
      let started, release;
      const begun = new Promise(done => { started = done; });
      const wait = new Promise(done => { release = done; });
      gate = { started, release, wait }; gates.push(gate);
      return { begun, release };
    };
    const rows = async payload => {
      await expect.poll(() => page.locator('.company-card').evaluateAll(cards => cards.map(card => card.getAttribute('aria-label'))))
        .toEqual(payload.items.map(row => `Open details for ${row.name}`));
    };
    const listError = page.getByRole('alert', { name: 'Company list read error' });
    const detailGeometry = async dialog => {
      const geometry = await dialog.locator('.modal-content').evaluate(content => {
        const title = content.querySelector('h2'), close = content.querySelector('.modal-close');
        const titleRect = title.getBoundingClientRect(), closeRect = close.getBoundingClientRect();
        const hit = document.elementFromPoint(closeRect.x + closeRect.width / 2, closeRect.y + closeRect.height / 2);
        return { width: content.clientWidth, scroll: content.scrollWidth, titleFont: getComputedStyle(title).fontSize,
          titleTop: titleRect.top, closeBottom: closeRect.bottom, closeWidth: closeRect.width, closeHeight: closeRect.height,
          closeHit: hit === close || close.contains(hit) };
      });
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
      expect(geometry.titleFont).toBe(`${24 * scale}px`);
      expect(geometry.closeHit).toBe(true);
      if (width <= 640) {
        expect(geometry.closeWidth).toBeGreaterThanOrEqual(44); expect(geometry.closeHeight).toBeGreaterThanOrEqual(44);
        expect(geometry.closeBottom).toBeLessThanOrEqual(geometry.titleTop);
      }
      return geometry;
    };
    try {
      await page.setViewportSize({ width, height: 900 }); await setSettingsTextSize(page, scale);
      if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
      await page.goto('/#companies');
      await expect(listError).toContainText('Company list response is incomplete or invalid');
      await expect(page.locator('.companies-hero-stats > div').first()).toContainText('—');
      await expect(page.locator('.company-card')).toHaveCount(0);
      phase = 'ready';
      await page.getByRole('button', { name: 'Retry company list', exact: true }).click();
      await rows(pending); await expect(listError).toHaveCount(0);
      await page.getByRole('button', { name: 'Next', exact: true }).click(); await rows(second);
      phase = 'duplicate-page';
      await page.getByRole('button', { name: 'Refresh companies', exact: true }).click();
      await expect(listError).toContainText('Company list response is incomplete or invalid');
      await rows(second); await expect(page.getByText('Page 2 of 2 (30 companies)', { exact: true })).toBeVisible();
      await expect(page.getByText(/^Requested:/)).toHaveCount(0);
      const pageReads = reads.filter(read => read.phase === 'duplicate-page');
      expect(pageReads).toHaveLength(1);
      expect(new URLSearchParams(pageReads[0].query).get('page')).toBe('2');
      await page.getByRole('textbox', { name: 'Search companies' }).fill('Later unapplied input');
      phase = 'ready'; await page.getByRole('button', { name: 'Retry company list', exact: true }).click();
      await rows(second); await expect(page.getByRole('textbox', { name: 'Search companies' })).toHaveValue('Later unapplied input');
      expect(new URLSearchParams(reads.at(-1).query).has('q')).toBe(false);
      await page.getByLabel('Status', { exact: true }).selectOption('ready'); await rows(ready);
      const held = hold('duplicate-detail');
      await page.getByRole('button', { name: 'Refresh companies', exact: true }).click(); await held.begun;
      const row = ready.items[0];
      const card = page.getByRole('button', { name: `Open details for ${row.name}`, exact: true });
      await card.click();
      const dialog = page.getByRole('dialog'), native = await dialog.elementHandle();
      const close = dialog.getByRole('button', { name: 'Close company details', exact: true });
      await expect(close).toBeFocused();
      held.release(); gate = null;
      await expect(dialog.getByRole('alert')).toContainText('Company list response is incomplete or invalid');
      expect(await native.evaluate(element => element === document.querySelector('dialog[open]'))).toBe(true);
      await expect(dialog.getByRole('heading', { level: 2 })).toHaveText(row.name);
      await expectWholeWords(dialog.getByRole('heading', { level: 2 }), 4);
      const ordinaryHeading = await detailGeometry(dialog);
      await expect(dialog.getByText(row.ai_description, { exact: true })).toBeVisible();
      await expect(dialog.locator('.company-detail-meta .modal-section').first().locator('p')).toHaveText(row.company_id);
      await expect(dialog.locator('time')).toHaveAttribute('datetime', row.ai_description_updated_at);
      await rows(ready); await expect(close).toBeFocused();
      if (width === 320 && scale === 2) await dialog.screenshot({ path: testInfo.outputPath('company-identity-rejected.png') });
      const retryHeld = hold('valid-detail-retry');
      const retry = dialog.getByRole('button', { name: 'Retry company list', exact: true });
      await retry.focus(); await page.keyboard.press('Enter'); await retryHeld.begun;
      await expect(dialog.getByRole('button', { name: 'Refreshing company list...', exact: true })).toBeFocused();
      await dialog.getByRole('button', { name: 'Refreshing company list...', exact: true }).evaluate(button => { button.click(); button.click(); });
      expect(reads.filter(read => read.phase === 'valid-detail-retry')).toHaveLength(1);
      retryHeld.release(); gate = null; phase = 'ready';
      await expect(dialog.getByRole('alert')).toHaveCount(0); await expect(close).toBeFocused();
      await expect(dialog.getByText(row.ai_description, { exact: true })).toBeVisible();
      await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(card).toBeFocused();
      const other = ready.items[1];
      await page.getByRole('button', { name: `Open details for ${other.name}`, exact: true }).click();
      await expect(page.getByRole('dialog').getByRole('heading', { level: 2 })).toHaveText(other.name);
      await expectWholeWords(page.getByRole('dialog').getByRole('heading', { level: 2 }), 4);
      await expect(page.getByRole('dialog').getByText(other.ai_description, { exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      phase = 'long-name';
      await page.getByRole('button', { name: 'Refresh companies', exact: true }).click(); await rows(longReady);
      const longCard = page.getByRole('button', { name: `Open details for ${longName}`, exact: true });
      await longCard.click();
      const longDialog = page.getByRole('dialog'), longClose = longDialog.getByRole('button', { name: 'Close company details', exact: true });
      await expect(longClose).toBeFocused();
      await expect(longDialog.getByRole('heading', { level: 2 })).toHaveText(longName);
      const longHeading = await detailGeometry(longDialog);
      await page.locator('.companies-search-input').evaluate(input => input.focus());
      await expect(longClose).toBeFocused();
      await page.keyboard.press('Shift+Tab'); await expect(longClose).toBeFocused();
      const savedDescription = longDialog.getByText(ready.items[0].ai_description, { exact: true });
      await savedDescription.scrollIntoViewIfNeeded(); await expect(savedDescription).toBeVisible();
      await page.keyboard.press('Tab'); await expect(longClose).toBeFocused();
      await detailGeometry(longDialog);
      await longClose.click(); await expect(longDialog).toHaveCount(0); await expect(longCard).toBeFocused();
      await expect(page.getByRole('textbox', { name: 'Search companies' })).toHaveValue('Later unapplied input');
      phase = 'ready';
      await page.reload(); await rows(pending);
      const geometry = await page.locator('main').evaluate(element => ({ width: element.clientWidth,
        scroll: element.scrollWidth, rootFont: getComputedStyle(document.documentElement).fontSize }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
      expect(geometry.rootFont).toBe(`${16 * scale}px`);
      expect(await get('/api/test/company-list-state')).toEqual(before);
      expect(commands).toEqual([]); expect(errors).toEqual([]);
      expect(reads.filter(read => read.phase.startsWith('duplicate')).every(read =>
        read.deliveredIDs[0] === read.deliveredIDs[1] && read.actualIDs[0] !== read.actualIDs[1])).toBe(true);
      console.log(JSON.stringify({ width, scale, storedTables: Object.keys(before).length,
        reads, savedDetailIdentity: true, ordinaryHeading, longHeading, longTokenFallback: true, geometry, commands, errors }));
    } finally { for (const pending of gates) pending.release(); await routes.remove(); }
  });
}
