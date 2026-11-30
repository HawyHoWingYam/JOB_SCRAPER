import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import { mkdir, writeFile } from 'node:fs/promises';
import { expectWholeWords } from './textGeometryAssertions';

const api = process.env.COMPANY_CURRENT_API;
const evidence = process.env.COMPANY_CURRENT_EVIDENCE;

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) for (const kind of ['handoff', 'completion']) {
  test(`actual Company ${kind} keeps current identity coherent at ${width}/${scale * 100}%`, async ({ page, request, routes }, info) => {
    test.skip(!api, 'Requires explicitly owned Company current-identity API.');
    const get = async path => { const response = await request.get(`${api}${path}`); expect(response.status()).toBe(200); return response.json(); };
    const reset = await get('/api/test/company-current-arm?kind=reset');
    const alpha = reset.identities['Company Alpha'], beta = reset.identities['Company Beta'];
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true }), scale);
    let mode = 'actual', release, gate;
    const calls = [], delivered = [], commands = [], errors = [], phases = [];
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async (route, req) => {
      const url = new URL(req.url()), path = url.pathname + url.search, delivery = mode;
      calls.push({ method: req.method(), path, delivery });
      if (req.method() !== 'GET') { commands.push(path); await route.fulfill({ status: 405, json: { detail: 'Read-only Company fixture' } }); return; }
      const response = await route.fetch({ url: `${api}${path}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      const metadata = url.pathname.startsWith('/api/companies/enrichment-runs/') && !url.pathname.endsWith('/items');
      if (metadata) {
        delivered.push({ delivery, payload: await response.json() });
        if (delivery === 'held-failure') await gate;
        if (delivery.includes('failure')) { await route.fulfill({ status: 503, json: { detail: 'Controlled Company status delivery failure' } }); return; }
      }
      await route.fulfill({ response });
    });
    const refresh = page.getByRole('button', { name: /^(Refresh run status|Refreshing run status\.\.\.)$/ });
    const current = page.locator('.companies-progress-current');
    const alphaCard = page.getByRole('button', { name: 'Open details for Company Alpha', exact: true });
    async function settled() { await expect(refresh).toHaveAttribute('aria-busy', 'false'); }
    async function record(phase) {
      const bounds = await page.locator('main').evaluate(main => ({ client: main.clientWidth, scroll: main.scrollWidth,
        document: document.documentElement.scrollWidth, viewport: innerWidth }));
      expect(bounds.scroll).toBeLessThanOrEqual(bounds.client + 1); expect(bounds.document).toBeLessThanOrEqual(width);
      phases.push({ phase, bounds, current: await current.allTextContents() });
    }
    try {
      await page.goto('/#companies');
      await expect(page.getByLabel('Status', { exact: true })).toBeEnabled();
      await page.getByLabel('Status', { exact: true }).selectOption('all'); await expect(alphaCard).toBeVisible();
      await page.getByLabel('Search companies', { exact: true }).fill('unapplied Company draft');
      await alphaCard.click();
      await expect(page.getByRole('dialog')).toContainText('Retained Alpha description.');
      await page.getByRole('button', { name: 'Close company details', exact: true }).click();
      await expect(alphaCard).toBeFocused();
      await get('/api/test/company-current-arm?kind=none');
      await refresh.focus(); await page.keyboard.press('Enter'); await settled();
      await expect(current).toHaveText('Current company: Company Alpha');
      const arm = await get(`/api/test/company-current-arm?kind=${kind}`);
      expect(arm.armed).toBe(kind);
      const before = await get('/api/test/company-current-state');
      const deliveryStart = delivered.length;
      await refresh.focus(); await page.keyboard.press('Enter'); await settled();
      const payload = delivered.slice(deliveryStart).find(item => item.payload?.current_company_id === alpha)?.payload;
      expect(payload).toBeTruthy();
      expect([payload.status, payload.current_company_id, payload.current_company_name, payload.pending_items, payload.completed_items])
        .toEqual(['running', alpha, 'Company Alpha', 1, 0]);
      const afterTransition = await get('/api/test/company-current-state');
      expect(afterTransition.commits).toEqual([{ kind, after_reader_statement: true }]);
      expect(afterTransition.run).toEqual({ status: kind === 'completion' ? 'completed' : 'running',
        name: kind === 'completion' ? null : 'Company Beta', pending: 0, completed: kind === 'completion' ? 2 : 1 });
      const changed = Object.keys(before.tables).filter(name => JSON.stringify(before.tables[name]) !== JSON.stringify(afterTransition.tables[name]));
      expect(changed.sort()).toEqual(['company_enrichment_run_items', 'company_enrichment_runs']);
      expect(Object.keys(before.tables)).toHaveLength(44);
      await refresh.focus(); await page.keyboard.press('Enter'); await settled();
      if (kind === 'handoff') await expect(current).toHaveText('Current company: Company Beta');
      else await expect(page.getByRole('status', { name: 'Latest Company run', exact: true })).toContainText('2 succeeded, 0 failed');
      const latest = delivered.at(-1).payload;
      expect([latest.current_company_id, latest.current_company_name]).toEqual(kind === 'handoff' ? [beta, 'Company Beta'] : [null, null]);
      await record('next-current');
      mode = 'held-failure'; gate = new Promise(resolve => { release = resolve; });
      await refresh.focus(); await page.keyboard.press('Enter');
      await expect(refresh).toHaveAttribute('aria-busy', 'true'); await record('retained-pending');
      release(); await expect(page.getByRole('alert')).toContainText('Showing the last known run status.'); await settled();
      await expect(refresh).toBeFocused();
      await expectWholeWords(page.getByRole('alert'), 5); await record('retained-failure');
      mode = 'actual'; await page.keyboard.press('Enter'); await settled();
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(page.getByLabel('Search companies', { exact: true })).toHaveValue('unapplied Company draft');
      await alphaCard.click(); await expect(page.getByRole('dialog')).toContainText('Retained Alpha description.');
      await page.getByRole('button', { name: 'Close company details', exact: true }).click(); await expect(alphaCard).toBeFocused();
      expect(new URL(page.url()).hash).toBe('#companies');
      await page.reload(); await settled();
      if (kind === 'handoff') await expect(current).toHaveText('Current company: Company Beta');
      else await expect(page.getByRole('status', { name: 'Latest Company run', exact: true })).toContainText('2 succeeded, 0 failed');
      await record('reloaded'); await routes.remove();
      const after = await get('/api/test/company-current-state'); expect(after).toEqual(afterTransition);
      expect(commands).toEqual([]); expect(errors).toEqual([]);
      if (evidence) {
        await mkdir(evidence, { recursive: true }); const stem = `${info.project.name}-${width}-${scale}-${kind}`;
        await writeFile(`${evidence}/${stem}.json`, JSON.stringify({ before, afterTransition, after, delivered, calls, phases, commands, errors }, null, 2) + '\n');
        if (width === 320 && scale === 2) await page.screenshot({ path: `${evidence}/${stem}.png` });
      }
    } finally { release?.(); }
  });
}
