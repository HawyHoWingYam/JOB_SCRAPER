import { expect } from '@playwright/test';
import { test } from './routeLifecycle';

const baseApi = process.env.COMPANY_MODAL_RETRY_API;
async function expectNativeBackground(page, modalOpen) {
  const session = await page.context().newCDPSession(page);
  try {
    const tree = await session.send('Accessibility.getFullAXTree');
    expect(tree.nodes.filter(node => !node.ignored && node.role?.value === 'navigation' && node.name?.value === 'Main navigation')).toHaveLength(modalOpen ? 0 : 1);
    expect(tree.nodes.filter(node => !node.ignored && node.role?.value === 'dialog')).toHaveLength(modalOpen ? 1 : 0);
    if (modalOpen) {
      const { root } = await session.send('DOM.getDocument');
      const { nodeId } = await session.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'nav' });
      const { nodes } = await session.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
      expect(nodes).toHaveLength(1); expect(nodes[0].ignored).toBe(true);
      expect(nodes[0].ignoredReasons.map(reason => reason.name)).toContain('activeModalDialog');
    }
  } finally { await session.detach(); }
}

for (const width of [1366, 760, 320]) {
  for (const scale of [1, 2]) {
    test(`actual Company detail list retry at ${width}px/${scale * 100}%`, async ({ page, routes }, info) => {
      test.skip(!baseApi, 'Requires four explicitly owned populated Company APIs');
      const origin = new URL(baseApi);
      origin.port = String(Number(origin.port) + (info.project.name === 'loaded' ? 2 : 0) + (width === 320 ? 1 : 0));
      const api = origin.origin, commands = [], errors = [], listReads = [], gates = [];
      const get = async path => {
        const response = await page.request.get(`${api}${path}`);
        expect(response.ok()).toBe(true); return response.json();
      };
      const run = await get('/api/companies/enrichment-runs/current');
      const full = await get(`/api/companies/enrichment-runs/${run.id}/items`);
      const list = await get('/api/companies?status=all&page=1&page_size=25');
      const failure = full.items.find(item => item.status === 'failed' && list.items.some(company => company.id === item.company_id));
      const saved = list.items.find(company => company.id === failure.company_id);
      await get('/api/capabilities');
      const snapshot = await get('/api/test/company-description-state');
      expect(Object.keys(snapshot)).toHaveLength(44);
      let hold = null, failList = false, failureId = 'modal-list-original';
      const begin = fail => {
        let release;
        const gate = new Promise(resolve => { release = resolve; });
        const owner = { gate, release, arrived: false, delivered: 0 };
        failList = fail; hold = owner; gates.push(owner); return owner;
      };
      page.on('pageerror', error => errors.push(error.message));
      await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
        const request = route.request(), url = new URL(request.url());
        if (request.method() !== 'GET') commands.push(request.method());
        if (url.pathname === '/api/companies') listReads.push({ q: url.searchParams.get('q'), status: url.searchParams.get('status'), page: url.searchParams.get('page') });
        const actual = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
        expect(actual.ok()).toBe(true);
        const owner = url.pathname === '/api/companies' ? hold : null;
        if (owner) { owner.arrived = true; await owner.gate; }
        if (url.pathname === '/api/companies' && failList) await route.fulfill({ status: 503,
          headers: { 'X-Request-ID': failureId }, json: { detail: 'Controlled Company modal list delivery failure' } });
        else await route.fulfill({ response: actual });
        if (owner) owner.delivered++;
      });
      try {
        await page.setViewportSize({ width, height: 900 });
        await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
          document.documentElement.style.fontSize = `${scale * 100}%`;
        }, { once: true }), scale);
        await page.goto('/#companies');
        await expect(page.getByRole('status', { name: 'Latest Company run' })).toContainText('4500 succeeded, 500 failed');
        const input = page.getByRole('textbox', { name: 'Search companies', exact: true });
        await input.fill(saved.name); await input.press('Enter');
        await expect(page.getByText('No companies matched the current query.', { exact: true })).toBeVisible();
        await page.getByLabel('Status', { exact: true }).selectOption('all');
        const card = page.getByRole('button', { name: `Open details for ${saved.name}`, exact: true });
        await expect(card).toContainText('Failed');
        await expect(page.locator('.companies-run-refresh > button').nth(1)).toHaveAttribute('aria-disabled', 'false');
        await input.fill('Unapplied modal recovery draft');
        failList = true;
        await page.getByRole('button', { name: 'Refresh companies', exact: true }).click();
        await expect(page.getByRole('alert', { name: 'Company list read error' })).toContainText(failureId);
        await card.click();
        const dialog = page.getByRole('dialog'), originalDialog = await dialog.elementHandle();
        const close = dialog.getByRole('button', { name: 'Close company details', exact: true });
        const retry = dialog.locator('.company-list-read-notice button.companies-search-button');
        const originalRetry = await retry.elementHandle();
        const observations = [];
        for (const [index, scenario] of [{ fail: true, depart: false }, { fail: true, depart: true }, { fail: false, depart: false }].entries()) {
          failureId = `modal-list-current-${index}`;
          const before = listReads.length, owner = begin(scenario.fail);
          await retry.focus(); await page.keyboard.press('Enter'); await expect.poll(() => owner.arrived).toBe(true);
          await expect(retry).toBeFocused(); await expect(retry).toHaveAttribute('aria-disabled', 'true');
          await expect(retry).toHaveAttribute('aria-busy', 'true'); await expect(retry).toHaveText('Refreshing company list...');
          expect(await retry.evaluate(element => element.disabled)).toBe(false);
          expect(await retry.evaluate((element, prior) => element === prior, originalRetry)).toBe(true);
          await expect(dialog.locator('.company-list-read-notice')).toHaveAttribute('role', 'status');
          await expect(dialog.locator('.company-list-read-notice')).toContainText('Last loaded details remain available');
          await expect(dialog.locator('.company-list-read-notice .request-diagnostic')).toHaveCount(0);
          await expect(dialog).toContainText(saved.ai_description); await expect(dialog).toContainText(failure.error_message);
          expect(await dialog.evaluate((element, prior) => element === prior, originalDialog)).toBe(true);
          await page.keyboard.press('Enter'); await page.keyboard.press('Space'); await retry.evaluate(element => { element.click(); element.click(); });
          expect(listReads).toHaveLength(before + 1);
          expect(listReads.at(-1)).toEqual({ q: saved.name, status: 'all', page: '1' });
          const geometry = await retry.evaluate(element => {
            const box = element.getBoundingClientRect(), style = getComputedStyle(element), content = element.closest('.modal-content');
            const wordFits = [...element.textContent.matchAll(/\S+/g)].every(match => {
              const range = document.createRange(); range.setStart(element.firstChild, match.index); range.setEnd(element.firstChild, match.index + match[0].length);
              const lines = [...range.getClientRects()];
              return lines.length === 1 && lines[0].x >= box.x - 1 && lines[0].right <= box.right + 1;
            });
            return { font: parseFloat(style.fontSize), height: box.height, width: box.width, outline: style.outlineStyle,
              outlineWidth: parseFloat(style.outlineWidth), contentClient: content.clientWidth, contentScroll: content.scrollWidth, wordFits };
          });
          expect(geometry.font).toBe(14 * scale); expect(geometry.height).toBeGreaterThanOrEqual(42);
          expect(geometry.outlineWidth).toBeGreaterThan(0); expect(geometry.outline).not.toBe('none');
          expect(geometry.contentScroll).toBeLessThanOrEqual(geometry.contentClient + 1); expect(geometry.wordFits).toBe(true);
          await expect(retry).toBeInViewport();
          if (index === 0) {
            await input.evaluate(element => element.focus()); await expect(retry).toBeFocused();
            await expectNativeBackground(page, true);
            await page.screenshot({ path: `/tmp/company-modal-oct9zzza-${info.project.name}-${width}-${scale}-pending.png` });
          }
          await page.keyboard.press('Tab'); await expect(close).toBeFocused();
          if (!scenario.depart) { await page.keyboard.press('Shift+Tab'); await expect(retry).toBeFocused(); }
          owner.release(); await expect.poll(() => owner.delivered).toBe(1); hold = null;
          if (scenario.fail) {
            await expect(retry).toHaveAttribute('aria-disabled', 'false'); await expect(retry).toHaveAttribute('aria-busy', 'false');
            await expect(retry).toHaveText('Retry company list');
            await expect(dialog.locator('.company-list-read-notice')).toHaveAttribute('role', 'alert');
            await expect(dialog.locator('.company-list-read-notice')).toContainText(failureId);
            expect(await retry.evaluate((element, prior) => element === prior, originalRetry)).toBe(true);
            await expect(scenario.depart ? close : retry).toBeFocused();
          } else { await expect(retry).toHaveCount(0); await expect(close).toBeFocused(); }
          expect(await get('/api/test/company-description-state')).toEqual(snapshot);
          observations.push({ ...scenario, geometry, listReads: listReads.length - before });
        }
        await page.keyboard.press('Escape'); await expect(card).toBeFocused();
        failList = true;
        await page.getByRole('button', { name: 'Refresh companies', exact: true }).click();
        await expect(page.getByRole('alert', { name: 'Company list read error' })).toContainText(failureId);
        await card.click(); await retry.focus();
        const late = begin(true); await page.keyboard.press('Enter'); await expect.poll(() => late.arrived).toBe(true);
        await expect(retry).toBeFocused(); await page.keyboard.press('Escape'); await expect(card).toBeFocused();
        late.release(); await expect.poll(() => late.delivered).toBe(1); hold = null;
        await expect(page.getByRole('dialog')).toHaveCount(0); await expect(card).toBeFocused();
        await expect(page.getByRole('alert', { name: 'Company list read error' })).toContainText(failureId);
        failList = false;
        await page.getByRole('button', { name: 'Retry company list', exact: true }).click();
        await expect(page.locator('.companies-run-refresh > button').nth(0)).toHaveAttribute('aria-disabled', 'false');
        await expect(page.getByRole('alert')).toHaveCount(0);
        if (width === 320 && scale === 2) {
          failList = true;
          await page.getByRole('button', { name: 'Refresh companies', exact: true }).click();
          await expect(page.getByRole('alert', { name: 'Company list read error' })).toContainText(failureId);
          await card.click(); await page.emulateMedia({ forcedColors: 'active' }); await retry.focus();
          const forced = begin(false); await page.keyboard.press('Enter'); await expect.poll(() => forced.arrived).toBe(true);
          await expect(retry).toBeFocused(); await expect(retry).toHaveAttribute('aria-disabled', 'true');
          await page.screenshot({ path: `/tmp/company-modal-oct9zzza-${info.project.name}-forced-pending.png` });
          forced.release(); await expect.poll(() => forced.delivered).toBe(1); hold = null;
          await expect(close).toBeFocused(); await page.keyboard.press('Escape'); await expect(card).toBeFocused();
        }
        await expect(input).toHaveValue('Unapplied modal recovery draft');
        await expect(page.getByText(/^Showing:/)).toContainText(saved.name);
        await expectNativeBackground(page, false);
        expect(await get('/api/test/company-description-state')).toEqual(snapshot);
        expect(await get(`/api/companies/enrichment-runs/${run.id}/items`)).toEqual(full);
        expect(commands).toEqual([]); expect(errors).toEqual([]);
        console.log(JSON.stringify({ project: info.project.name, width, scale, observations, tables: 44, commands: 0, errors: 0 }));
      } finally { for (const owner of gates) owner.release(); hold = null; }
    });
  }
}
