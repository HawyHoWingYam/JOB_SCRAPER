import { expect } from '@playwright/test';
import { writeFile, mkdir } from 'node:fs/promises';

export async function runCompanyListResponseJourney({ page, routes, testInfo, api,
  research, width = 1280, scale = 1, viewportSetup = true, afterOpen = async () => {},
  observe = async () => {} }) {
    const get = async path => {
      const response = await page.request.get(`${api}${path}`);
      expect(response.status()).toBe(200);
      return response.json();
    };
    expect((await get('/health')).service).toBe('company-list-read-smoke-api');
    const before = await get('/api/test/company-list-state');
    const pending = await get('/api/companies?status=pending&page=1&page_size=25');
    const second = await get('/api/companies?status=pending&page=2&page_size=25');
    const ready = await get('/api/companies?status=ready&page=1&page_size=25');
    expect(pending.total).toBe(30); expect(pending.items).toHaveLength(25);
    expect(second.items).toHaveLength(5); expect(ready.total).toBe(4);
    const reads = [], commands = [], errors = [], gates = [];
    let damage = 'null-items', gate = null;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET') { commands.push(url.pathname); await route.abort(); return; }
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      const data = await response.json();
      if (url.pathname !== '/api/companies') { await route.fulfill({ response }); return; }
      const ownedDamage = damage, ownedGate = gate;
      reads.push({ query: url.search, data, damage: ownedDamage });
      if (ownedGate) { ownedGate.started(); await ownedGate.wait; }
      let delivered = data;
      if (ownedDamage === 'null-items') delivered = { ...data, items: null, total: 0, total_pages: 0 };
      if (ownedDamage === 'total') delivered = { ...data, total: 'unavailable' };
      if (ownedDamage === 'pages') delivered = { ...data, total_pages: null };
      if (ownedDamage === 'mixed') delivered = { ...data, items: [data.items[0], null] };
      if (ownedDamage === 'description') delivered = { ...data, items: data.items.map((row, index) =>
        index === 0 ? { ...row, ai_description: { text: 'unusable delivery' } } : row) };
      await route.fulfill({ response, json: delivered });
    });
    const hold = () => {
      let started, release;
      const begun = new Promise(resolve => { started = resolve; });
      const wait = new Promise(resolve => { release = resolve; });
      gate = { started, wait, release };
      gates.push(gate);
      return { begun, release };
    };
    const rows = async payload => {
      await expect.poll(() => page.locator('.company-card').evaluateAll(cards => cards.map(card => card.getAttribute('aria-label'))))
        .toEqual(payload.items.map(row => `Open details for ${row.name}`));
    };
    const listError = page.getByRole('alert', { name: 'Company list read error' });
    const settled = async () => {
      await expect(page.getByRole('region', { name: 'Company results' })).toHaveAttribute('aria-busy', 'false');
      await expect(listError).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Refresh companies', exact: true })).toBeVisible();
    };
    const input = page.getByRole('textbox', { name: 'Search companies', exact: true });
    const bounds = async () => {
      const value = await page.evaluate(() => {
        const main = document.querySelector('main'), modal = document.querySelector('dialog[open] .modal-content');
        return { main: [main.scrollWidth, main.clientWidth], modal: modal ? [modal.scrollWidth, modal.clientWidth] : null,
          font: getComputedStyle(document.querySelector('.companies-search input')).fontSize };
      });
      expect(value.main[0]).toBeLessThanOrEqual(value.main[1] + 1);
      if (value.modal) expect(value.modal[0]).toBeLessThanOrEqual(value.modal[1] + 1);
      expect(value.font).toBe(`${14 * scale}px`);
      return value;
    };
    if (viewportSetup) await page.setViewportSize({ width, height: 900 });
    if (viewportSetup && width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    if (viewportSetup) await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true }), scale);
    try {
      await page.goto('/#companies');
      await afterOpen();
      await expect(listError).toContainText('Company list response is incomplete or invalid');
      await expect(page.locator('.companies-hero-stats > div').first()).toContainText('—');
      await expect(page.getByText('No companies matched the current query.', { exact: true })).toHaveCount(0);
      damage = null;
      await observe('native list action', page.getByRole('button', { name: 'Retry company list', exact: true })); await page.getByRole('button', { name: 'Retry company list', exact: true }).click();
      await rows(pending); await settled();

      for (const kind of ['null-items', 'total', 'pages', 'mixed']) {
        damage = kind;
        await observe('native list action', page.getByRole('button', { name: 'Refresh companies', exact: true })); await page.getByRole('button', { name: 'Refresh companies', exact: true }).click();
        await expect(listError).toContainText('Company list response is incomplete or invalid');
        await rows(pending);
        await expect(page.getByText('Page 1 of 2 (30 companies)', { exact: true })).toBeVisible();
        await expect(page.getByText('No companies matched the current query.', { exact: true })).toHaveCount(0);
        await bounds(); damage = null;
        await observe('native list action', page.getByRole('button', { name: 'Retry company list', exact: true })); await page.getByRole('button', { name: 'Retry company list', exact: true }).click();
        await settled(); await rows(pending);
      }

      damage = 'pages';
      await observe('native list action', page.getByRole('button', { name: 'Next', exact: true })); await page.getByRole('button', { name: 'Next', exact: true }).click();
      await expect(listError).toBeVisible(); await rows(pending);
      await expect(page.getByText(/^Requested:/)).toContainText('Page 2');
      await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
      await observe('input', input); await input.fill('Later draft'); damage = null;
      await observe('native list action', page.getByRole('button', { name: 'Retry company list', exact: true })); await page.getByRole('button', { name: 'Retry company list', exact: true }).click();
      await rows(second); await expect(input).toHaveValue('Later draft');
      expect(new URLSearchParams(reads.at(-1).query).get('page')).toBe('2');
      expect(new URLSearchParams(reads.at(-1).query).has('q')).toBe(false);

      await observe('selectOption', page.getByLabel('Status', { exact: true })); await page.getByLabel('Status', { exact: true }).selectOption('ready');
      await rows(ready);
      damage = 'description'; const initialHold = hold();
      await observe('native list action', page.getByRole('button', { name: 'Refresh companies', exact: true })); await page.getByRole('button', { name: 'Refresh companies', exact: true }).click();
      await initialHold.begun;
      const card = page.getByRole('button', { name: `Open details for ${ready.items[0].name}`, exact: true });
      await observe('card', card); await card.click();
      const dialog = page.getByRole('dialog'); const nativeDialog = await dialog.elementHandle();
      const close = dialog.getByRole('button', { name: 'Close company details', exact: true });
      await expect(close).toBeFocused();
      await observe('Company modal Close', close);
      initialHold.release(); gate = null;
      await expect(dialog.getByRole('alert')).toContainText('Company list response is incomplete or invalid');
      expect(await nativeDialog.evaluate(node => node === document.querySelector('dialog[open]'))).toBe(true);
      await expect(dialog.getByText(ready.items[0].ai_description, { exact: true })).toBeVisible();
      await expect(dialog.locator('time')).toHaveAttribute('datetime', ready.items[0].ai_description_updated_at);
      await expect(close).toBeFocused(); await bounds();
      if (research && width === 320 && scale === 2) {
        await mkdir(`${research}/screenshots`, { recursive: true });
        await dialog.screenshot({ path: `${research}/screenshots/${testInfo.project.name}-detail.png` });
      }
      damage = null; const retryHold = hold();
      await page.keyboard.press('Tab');
      const retry = dialog.getByRole('button', { name: 'Retry company list', exact: true });
      await expect(retry).toBeFocused();
      await observe('Company modal Retry', retry);
      if (research && width === 320 && scale === 2) {
        await retry.scrollIntoViewIfNeeded();
        await dialog.screenshot({ path: `${research}/screenshots/${testInfo.project.name}-recovery.png` });
      }
      await page.keyboard.press('Enter'); await retryHold.begun;
      await expect(dialog.getByRole('button', { name: 'Refreshing company list...', exact: true })).toBeFocused();
      await page.keyboard.press('Tab'); await expect(close).toBeFocused();
      retryHold.release(); gate = null;
      await expect(page.getByRole('region', { name: 'Company results' })).toHaveAttribute('aria-busy', 'false');
      await expect(dialog.getByRole('alert')).toHaveCount(0); await expect(close).toBeFocused();
      await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(card).toBeFocused();
      await expect(input).toHaveValue('Later draft');

      damage = 'null-items'; await observe('input', input); await input.fill('NoSuchCompany');
      await observe('native list action', page.getByRole('button', { name: 'Search', exact: true })); await page.getByRole('button', { name: 'Search', exact: true }).click();
      await expect(listError).toBeVisible(); await rows(ready);
      await expect(page.getByText(/^Requested:/)).toContainText('NoSuchCompany');
      await observe('input', input); await input.fill('Unapplied second draft'); damage = null;
      await observe('native list action', page.getByRole('button', { name: 'Retry company list', exact: true })); await page.getByRole('button', { name: 'Retry company list', exact: true }).click();
      await expect(page.getByText('No companies matched the current query.', { exact: true })).toBeVisible();
      await expect(page.locator('.companies-hero-stats > div').first()).toContainText('0');
      await expect(input).toHaveValue('Unapplied second draft');
      expect(new URLSearchParams(reads.at(-1).query).get('q')).toBe('NoSuchCompany');

      // An old malformed delivery cannot invalidate a newer successful search.
      damage = 'mixed'; const oldHold = hold();
      await observe('input', input); await input.fill('Ready'); await observe('native list action', page.getByRole('button', { name: 'Search', exact: true })); await page.getByRole('button', { name: 'Search', exact: true }).click();
      await oldHold.begun; damage = null; gate = null;
      await observe('input', input); await input.fill('Ready Company'); await observe('native list action', page.getByRole('button', { name: 'Search', exact: true })); await page.getByRole('button', { name: 'Search', exact: true }).click();
      const latest = await get('/api/companies?status=ready&q=Ready+Company&page=1&page_size=25');
      await rows(latest); oldHold.release();
      await routes.remove(); await expect(listError).toHaveCount(0); await rows(latest);
      const geometry = await bounds();
      const after = await get('/api/test/company-list-state');
      expect(after).toEqual(before); expect(commands).toEqual([]); expect(errors).toEqual([]);
      if (research) await writeFile(`${research}/native-${testInfo.project.name}-${width}-${scale}.json`,
        JSON.stringify({ before, after, reads: reads.map(({ query, damage, data }) => ({ query, damage,
          ids: data.items.map(row => row.id), total: data.total, total_pages: data.total_pages })),
        commands, errors, geometry }, null, 2) + '\n');
      return { before, after, commands, errors, reads };
    } finally { for (const pending of gates) pending.release(); }
}
