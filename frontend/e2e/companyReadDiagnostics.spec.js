import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';

const api = process.env.COMPANY_DIAGNOSTIC_API;

for (const [width, scale] of [[1366, 1], [1366, 2], [760, 1], [760, 2], [320, 1], [320, 2]]) {
  test(`Company diagnostic owners preserve native recovery at ${width}px ${scale * 100}%`, async ({ page, request, routes }, testInfo) => {
    test.skip(!api, 'Requires explicitly prepared isolated Company outcome canary');
    const get = async path => {
      const response = await request.get(`${api}${path}`);
      expect(response.ok()).toBeTruthy();
      return response.json();
    };
    expect(await get('/health')).toEqual({ status: 'healthy', service: 'company-description-smoke-api' });
    const run = await get('/api/companies/enrichment-runs/current');
    expect(run.status).toBe('completed_with_failures');
    const items = await get(`/api/companies/enrichment-runs/${run.id}/items`);
    const failed = items.items.find(value => value.status === 'failed');
    expect(failed).toBeTruthy();
    const saved = await get(`/api/companies/${failed.company_id}`);
    expect(saved.ai_description.trim()).not.toBe('');
    const provider = await get('/api/test/company-retry');
    const all = await get('/api/companies?status=all&page=1&page_size=25');
    const capabilities = await get('/api/capabilities');
    expect(capabilities.ai.companies.web_search.available).toBe(true);
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(size => {
      window.companyDiagnosticCopies = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async value => { window.companyDiagnosticCopies.push(value); },
      } });
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = `${size * 100}%`;
      }, { once: true });
    }, scale);
    const calls = [], commands = [], failures = {
      discovery: `company-discovery-${run.id}-diagnostic-correlation-2026-10-09`,
      capability: `company-capability-${run.id}-diagnostic-correlation-2026-10-09`,
    };
    let heldRunDelivery = null, heldRuns = 0;
    await routes.route(/https?:\/\/[^/]+\/api\//, async route => {
      const req = route.request(), url = new URL(req.url()), path = url.pathname + url.search;
      if (req.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: {
          'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, OPTIONS',
          'access-control-allow-headers': 'Content-Type, X-Request-ID',
        } });
        return;
      }
      calls.push({ method: req.method(), path });
      if (req.method() !== 'GET') {
        commands.push({ method: req.method(), path });
        await route.fulfill({ status: 405, json: { detail: 'Read-only diagnostic verification' } });
        return;
      }
      const response = await route.fetch({ url: `${api}${path}`, maxRetries: 0 });
      const owner = url.pathname === '/api/companies' ? 'list'
        : url.pathname === '/api/capabilities' ? 'capability'
          : url.pathname.endsWith('/enrichment-runs/current') ? 'discovery'
            : url.pathname === `/api/companies/enrichment-runs/${run.id}/items` ? 'items'
              : url.pathname === `/api/companies/enrichment-runs/${run.id}` ? 'run' : null;
      if (owner === 'run' && heldRunDelivery) {
        const gate = heldRunDelivery;
        heldRuns += 1;
        await gate;
      }
      if (owner && failures[owner]) {
        expect(response.ok()).toBeTruthy();
        await route.fulfill({ status: 503, headers: {
          ...response.headers(), 'x-request-id': failures[owner],
          'access-control-expose-headers': 'X-Request-ID',
        }, json: { detail: `Controlled Company ${owner} read failure` } });
      } else await route.fulfill({ response });
    });
    const runRefresh = page.getByRole('button', { name: 'Refresh run status', exact: true });
    const results = page.getByRole('region', { name: 'Company results' });
    const settled = async () => {
      await expect(runRefresh).toBeEnabled();
      await expect(results).toHaveAttribute('aria-busy', 'false');
    };
    const copyExact = async (container, diagnostic) => {
      const copy = container.getByRole('button', { name: 'Copy diagnostic ID' });
      await copy.scrollIntoViewIfNeeded();
      const geometry = await container.evaluate(element => {
        const box = element.getBoundingClientRect();
        const code = element.querySelector('code'), button = element.querySelector('.request-diagnostic-copy');
        const target = button.getBoundingClientRect(), range = document.createRange();
        range.selectNodeContents(code);
        return { display: getComputedStyle(element.querySelector('.request-diagnostic')).display,
          userSelect: getComputedStyle(code).userSelect, width: target.width, height: target.height,
          overflow: [...range.getClientRects(), target].filter(rect => rect.width && (
            rect.left < box.left - 1 || rect.right > box.right + 1
            || rect.top < box.top - 1 || rect.bottom > box.bottom + 1)).length,
          mainClient: document.querySelector('main').clientWidth, mainScroll: document.querySelector('main').scrollWidth };
      });
      expect(geometry.display).toBe('inline-flex'); expect(geometry.userSelect).toBe('all');
      expect(geometry.width).toBeGreaterThanOrEqual(44); expect(geometry.height).toBeGreaterThanOrEqual(44);
      expect(geometry.overflow).toBe(0); expect(geometry.mainScroll).toBeLessThanOrEqual(geometry.mainClient + 1);
      const before = calls.length;
      await copy.focus(); await page.keyboard.press('Enter');
      await expect(container.getByText('Copied', { exact: true })).toBeVisible();
      expect(await page.evaluate(() => window.companyDiagnosticCopies.at(-1))).toBe(diagnostic);
      expect(calls).toHaveLength(before);
    };
    await page.goto('/#companies');
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe(`${16 * scale}px`);
    const discoveryAlert = page.getByRole('alert').filter({ hasText: 'Controlled Company discovery read failure' });
    const capabilityHelp = page.locator('#company-web-search-help');
    await expect(discoveryAlert).toContainText(failures.discovery);
    await expect(capabilityHelp).toContainText(failures.capability);
    await settled();
    await copyExact(discoveryAlert, failures.discovery);
    await copyExact(capabilityHelp, failures.capability);
    await expect(page.getByRole('checkbox', { name: 'Use Web Search for this run' })).toBeDisabled();
    delete failures.discovery;
    await runRefresh.click();
    const panel = page.getByRole('status', { name: 'Latest Company run' });
    await expect(panel).toHaveClass(/warning/);
    await expect(discoveryAlert).toHaveCount(0);
    await expect(capabilityHelp).toContainText(failures.capability);
    delete failures.capability;
    await page.reload(); // Existing capability recovery is an actual remount read.
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe(`${16 * scale}px`);
    await settled();
    await expect(page.getByRole('checkbox', { name: 'Use Web Search for this run' })).toBeEnabled();
    await expect(capabilityHelp.locator('.request-diagnostic')).toHaveCount(0);
    await page.getByLabel('Status', { exact: true }).selectOption('all');
    const cards = results.getByRole('button', { name: /^Open details for/ });
    await expect(cards).toHaveCount(all.items.length);
    const names = await cards.allTextContents();
    const search = page.getByLabel('Search companies');
    await search.fill('unapplied diagnostic draft');
    const originalHash = await page.evaluate(() => location.hash);
    const retryCommand = page.getByRole('button', { name: 'Retry failed items', exact: true });
    await expect(retryCommand).toBeEnabled();
    const ownerAlert = owner => page.getByRole('alert').filter({ hasText: `Controlled Company ${owner} read failure` });
    for (const owner of ['list', 'run', 'items']) {
      const diagnostic = `company-${owner}-${run.id}-diagnostic-correlation-2026-10-09`;
      failures[owner] = diagnostic;
      await page.getByRole('button', { name: owner === 'list' ? 'Refresh companies' : 'Refresh run status', exact: true }).click();
      const alert = ownerAlert(owner);
      await expect(alert).toContainText(diagnostic);
      await settled();
      expect(await cards.allTextContents()).toEqual(names);
      await expect(panel).toContainText('2 succeeded, 1 failed');
      await copyExact(alert, diagnostic);
      const replacement = `${diagnostic}-replacement`;
      failures[owner] = replacement;
      await page.getByRole('button', { name: owner === 'list' ? 'Retry company list' : 'Refresh run status', exact: true }).click();
      await expect(alert.locator('code')).toHaveText(replacement);
      await expect(alert.getByText('Copied', { exact: true })).toHaveCount(0);
      await settled();
      await copyExact(alert, replacement);
      const runReads = calls.filter(value => value.path.includes('/enrichment-runs/')).length;
      delete failures[owner];
      await page.getByRole('button', { name: owner === 'list' ? 'Retry company list' : 'Refresh run status', exact: true }).click();
      await expect(alert).toHaveCount(0);
      await settled();
      if (owner === 'list') expect(calls.filter(value => value.path.includes('/enrichment-runs/'))).toHaveLength(runReads);
      expect(await cards.allTextContents()).toEqual(names);
      await expect(search).toHaveValue('unapplied diagnostic draft');
      await expect(page.getByText(/^Showing:/)).toContainText('All · All company names · Page 1');
      await expect(retryCommand).toBeEnabled();
      expect(await page.evaluate(() => location.hash)).toBe(originalHash);
    }
    let releaseRun;
    heldRunDelivery = new Promise(resolve => { releaseRun = resolve; });
    try {
      await runRefresh.click();
      await expect.poll(() => heldRuns).toBe(1);
      const card = results.getByRole('button', { name: `Open details for ${saved.name}`, exact: true });
      await card.click();
      const dialog = page.getByRole('dialog');
      await dialog.evaluate(element => { window.originalCompanyDialog = element; });
      failures.list = `company-modal-${run.id}-diagnostic-correlation-2026-10-09`;
      heldRunDelivery = null; releaseRun();
      const alert = dialog.getByRole('alert').filter({ hasText: 'Controlled Company list read failure' });
      await expect(alert).toContainText(failures.list);
      await settled();
      await expect(dialog).toContainText(saved.ai_description);
      await expect(dialog).toContainText(failed.error_message);
      await copyExact(alert, failures.list);
      await page.keyboard.press('Tab');
      expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true);
      await page.screenshot({ path: `/tmp/company-read-diagnostic-oct9k-${testInfo.project.name}-${width}-${scale}.png` });
      delete failures.list;
      await alert.getByRole('button', { name: 'Retry company list', exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect(alert).toHaveCount(0);
      expect(await dialog.evaluate(element => element === window.originalCompanyDialog)).toBe(true);
      await expect(dialog).toContainText(saved.ai_description);
      await expect(dialog).toContainText(failed.error_message);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(card).toBeFocused();
      await expect(search).toHaveValue('unapplied diagnostic draft');
    } finally {
      heldRunDelivery = null; releaseRun();
    }
    expect(commands).toEqual([]);
    expect(await get(`/api/companies/enrichment-runs/${run.id}`)).toEqual(run);
    expect(await get(`/api/companies/enrichment-runs/${run.id}/items`)).toEqual(items);
    expect(await get(`/api/companies/${failed.company_id}`)).toEqual(saved);
    expect(await get('/api/test/company-retry')).toEqual(provider);
    expect(await get('/api/companies?status=all&page=1&page_size=25')).toEqual(all);
    console.log(JSON.stringify({ width, scale, runId: run.id, diagnosticOwners: ['list', 'discovery', 'run', 'items', 'capability', 'modal'], commands }));
  });
}
