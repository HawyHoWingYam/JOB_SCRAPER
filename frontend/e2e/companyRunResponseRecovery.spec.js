import { expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { test } from './routeLifecycle';
import { expectWholeWords } from './textGeometryAssertions';

const api = process.env.COMPANY_RUN_RESPONSE_API;
const research = process.env.COMPANY_RUN_RESPONSE_RESEARCH;

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Company run reads recover complete saved outcomes at ${width}/${scale * 100}%`, async ({ page, request, routes }, info) => {
    test.skip(!api, 'Requires a fresh owned Company run PostgreSQL canary');
    const get = async path => {
      const response = await request.get(`${api}${path}`); expect(response.status()).toBe(200); return response.json();
    };
    const original = await get('/api/companies/enrichment-runs/current');
    const before = await get('/api/test/company-run-state');
    const calls = [], errors = [], damaged = [];
    let initialDamage = true, runDamage = null, itemDamage = null;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const req = route.request(), url = new URL(req.url()), path = url.pathname + url.search;
      calls.push({ path, method: req.method() }); expect(req.method()).toBe('GET');
      const response = await route.fetch({ url: `${api}${path}`, maxRetries: 0 }); expect(response.status()).toBe(200);
      if (initialDamage && url.pathname.endsWith('/enrichment-runs/current')) await route.fulfill({ response, json: {} });
      else if (runDamage && url.pathname.endsWith(`/enrichment-runs/${original.id}`)) {
        await route.fulfill({ response, json: runDamage(await response.json()) });
      } else if (itemDamage && url.pathname.endsWith('/items')) await route.fulfill({ response, json: itemDamage(await response.json()) });
      else await route.fulfill({ response });
    });
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(scale => {
      document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${scale * 100}%`; }, { once: true });
    }, scale);
    await page.goto('/#companies');
    await expect(page.getByRole('alert')).toContainText('The latest run status is unavailable');
    await expect(page.getByRole('status', { name: 'Latest Company run' })).toHaveCount(0);
    await page.getByLabel('Status', { exact: true }).selectOption('all');
    const card = page.getByRole('button', { name: 'Open details for Saved Company 29 香港', exact: true });
    await expect(card).toBeVisible();
    const input = page.getByRole('textbox', { name: 'Search companies', exact: true });
    await input.fill('later unapplied draft');
    const refresh = page.getByRole('button', { name: 'Refresh run status', exact: true });
    const panel = page.getByRole('status', { name: 'Latest Company run' });
    const read = async () => {
      await expect(refresh).toHaveAttribute('aria-busy', 'false'); await refresh.focus(); await page.keyboard.press('Enter');
    };
    const recovered = async () => {
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(refresh).toHaveAttribute('aria-busy', 'false');
      await expect(panel).toContainText('2 succeeded, 1 failed'); await expect(card).toContainText('Failed');
      await expect(input).toHaveValue('later unapplied draft');
    };
    initialDamage = false; await read(); await recovered();
    for (const [name, damage] of [
      ['null exact run', () => null], ['wrong identity', run => ({ ...run, id: 'another-run' })],
      ['string count', run => ({ ...run, failed_items: '1' })],
      ['missing count', run => ({ ...run, total_items: undefined })],
      ['unusable Company name', run => ({ ...run, current_company_name: {} })],
    ]) {
      runDamage = damage; await read();
      await expect(page.getByRole('alert')).toContainText('Showing the last known run status');
      await expect(panel).toContainText('2 succeeded, 1 failed'); await expect(card).toContainText('Failed');
      await expect(refresh).toBeFocused(); damaged.push(name);
      runDamage = null; await read(); await recovered();
    }
    for (const [name, damage] of [
      ['missing items', () => ({})], ['mixed null row', result => ({ items: [...result.items, null] })],
      ['duplicate membership', result => ({ items: [...result.items, result.items[0]] })],
      ['wrong run membership', result => ({ items: [{ ...result.items[0], run_id: 'another-run' }] })],
      ['outside visible scope', result => ({ items: [{ ...result.items[0], company_id: 'outside-company' }] })],
    ]) {
      itemDamage = damage; await read();
      await expect(page.getByRole('alert')).toContainText('Previously loaded item results are retained');
      await expect(card).toContainText('Failed'); await expect(panel).toContainText('2 succeeded, 1 failed');
      await expect(refresh).toHaveAttribute('aria-busy', 'false');
      await expectWholeWords(refresh, 4); damaged.push(name);
      if (research && width === 320 && scale === 2 && name === 'missing items') {
        await mkdir(`${research}/screenshots`, { recursive: true });
        await page.getByRole('alert').screenshot({ path: `${research}/screenshots/${info.project.name}-retained-items.png` });
      }
      await card.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText('Saved useful description for Saved Company 29 香港.');
      await expect(dialog).toContainText('Saved failure evidence remains available.');
      await page.keyboard.press('Escape'); await expect(card).toBeFocused();
      itemDamage = null; await read(); await recovered();
    }
    const geometry = await page.locator('main').evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth }));
    expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
    await input.fill('Saved Company 00'); await page.getByRole('button', { name: 'Search', exact: true }).click();
    const emptyMember = page.getByRole('button', { name: 'Open details for Saved Company 00 香港', exact: true });
    await expect(emptyMember).toContainText('AI Ready'); await expect(panel).toContainText('1 failed');
    await expect(page.getByRole('alert')).toHaveCount(0);
    const after = await get('/api/test/company-run-state'); expect(after).toEqual(before);
    expect(Object.keys(after)).toHaveLength(44); expect(errors).toEqual([]);
    expect(calls.every(call => call.method === 'GET')).toBe(true); await routes.remove();
    if (research) await writeFile(`${research}/native-${info.project.name}-${width}-${scale}.json`,
      JSON.stringify({ original, before, after, calls, errors, damaged, geometry }, null, 2) + '\n');
  });
}
