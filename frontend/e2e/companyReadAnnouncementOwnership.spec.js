import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { writeFile } from 'node:fs/promises';

const api = process.env.COMPANY_ANNOUNCEMENT_API;
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const done = (count, current = 1) => count === 0 ? 'Company list loaded. No companies matched the applied search.'
  : `Company list loaded. ${count.toLocaleString()} matching compan${count === 1 ? 'y' : 'ies'}. Page ${current} of ${Math.ceil(count / 25)}.`;
for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`actual Company read announcement at ${width}/${scale * 100}%`, async ({ page, routes }, info) => {
    test.skip(!api, 'Requires freshly owned actual Company HTTP/PostgreSQL');
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true }), scale);
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    const get = async path => { const response = await page.request.get(api + path); expect(response.status()).toBe(200); return response.json(); };
    const before = await get('/api/test/company-list-state'), reads = [], commands = [], errors = [], observations = [], gates = [];
    let damage = 'items', gate;
    const hold = () => { gate = { started: deferred(), release: deferred() }; gates.push(gate); return gate; };
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url()), ownedDamage = damage, ownedGate = gate;
      if (request.method() !== 'GET') { commands.push(url.pathname); await route.abort(); return; }
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      if (url.pathname !== '/api/companies') { await route.fulfill({ response }); return; }
      const original = await response.json(); reads.push({ query: url.search, damage: ownedDamage, original });
      if (ownedGate) { ownedGate.started.resolve(); await ownedGate.release.promise; }
      await route.fulfill({ response, json: ownedDamage === 'items' ? { ...original, items: null } : original });
    });
    const input = () => page.getByRole('textbox', { name: 'Search companies', exact: true });
    const region = () => page.getByRole('region', { name: 'Company results', exact: true });
    const listError = () => page.getByRole('alert', { name: 'Company list read error', exact: true });
    const status = modal => modal ? page.getByRole('dialog').getByRole('status', { name: 'Company list updates', exact: true })
      : page.locator('.companies-list-read-state');
    const ready = async () => { await expect(region()).toHaveAttribute('aria-busy', 'false'); await expect(listError()).toHaveCount(0); };
    async function inspect(stage, expected, modal = false) {
      await expect(status(modal)).toHaveText(expected);
      const dom = await status(modal).evaluate((node, modal) => ({ text: node.textContent.trim(), live: node.getAttribute('aria-live'),
        atomic: node.getAttribute('aria-atomic'), busyAncestor: Boolean(node.closest('[aria-busy="true"]')),
        sameOwner: node === (modal ? window.companyModalReadOwner : window.companyPageReadOwner), modal: Boolean(node.closest('dialog[open]')) }), modal);
      expect(dom).toMatchObject({ text: expected, live: 'polite', atomic: 'true', busyAncestor: false, sameOwner: true, modal });
      const session = await page.context().newCDPSession(page);
      try {
        const tree = await session.send('Accessibility.getFullAXTree');
        const exposed = tree.nodes.filter(node => !node.ignored && node.role?.value === 'status' && node.name?.value === 'Company list updates');
        expect(exposed).toHaveLength(1); const node = exposed[0], properties = Object.fromEntries((node.properties || []).map(p => [p.name, p.value.value]));
        expect(properties.live).toBe('polite'); expect(properties.atomic).toBe(true); expect(properties.busy).not.toBe(true);
        const ignoredPage = modal ? await session.send('DOM.describeNode', { objectId: (await session.send('Runtime.evaluate', {
          expression: 'window.companyPageReadOwner', returnByValue: false })).result.objectId }) : null;
        const partial = ignoredPage ? await session.send('Accessibility.getPartialAXTree', {
          backendNodeId: ignoredPage.node.backendNodeId, fetchRelatives: false }) : null;
        const hidden = partial ? partial.nodes.find(node => node.backendDOMNodeId === ignoredPage.node.backendNodeId) : null;
        if (modal) { expect(hidden?.ignored).toBe(true); expect(hidden.ignoredReasons?.map(r => r.name)).toContain('activeModalDialog'); }
        observations.push({ stage, dom, ax: { role: node.role.value, name: node.name.value, properties, backendDOMNodeId: node.backendDOMNodeId },
          hiddenPage: hidden ? { ignored: hidden.ignored, reasons: hidden.ignoredReasons.map(r => r.name) } : null });
      } finally { await session.detach(); }
    }
    try {
      const first = hold(); await page.goto('/#companies'); await first.started.promise;
      await status(false).evaluate(node => { window.companyPageReadOwner = node; });
      await inspect('initial-pending', 'Loading companies...'); await expect(region()).toHaveAttribute('aria-busy', 'true');
      first.release.resolve(); gate = null;
      await expect(listError()).toContainText('Company list response is incomplete or invalid'); await inspect('initial-failure', '');
      await expect(page.locator('.companies-hero-stats > div').first()).toContainText('—');
      damage = null; const originalQuery = reads.at(-1).query;
      await page.getByRole('button', { name: 'Retry company list', exact: true }).click(); await ready();
      await inspect('initial-retry-complete', done(30)); expect(reads.at(-1).query).toBe(originalQuery);
      const saved = await page.locator('.company-card').first().elementHandle();
      damage = 'items'; const refresh = hold();
      await page.getByRole('button', { name: 'Refresh companies', exact: true }).click(); await refresh.started.promise;
      await inspect('retained-pending', 'Refreshing companies. Last loaded results remain available.');
      expect(await saved.evaluate(node => node === document.querySelector('.company-card'))).toBe(true);
      refresh.release.resolve(); gate = null; await expect(listError()).toBeVisible(); await inspect('retained-failure', '');
      const retryQuery = reads.at(-1).query; await input().fill('Later unapplied 中文'); await inspect('later-draft-quiet', '');
      damage = null; await page.getByRole('button', { name: 'Retry company list', exact: true }).click(); await ready();
      await inspect('retained-retry-complete', done(30)); expect(reads.at(-1).query).toBe(retryQuery); await expect(input()).toHaveValue('Later unapplied 中文');
      await page.getByRole('button', { name: 'Next', exact: true }).click(); await ready(); await inspect('page2-complete', done(30, 2));
      await expect(page.locator('.company-card')).toHaveCount(5); await expect(input()).toHaveValue('Later unapplied 中文');
      await page.getByLabel('Status', { exact: true }).selectOption('ready'); await ready(); await inspect('ready-filter-complete', done(4));
      const readyPayload = await get('/api/companies?status=ready&page=1&page_size=25');
      damage = 'items'; const modalRead = hold();
      await page.getByRole('button', { name: 'Refresh companies', exact: true }).click(); await modalRead.started.promise;
      const card = page.locator('.company-card').first(); await card.click(); const dialog = page.getByRole('dialog'), close = dialog.getByRole('button', { name: 'Close company details', exact: true });
      await status(true).evaluate(node => { window.companyModalReadOwner = node; }); const dialogOwner = await dialog.elementHandle();
      await inspect('modal-pending', 'Refreshing Company list. Last loaded details remain available.', true); await expect(close).toBeFocused();
      modalRead.release.resolve(); gate = null;
      await expect(dialog.getByRole('alert')).toContainText('Company list response is incomplete or invalid'); await inspect('modal-failure', '', true);
      await expect(dialog.locator('.modal-description')).toHaveText(readyPayload.items[0].ai_description);
      damage = null; const modalRetry = hold(), retry = dialog.getByRole('button', { name: 'Retry company list', exact: true });
      const retryOwner = await retry.elementHandle(); await retry.focus(); await page.keyboard.press('Enter'); await modalRetry.started.promise;
      await inspect('modal-retry-pending', 'Refreshing Company list. Last loaded details remain available.', true);
      expect(await retryOwner.evaluate(node => node === document.activeElement)).toBe(true);
      await page.keyboard.press('Tab'); await expect(close).toBeFocused();
      modalRetry.release.resolve(); gate = null; await ready(); await inspect('modal-retry-complete', done(4), true);
      expect(await dialogOwner.evaluate(node => node === document.querySelector('dialog[open]'))).toBe(true); await expect(close).toBeFocused();
      await status(true).scrollIntoViewIfNeeded(); await dialog.screenshot({ path: info.outputPath('modal-read-status.png') });
      await page.keyboard.press('Escape'); await expect(card).toBeFocused(); await inspect('modal-return-quiet', done(4));
      await input().fill('NoSuchCompany'); await page.getByRole('button', { name: 'Search', exact: true }).click(); await ready();
      await inspect('zero-complete', done(0)); await expect(page.getByText('No companies matched the current query.', { exact: true })).toBeVisible();
      await input().fill('Unapplied after zero'); await inspect('zero-later-draft-quiet', done(0));
      damage = 'items'; const old = hold(); await input().fill('Ready'); await page.getByRole('button', { name: 'Search', exact: true }).click(); await old.started.promise;
      damage = null; gate = null; await input().fill('Ready Company'); await page.getByRole('button', { name: 'Search', exact: true }).click(); await ready();
      await inspect('replacement-complete', done(4)); old.release.resolve(); await routes.remove(); await inspect('obsolete-error-quiet', done(4));
      await expect(listError()).toHaveCount(0); await expect(page.locator('.company-card')).toHaveCount(4);
      const geometry = await page.evaluate(() => ({ width: document.querySelector('main').clientWidth,
        scroll: document.querySelector('main').scrollWidth, rootFont: getComputedStyle(document.documentElement).fontSize }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1); expect(geometry.rootFont).toBe(`${16 * scale}px`);
      await status(false).scrollIntoViewIfNeeded(); await page.screenshot({ path: info.outputPath('page-read-status.png') });
      const after = await get('/api/test/company-list-state'); expect(after).toEqual(before); expect(commands).toEqual([]); expect(errors).toEqual([]);
      await writeFile(info.outputPath('company-read-announcement-report.json'), JSON.stringify({ project: info.project.name, width, scale,
        before, after, observations, reads, geometry, commands, errors }, null, 2) + '\n');
    } finally { for (const pending of gates) pending.release.resolve(); await routes.remove(); }
  });
}
