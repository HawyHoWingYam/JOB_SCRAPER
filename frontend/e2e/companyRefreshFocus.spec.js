import { expect } from '@playwright/test';
import { test } from './routeLifecycle';

const baseApi = process.env.COMPANY_REFRESH_FOCUS_API;
for (const width of [1366, 320]) {
  test(`actual Company refresh keyboard focus and recovery at ${width}px`, async ({ page, routes }, info) => {
    test.skip(!baseApi, 'Requires four explicitly owned populated Company APIs');
    const origin = new URL(baseApi);
    origin.port = String(Number(origin.port) + (info.project.name === 'loaded' ? 2 : 0) + (width === 320 ? 1 : 0));
    const api = origin.origin, scale = width === 320 ? 2 : 1, reads = [], commands = [], errors = [], gates = [];
    const get = async path => {
      const response = await page.request.get(`${api}${path}`);
      expect(response.ok()).toBe(true); return response.json();
    };
    const run = await get('/api/companies/enrichment-runs/current');
    expect(run.status).toBe('completed_with_failures');
    await get('/api/capabilities');
    const list = await get('/api/companies?status=all&page=1&page_size=25');
    const full = await get(`/api/companies/enrichment-runs/${run.id}/items`);
    const failed = full.items.find(item => item.status === 'failed' && list.items.some(company => company.id === item.company_id));
    const saved = list.items.find(company => company.id === failed.company_id);
    const snapshot = await get('/api/test/company-description-state');
    expect(Object.keys(snapshot)).toHaveLength(44);
    let hold = null;
    const kindOf = path => path === '/api/companies' ? 'list'
      : path === `/api/companies/enrichment-runs/${run.id}` ? 'run'
        : path.endsWith('/items') ? 'items' : 'other';
    const begin = (kind, fail = false) => {
      let release, arrive;
      const gate = new Promise(resolve => { release = resolve; });
      const arrival = new Promise(resolve => { arrive = resolve; });
      const owner = { kind, fail, gate, release, arrival, arrive, delivered: 0 };
      hold = owner; gates.push(owner); return owner;
    };
    const counts = () => Object.fromEntries(['list', 'run', 'items'].map(kind => [kind, reads.filter(read => read.kind === kind).length]));
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url()), kind = kindOf(url.pathname);
      if (request.method() !== 'GET') commands.push(request.method());
      reads.push({ kind, query: url.search });
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(response.ok()).toBe(true);
      if (kind === 'items') expect(url.searchParams.getAll('company_ids')).toEqual([saved.id]);
      const owner = hold?.kind === kind ? hold : null;
      if (owner) {
        owner.arrive(); await owner.gate;
        if (owner.fail) await route.fulfill({ status: 503, json: { detail: `Controlled ${kind} focus read failure` } });
        else await route.fulfill({ response });
        owner.delivered++; return;
      }
      await route.fulfill({ response });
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
      const buttons = page.locator('.companies-run-refresh > button'), listButton = buttons.nth(0), runButton = buttons.nth(1);
      await expect(runButton).toHaveAttribute('aria-disabled', 'false');
      await input.fill('Later focus recovery draft');
      const observations = [];
      for (const kind of ['list', 'run', 'items']) {
        for (const scenario of [{ fail: false, depart: false }, { fail: true, depart: false }, { fail: false, depart: true }]) {
          const button = kind === 'list' ? listButton : runButton;
          const before = counts(), owner = begin(kind, scenario.fail);
          await button.focus(); await page.keyboard.press('Enter'); await owner.arrival;
          await expect(button).toHaveAttribute('aria-disabled', 'true');
          await expect(button).toHaveAttribute('aria-busy', 'true');
          expect(await button.evaluate(element => element.disabled)).toBe(false);
          await expect(button).toBeFocused();
          expect(await button.evaluate(element => element.matches(':focus-visible'))).toBe(true);
          const pending = counts();
          await page.keyboard.press('Enter'); await page.keyboard.press('Space');
          expect(counts()).toEqual(pending);
          const geometry = await button.evaluate(element => {
            const main = element.closest('main'), box = element.getBoundingClientRect(), style = getComputedStyle(element);
            return { font: parseFloat(style.fontSize), height: box.height, width: box.width, parentWidth: element.parentElement.clientWidth,
              mainClient: main.clientWidth, mainScroll: main.scrollWidth, outline: style.outlineStyle, outlineWidth: parseFloat(style.outlineWidth) };
          });
          expect(geometry.font).toBe(14 * scale); expect(geometry.height).toBeGreaterThanOrEqual(40);
          expect(geometry.width).toBeLessThanOrEqual(geometry.parentWidth + 1);
          expect(geometry.mainScroll).toBeLessThanOrEqual(geometry.mainClient + 1);
          expect(geometry.outline).not.toBe('none'); expect(geometry.outlineWidth).toBeGreaterThan(0);
          if (kind === 'run' && !scenario.fail && !scenario.depart) {
            await page.screenshot({ path: `/tmp/company-refresh-oct9zzz-${info.project.name}-${width}-pending.png` });
          }
          let next;
          if (scenario.depart) {
            if (kind === 'items') await expect(page.locator('.companies-results')).toHaveAttribute('aria-busy', 'false');
            await page.keyboard.press('Tab'); next = kind === 'list' ? runButton : card;
            await expect(next).toBeFocused();
          }
          owner.release();
          await expect(button).toHaveAttribute('aria-disabled', 'false');
          await expect(button).toHaveAttribute('aria-busy', 'false');
          await expect.poll(() => owner.delivered).toBeGreaterThan(0);
          hold = null;
          await expect(scenario.depart ? next : button).toBeFocused();
          await expect(card).toContainText('Failed');
          await expect(input).toHaveValue('Later focus recovery draft');
          if (scenario.fail) await expect(page.getByRole('alert')).toContainText(`Controlled ${kind} focus read failure`);
          else await expect(page.getByRole('alert')).toHaveCount(0);
          const after = counts();
          expect(after.run - before.run).toBe(kind === 'list' ? 0 : 1);
          if (kind === 'list') expect(after.list - before.list).toBe(1);
          expect(await get('/api/test/company-description-state')).toEqual(snapshot);
          observations.push({ kind, ...scenario, geometry, heldDeliveries: owner.delivered, metadataReads: after.run - before.run });
        }
      }
      const owner = begin('run', true);
      await runButton.focus(); await page.keyboard.press('Enter'); await owner.arrival;
      await card.focus(); await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog'), close = dialog.getByRole('button', { name: 'Close company details', exact: true });
      await expect(close).toBeFocused();
      owner.release(); await expect(runButton).toHaveAttribute('aria-disabled', 'false'); hold = null;
      await expect(close).toBeFocused(); await expect(dialog).toContainText(saved.ai_description);
      await expect(dialog).toContainText(failed.error_message);
      await page.keyboard.press('Tab'); await expect(close).toBeFocused();
      await page.keyboard.press('Shift+Tab'); await expect(close).toBeFocused();
      await page.keyboard.press('Escape'); await expect(card).toBeFocused();
      await runButton.focus(); await page.keyboard.press('Enter');
      await expect(runButton).toHaveAttribute('aria-disabled', 'false');
      await expect(page.getByRole('alert')).toHaveCount(0); await expect(runButton).toBeFocused();
      if (width === 320) {
        await page.emulateMedia({ forcedColors: 'active' });
        const forced = begin('run'); await runButton.focus(); await page.keyboard.press('Enter'); await forced.arrival;
        await expect(runButton).toBeFocused(); await expect(runButton).toHaveAttribute('aria-disabled', 'true');
        await page.screenshot({ path: `/tmp/company-refresh-oct9zzz-${info.project.name}-forced-pending.png` });
        forced.release(); await expect(runButton).toHaveAttribute('aria-disabled', 'false'); hold = null;
        await expect(runButton).toBeFocused();
      }
      await expect(input).toHaveValue('Later focus recovery draft');
      expect(await get('/api/test/company-description-state')).toEqual(snapshot);
      expect(await get(`/api/companies/enrichment-runs/${run.id}/items`)).toEqual(full);
      expect(commands).toEqual([]); expect(errors).toEqual([]);
      console.log(JSON.stringify({ project: info.project.name, width, scale, tables: 44, observations, commands: 0, errors: 0 }));
    } finally { for (const owner of gates) owner.release(); hold = null; }
  });
}
