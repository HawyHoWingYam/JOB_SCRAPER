import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { writeFile } from 'node:fs/promises';

const api = process.env.COMPANY_METADATA_API;
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const damages = ['positive-zero-pages', 'zero-positive-pages', 'derived-pages', 'capacity', 'page-zero', 'size-zero', 'size-string'];
const corrupt = (original, damage) => damage === 'positive-zero-pages' ? { ...original, total_pages: 0 }
  : damage === 'zero-positive-pages' ? { ...original, total: 0, total_pages: 1 }
    : damage === 'derived-pages' ? { ...original, total_pages: original.total_pages + 1 }
      : damage === 'capacity' ? { ...original, page_size: 1, total_pages: original.total }
        : damage === 'page-zero' ? { ...original, page: 0 }
          : damage === 'size-zero' ? { ...original, page_size: 0 }
            : damage === 'size-string' ? { ...original, page_size: String(original.page_size) }
              : damage === 'page2-derived' ? { ...original, total_pages: 1 } : original;
for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`actual Company pagination metadata at ${width}/${scale * 100}%`, async ({ page, routes }, info) => {
    test.skip(!api, 'Requires fresh exact-owned actual Company API/PostgreSQL');
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true }), scale);
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    const get = async path => { const response = await page.request.get(api + path); expect(response.status()).toBe(200); return response.json(); };
    const before = await get('/api/test/company-list-state');
    const reads = [], commands = [], errors = [], cases = [], gates = []; let damage = 'positive-zero-pages', gate;
    const hold = () => { gate = { started: deferred(), release: deferred() }; gates.push(gate); return gate; };
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url()), ownedDamage = damage, ownedGate = gate;
      if (request.method() !== 'GET') { commands.push(url.pathname); await route.abort(); return; }
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 }); expect(response.status()).toBe(200);
      if (url.pathname !== '/api/companies') { await route.fulfill({ response }); return; }
      const original = await response.json(), delivered = corrupt(original, ownedDamage);
      reads.push({ query: url.search, damage: ownedDamage, original, delivered });
      if (ownedGate) { ownedGate.started.resolve(); await ownedGate.release.promise; }
      await route.fulfill({ response, json: delivered });
    });
    const input = () => page.getByRole('textbox', { name: 'Search companies', exact: true });
    const error = () => page.getByRole('alert', { name: 'Company list read error', exact: true });
    const region = () => page.getByRole('region', { name: 'Company results', exact: true });
    const update = () => page.locator('.companies-list-read-state');
    const rowIds = () => page.locator('.company-card').evaluateAll(cards => cards.map(card => card.getAttribute('aria-label')));
    const complete = async (total, current = 1) => {
      await expect(region()).toHaveAttribute('aria-busy', 'false'); await expect(error()).toHaveCount(0);
      await expect(update()).toHaveText(total === 0 ? 'Company list loaded. No companies matched the applied search.'
        : `Company list loaded. ${total} matching companies. Page ${current} of ${Math.ceil(total / 25)}.`);
    };
    try {
      await page.goto('/#companies'); await expect(error()).toContainText('Company list response is incomplete or invalid');
      await expect(page.locator('.company-card')).toHaveCount(0); await expect(update()).toHaveText('');
      await expect(page.locator('.companies-hero-stats > div').first()).toContainText('—');
      const initialQuery = reads.at(-1).query; damage = null;
      await page.getByRole('button', { name: 'Retry company list', exact: true }).click(); await complete(30);
      expect(reads.at(-1).query).toBe(initialQuery); await expect(page.locator('.company-card')).toHaveCount(25); cases.push('initial-unknown-exact-retry');
      for (const kind of damages) {
        const ids = await rowIds(), scope = await page.locator('.companies-result-scope').filter({ hasText: /^Showing:/ }).textContent();
        const card = await page.locator('.company-card').first().elementHandle(), count = reads.length; damage = kind;
        await page.getByRole('button', { name: 'Refresh companies', exact: true }).click();
        await expect(error()).toContainText('Company list response is incomplete or invalid');
        expect(reads).toHaveLength(count + 1); expect(await rowIds()).toEqual(ids);
        expect(await card.evaluate(node => node === document.querySelector('.company-card'))).toBe(true);
        await expect(region().getByText('Page 1 of 2 (30 companies)', { exact: true })).toBeVisible();
        expect(await page.locator('.companies-result-scope').filter({ hasText: /^Showing:/ }).textContent()).toBe(scope);
        await expect(update()).toHaveText(''); const query = reads.at(-1).query;
        await input().fill('Later unapplied 中文'); expect(reads).toHaveLength(count + 1);
        damage = null; await page.getByRole('button', { name: 'Retry company list', exact: true }).click(); await complete(30);
        expect(reads.at(-1).query).toBe(query); expect(reads).toHaveLength(count + 2); await expect(input()).toHaveValue('Later unapplied 中文'); cases.push(kind);
      }
      const beforePage2 = reads.length; damage = 'page2-derived';
      await page.getByRole('button', { name: 'Next', exact: true }).click(); await expect(error()).toBeVisible();
      expect(reads).toHaveLength(beforePage2 + 1); expect(new URLSearchParams(reads.at(-1).query).get('page')).toBe('2');
      await expect(page.getByText(/^Requested:/)).toContainText('Page 2'); await expect(page.locator('.company-card')).toHaveCount(25);
      await expect(update()).toHaveText(''); const page2Query = reads.at(-1).query; damage = null;
      await page.getByRole('button', { name: 'Retry company list', exact: true }).click(); await complete(30, 2);
      expect(reads.at(-1).query).toBe(page2Query); await expect(page.locator('.company-card')).toHaveCount(5); cases.push('page2-reject-before-correction-exact-retry');
      await page.getByLabel('Status', { exact: true }).selectOption('ready'); await complete(4);
      const ready = await get('/api/companies?status=ready&page=1&page_size=25');
      damage = 'size-zero'; const pending = hold(); await page.getByRole('button', { name: 'Refresh companies', exact: true }).click(); await pending.started.promise;
      const card = page.locator('.company-card').first(); await card.click(); const dialog = page.getByRole('dialog'), owner = await dialog.elementHandle();
      const close = dialog.getByRole('button', { name: 'Close company details', exact: true }); await expect(close).toBeFocused();
      await expect(dialog.getByRole('status', { name: 'Company list updates' })).toContainText('Last loaded details remain available');
      pending.release.resolve(); gate = null;
      await expect(dialog.getByRole('alert')).toContainText('Company list response is incomplete or invalid');
      await expect(dialog.getByRole('status', { name: 'Company list updates' })).toHaveText('');
      await expect(dialog.locator('.modal-description')).toHaveText(ready.items[0].ai_description);
      expect(await owner.evaluate(node => node === document.querySelector('dialog[open]'))).toBe(true);
      damage = null; const query = reads.at(-1).query, retry = dialog.getByRole('button', { name: 'Retry company list', exact: true });
      await retry.focus(); await page.keyboard.press('Enter'); await complete(4);
      expect(reads.at(-1).query).toBe(query); await expect(dialog.getByRole('status', { name: 'Company list updates' })).toContainText('4 matching companies');
      await expect(close).toBeFocused(); await dialog.getByRole('status', { name: 'Company list updates' }).scrollIntoViewIfNeeded();
      await dialog.screenshot({ path: info.outputPath('metadata-modal-recovered.png') });
      await page.keyboard.press('Escape'); await expect(card).toBeFocused(); await expect(input()).toHaveValue('Later unapplied 中文'); cases.push('native-detail-retained-exact-retry');
      await input().fill('NoSuchCompany'); await page.getByRole('button', { name: 'Search', exact: true }).click(); await complete(0);
      await expect(page.getByText('No companies matched the current query.', { exact: true })).toBeVisible(); cases.push('genuine-zero');
      damage = 'derived-pages'; const old = hold(); await input().fill('Ready'); await page.getByRole('button', { name: 'Search', exact: true }).click(); await old.started.promise;
      damage = null; gate = null; await input().fill('Ready Company'); await page.getByRole('button', { name: 'Search', exact: true }).click(); await complete(4);
      old.release.resolve(); await routes.remove(); await complete(4); cases.push('obsolete-metadata-quiet');
      await expect(page.locator('.company-card')).toHaveCount(4); const after = await get('/api/test/company-list-state');
      expect(after).toEqual(before); expect(commands).toEqual([]); expect(errors).toEqual([]);
      const geometry = await page.evaluate(() => ({ width: document.querySelector('main').clientWidth, scroll: document.querySelector('main').scrollWidth,
        rootFont: getComputedStyle(document.documentElement).fontSize }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1); expect(geometry.rootFont).toBe(`${scale * 16}px`);
      await update().scrollIntoViewIfNeeded(); await page.screenshot({ path: info.outputPath('metadata-page-recovered.png') });
      await writeFile(info.outputPath('metadata-recovery-report.json'), JSON.stringify({ project: info.project.name, width, scale,
        before, after, reads, cases, geometry, commands, errors }, null, 2) + '\n');
    } finally { gates.forEach(g => g.release.resolve()); await routes.remove(); }
  });
}
