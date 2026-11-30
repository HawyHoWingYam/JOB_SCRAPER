import { test, expect } from '@playwright/test';
import { access, writeFile } from 'node:fs/promises';
import { launchZoomContext } from './browserZoom.js';
import { trackedRouteOwner } from './routeLifecycle.js';
import { runCompanyListResponseJourney } from './companyListResponseJourney.js';
import { expectWholeWords } from './textGeometryAssertions.js';

for (const factor of [1, 2, 4]) {
  test(`actual Company read zoom ${factor * 100}%`, async ({ browserName }, info) => {
    test.skip(!process.env.COMPANY_ZOOM_API, 'Requires owned Company zoom runner');
    expect(browserName).toBe('chromium');
    const owned = await launchZoomContext(info.project.use.baseURL), page = owned.page;
    const routes = trackedRouteOwner(page), observations = [], receipts = [], commands = [], errors = [];
    const accessibility = [];
    const api = process.env.COMPANY_ZOOM_API;
    page.on('pageerror', error => errors.push(error.message));
    let baseline, roundTrip, before, after, originalResult, failure;
    const get = async path => {
      const response = await page.request.get(api + path); expect(response.status()).toBe(200); return response.json();
    };
    const zoom = async () => {
      const receipt = await owned.receipt(), metrics = await owned.metrics();
      expect(receipt.zoom).toBeCloseTo(factor, 9); expect(receipt.settings).toMatchObject({ mode: 'automatic', scope: 'per-origin' });
      expect(metrics.innerWidth).toBe(1280 / factor); expect(metrics.innerHeight).toBe(900 / factor);
      expect(metrics.dpr).toBeCloseTo(baseline.dpr * factor, 9);
      expect(metrics.rootFont).toBe('16px'); expect(metrics.rootInlineFont).toBe(''); expect(metrics.visualScale).toBe(1);
      return { receipt, metrics };
    };
    const observe = async (stage, action) => {
      await expect(action).toBeVisible();
      await action.scrollIntoViewIfNeeded(); await action.focus(); await expect(action).toBeFocused();
      const current = await zoom();
      const geometry = await action.evaluate(element => {
        const rect = element.getBoundingClientRect(), main = document.querySelector('main');
        const modal = document.querySelector('dialog[open] .modal-content');
        const style = getComputedStyle(element), focusVisible = element.matches(':focus-visible');
        const outlineExtent = style.outlineStyle !== 'none'
          ? parseFloat(style.outlineWidth) + Math.max(0, parseFloat(style.outlineOffset)) : 0;
        const clip = (modal || main).getBoundingClientRect();
        const x = Math.max(0, rect.x, clip.x), y = Math.max(0, rect.y, clip.y);
        const right = Math.min(innerWidth, rect.right, clip.right), bottom = Math.min(innerHeight, rect.bottom, clip.bottom);
        return { tag: element.tagName, composite: element.classList.contains('company-card'), focusVisible, outlineExtent, clipTop: clip.y,
          clipBottom: clip.bottom, x: rect.x, y: rect.y,
          right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height,
          visibleWidth: right - x, visibleHeight: bottom - y,
          hit: element.contains(document.elementFromPoint((x + right) / 2, (y + bottom) / 2)),
          main: [main.scrollWidth, main.clientWidth], modal: modal ? [modal.scrollWidth, modal.clientWidth] : null };
      });
      const screenshot = await owned.capture(info.outputPath(`action-${observations.length}.png`));
      observations.push({ stage, ...current, geometry, screenshot });
      expect(geometry.width).toBeGreaterThanOrEqual(24); expect(geometry.height).toBeGreaterThanOrEqual(24);
      expect(geometry.x).toBeGreaterThanOrEqual(-1); expect(geometry.right).toBeLessThanOrEqual(current.metrics.innerWidth + 1);
      expect(geometry.visibleWidth).toBeGreaterThanOrEqual(24); expect(geometry.visibleHeight).toBeGreaterThanOrEqual(24);
      expect(geometry.hit, stage).toBe(true); expect(geometry.main[0]).toBeLessThanOrEqual(geometry.main[1] + 1);
      if (geometry.modal) expect(geometry.modal[0]).toBeLessThanOrEqual(geometry.modal[1] + 1);
      // A whole composite card can exceed a short viewport. Native fields and
      // buttons still require their complete action box to fit vertically.
      if (!geometry.composite) {
        expect(geometry.y, stage).toBeGreaterThanOrEqual(Math.max(0, geometry.clipTop) - 1);
        expect(geometry.bottom, stage).toBeLessThanOrEqual(Math.min(current.metrics.innerHeight, geometry.clipBottom) + 1);
        if (geometry.modal && geometry.outlineExtent) {
          expect(geometry.y - geometry.outlineExtent, stage + ' focus outline top').toBeGreaterThanOrEqual(geometry.clipTop);
          expect(geometry.bottom + geometry.outlineExtent, stage + ' focus outline bottom').toBeLessThanOrEqual(geometry.clipBottom);
        }
      }
    };
    try {
      const setup = new URL('/__company_zoom_setup__', info.project.use.baseURL).href;
      await page.route(setup, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Owned zoom setup</title>' }));
      await page.goto(setup); baseline = await owned.metrics();
      expect(baseline.innerWidth).toBe(1280); expect(baseline.innerHeight).toBe(900);
      await owned.setZoom(factor); await page.unroute(setup);
      before = await get('/api/test/company-list-state'); expect(Object.keys(before)).toHaveLength(44);
      originalResult = await runCompanyListResponseJourney({ page, routes, testInfo: info, api,
        width: 1280 / factor, scale: 1, viewportSetup: false, afterOpen: zoom, observe });
      expect(originalResult.after).toEqual(before);
      const ready = await get('/api/companies?status=ready&q=Ready+Company&page=1&page_size=25');
      const saved = ready.items[0]; expect(saved.name).toContain('Accessibility Operations');
      const currentCompany = await get('/api/companies/' + saved.id);
      expect(currentCompany).toMatchObject({ id: saved.id, name: saved.name, company_id: saved.company_id,
        ai_description: saved.ai_description, ai_description_updated_at: saved.ai_description_updated_at,
        location: saved.location });
      const input = page.getByRole('textbox', { name: 'Search companies', exact: true });
      await input.fill('Unapplied Company zoom draft 中文');
      const values = () => page.locator('input, select').evaluateAll(elements =>
        elements.map(element => ({ id: element.id, value: element.value, checked: element.checked })));
      const prior = await values(); await owned.setZoom(factor === 1 ? 2 : 1); await owned.setZoom(factor);
      expect(await values()).toEqual(prior); roundTrip = { passed: true, preservedFields: prior.length, factor };
      let failList = true;
      await routes.route(url => url.pathname.startsWith('/api/'), async route => {
        const request = route.request(), url = new URL(request.url());
        if (request.method() !== 'GET') { commands.push(url.pathname); await route.abort(); return; }
        const response = await route.fetch({ url: api + url.pathname + url.search, maxRetries: 0 });
        expect(response.status()).toBe(200);
        receipts.push({ path: url.pathname, query: url.search, delivered: failList && url.pathname === '/api/companies' ? 503 : 200 });
        if (failList && url.pathname === '/api/companies') await route.fulfill({ status: 503,
          headers: { 'X-Request-ID': 'company-zoom-retained-list' }, json: { detail: 'Controlled Company list delivery failure' } });
        else await route.fulfill({ response });
      });
      const refresh = page.getByRole('button', { name: 'Refresh companies', exact: true });
      await observe('explicit failed list refresh', refresh); await refresh.click();
      await expect(page.getByRole('alert', { name: 'Company list read error' })).toContainText('company-zoom-retained-list');
      const card = page.getByRole('button', { name: `Open details for ${saved.name}`, exact: true });
      await observe('retained long Company card', card); await card.click();
      const dialog = page.getByRole('dialog'), close = dialog.getByRole('button', { name: 'Close company details', exact: true });
      await expect(close).toBeFocused(); await observe('retained modal Close', close);
      await expect(dialog.getByRole('heading', { name: saved.name, exact: true })).toBeVisible();
      await expectWholeWords(dialog.locator('#company-detail-title'), 4);
      await expect(dialog.locator('time')).toHaveAttribute('datetime', saved.ai_description_updated_at);
      await expect(dialog.locator('.modal-description')).toContainText(saved.ai_description);
      await input.evaluate(element => element.focus()); await expect(close).toBeFocused();
      const client = await owned.context.newCDPSession(page);
      try {
        const tree = await client.send('Accessibility.getFullAXTree');
        expect(tree.nodes.filter(node => !node.ignored && node.role?.value === 'dialog')).toHaveLength(1);
        expect(tree.nodes.filter(node => !node.ignored && node.role?.value === 'navigation' && node.name?.value === 'Main navigation')).toHaveLength(0);
        const { root } = await client.send('DOM.getDocument');
        const { nodeId } = await client.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'nav' });
        const partial = await client.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
        expect(partial.nodes[0].ignored).toBe(true);
        expect(partial.nodes[0].ignoredReasons.map(reason => reason.name)).toContain('activeModalDialog');
        accessibility.push({ stage: 'open', dialogs: tree.nodes.filter(node => !node.ignored && node.role?.value === 'dialog').length,
          navigation: tree.nodes.filter(node => !node.ignored && node.role?.value === 'navigation' && node.name?.value === 'Main navigation').length,
          ignoredReasons: partial.nodes[0].ignoredReasons.map(reason => reason.name) });
      } finally { await client.detach(); }
      await owned.context.grantPermissions(['clipboard-read', 'clipboard-write']);
      const copy = dialog.getByRole('button', { name: 'Copy diagnostic ID', exact: true });
      await page.keyboard.press('Tab'); await expect(copy).toBeFocused(); await observe('modal diagnostic copy', copy);
      const count = receipts.length; await page.keyboard.press('Enter');
      await expect(dialog.getByText('Copied', { exact: true })).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('company-zoom-retained-list');
      expect(receipts).toHaveLength(count);
      const retry = dialog.getByRole('button', { name: 'Retry company list', exact: true });
      await page.keyboard.press('Tab'); await expect(retry).toBeFocused(); await observe('modal GET retry', retry);
      failList = false; await page.keyboard.press('Enter');
      await expect(dialog.getByRole('alert')).toHaveCount(0); await expect(close).toBeFocused();
      expect(receipts.filter(row => row.path === '/api/companies')).toHaveLength(2);
      for (const row of receipts.filter(row => row.path === '/api/companies')) {
        expect(new URLSearchParams(row.query).get('q')).toBe('Ready Company');
        expect(new URLSearchParams(row.query).get('status')).toBe('ready');
      }
      await dialog.locator('.modal-content').evaluate(element => { element.scrollTop = element.scrollHeight; });
      await page.keyboard.press('Tab'); await expect(close).toBeFocused(); await observe('Close revealed after saved content scroll', close);
      await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(card).toBeFocused();
      const released = await owned.context.newCDPSession(page);
      try {
        const tree = await released.send('Accessibility.getFullAXTree');
        expect(tree.nodes.filter(node => !node.ignored && node.role?.value === 'navigation' && node.name?.value === 'Main navigation')).toHaveLength(1);
        expect(tree.nodes.filter(node => !node.ignored && node.role?.value === 'dialog')).toHaveLength(0);
        accessibility.push({ stage: 'closed', dialogs: 0, navigation: 1 });
      } finally { await released.detach(); }
      await expect(input).toHaveValue('Unapplied Company zoom draft 中文');
      after = await get('/api/test/company-list-state'); expect(after).toEqual(before);
      expect(commands).toEqual([]); expect(errors).toEqual([]);
      await routes.remove(); await zoom(); await owned.capture(info.outputPath('final-native.png'));
    } catch (error) { failure = error.stack; throw error; }
    finally {
      let cleanupError;
      try { await routes.remove(); } catch (error) { cleanupError = error; }
      finally { await owned.close(); }
      let profileRemoved = false;
      try { await access(owned.profile); } catch { profileRemoved = true; }
      await writeFile(info.outputPath('company-zoom-report.json'), JSON.stringify({ factor, project: info.project.name,
        baseline, observations, roundTrip, before, after, originalResult, receipts, commands, errors, accessibility, failure,
        profile: owned.profile, profileRemoved }, null, 2) + '\n');
      expect(profileRemoved).toBe(true);
      if (cleanupError) throw cleanupError;
    }
  });
}
