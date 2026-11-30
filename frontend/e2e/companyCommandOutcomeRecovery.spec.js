import { expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { test } from './routeLifecycle';
import { expectWholeWords } from './textGeometryAssertions';

const api = process.env.COMPANY_COMMAND_API;
const research = process.env.COMPANY_COMMAND_RESEARCH;
const storageKey = 'company-enrichment-command-review:v1';

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Company commands recover accepted lost delivery at ${width}/${scale * 100}%`, async ({ page, request, routes }, info) => {
    test.skip(!api, 'Requires a fresh owned Company command PostgreSQL canary');
    const get = async path => {
      const response = await request.get(`${api}${path}`);
      expect(response.status()).toBe(200);
      return response.json();
    };
    const fixtureResponse = await request.post(`${api}/api/test/company-command/fixture`);
    expect(fixtureResponse.ok()).toBe(true);
    const fixture = await fixtureResponse.json();
    const before = await get('/api/test/company-command/state');
    expect(before.tables.app_runtime_settings.rows).toBe(1);
    const calls = [], receipts = [], errors = [], geometry = [];
    let badReview = false, holdReview = false, releaseReview;
    const reviewGate = new Promise(resolve => { releaseReview = resolve; });
    let after = null;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const req = route.request(), url = new URL(req.url()), path = url.pathname + url.search;
      calls.push({ path, method: req.method(), body: req.postData() });
      const response = await route.fetch({ url: `${api}${path}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      if (req.method() === 'POST') {
        receipts.push(await response.json());
        if (url.pathname.endsWith('/retry-failed')) await route.abort('failed');
        else await route.fulfill({ response, json: {} });
      } else if (url.pathname.endsWith('/enrichment-runs/current')) {
        if (holdReview) await reviewGate;
        if (badReview) await route.fulfill({ response, json: {} });
        else await route.fulfill({ response });
      } else await route.fulfill({ response });
    });
    try {
      await page.setViewportSize({ width, height: 900 });
      if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
      await page.addInitScript(scale => {
        document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${scale * 100}%`; }, { once: true });
      }, scale);
      await page.goto('/#companies');
      await page.getByLabel('Status', { exact: true }).selectOption('all');
      const card = page.getByRole('button', { name: `Open details for ${fixture.title}`, exact: true });
      await expect(card).toContainText('AI Ready');
      await page.getByRole('combobox', { name: 'Mode', exact: true }).selectOption('regenerate_existing');
      await page.getByLabel('Run size', { exact: true }).fill('1');
      page.once('dialog', dialog => dialog.accept());
      await page.getByRole('button', { name: 'Regenerate Existing Descriptions', exact: true }).click();
      const region = page.getByRole('region', { name: 'Unconfirmed Company run command', exact: true });
      await expect(region).toContainText('may have been accepted');
      await expect.poll(() => receipts.length).toBe(1);
      const source = receipts[0];
      expect(source.total_items).toBe(1);
      await expect.poll(async () => (await get(`/api/companies/enrichment-runs/${source.id}`)).status).toBe('failed');
      const failedItems = await get(`/api/companies/enrichment-runs/${source.id}/items`);
      expect(failedItems.items.map(item => item.company_id)).toEqual([fixture.id]);
      expect(failedItems.items[0].status).toBe('failed');
      const retained = await get(`/api/companies/${fixture.id}`);
      expect(retained.ai_description).toBe(fixture.saved);
      expect(new Date(retained.ai_description_updated_at).getTime()).toBe(new Date(fixture.saved_at).getTime());
      await card.click();
      await expect(page.getByRole('dialog')).toContainText(fixture.saved);
      await page.keyboard.press('Escape');
      await expect(card).toBeFocused();
      expect(calls.filter(call => call.method === 'POST')).toHaveLength(1);

      await page.reload();
      await expect(region).toContainText('may have been accepted');
      await page.getByLabel('Status', { exact: true }).selectOption('all');
      await expect(card).toContainText('Failed');
      const input = page.getByRole('textbox', { name: 'Search companies', exact: true });
      await input.fill('later unapplied Company draft');
      const check = region.getByRole('button', { name: 'Check current runs', exact: true });
      const acknowledge = region.getByRole('button', { name: 'I have reviewed current runs', exact: true });
      const refresh = page.getByRole('button', { name: 'Refresh run status', exact: true });
      badReview = true;
      await check.click();
      await expect(region.getByRole('alert', { name: 'Company command review error' })).toContainText('unavailable');
      await expect(acknowledge).toHaveCount(0);
      expect(calls.filter(call => call.method === 'POST')).toHaveLength(1);
      badReview = false; holdReview = true;
      const currentCount = () => calls.filter(call => call.path.endsWith('/enrichment-runs/current')).length;
      const priorReads = currentCount();
      await check.click();
      await expect(check).toHaveAttribute('aria-busy', 'true');
      await expect(check).toBeFocused();
      const box = await check.boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.keyboard.press('Enter'); await page.keyboard.press('Space');
      await check.evaluate(element => element.click());
      expect(currentCount()).toBe(priorReads + 1);
      await input.focus();
      releaseReview();
      await expect(region).toContainText(`Current run: ${source.id} · Failed`);
      await expect(region).toContainText('do not confirm whether the earlier command ran');
      await expect(input).toBeFocused();
      await expect(input).toHaveValue('later unapplied Company draft');
      await expect(acknowledge).toBeEnabled();
      await acknowledge.focus(); await page.keyboard.press('Enter');
      await expect(region).toHaveCount(0); await expect(refresh).toBeFocused();
      expect(await page.evaluate(key => sessionStorage.getItem(key), storageKey)).toBeNull();

      await page.getByRole('button', { name: 'Retry failed items', exact: true }).click();
      await expect(region).toContainText('may have been accepted');
      await expect(region).toContainText(source.id);
      await expect(region).toContainText(/req-[a-f0-9-]+/);
      await expect.poll(() => receipts.length).toBe(2);
      const replacement = receipts[1];
      expect(replacement.id).not.toBe(source.id);
      await expect.poll(async () => (await get(`/api/companies/enrichment-runs/${replacement.id}`)).status).toBe('completed');
      const finalItems = await get(`/api/companies/enrichment-runs/${replacement.id}/items`);
      expect(finalItems.items.map(item => item.company_id)).toEqual([fixture.id]);
      expect(finalItems.items[0].status).toBe('completed');
      const published = await get(`/api/companies/${fixture.id}`);
      expect(published.ai_description).toBe(`Current factual description for ${fixture.title}.`);
      expect(new Date(published.ai_description_updated_at).getTime()).toBeGreaterThan(new Date(fixture.saved_at).getTime());
      await check.click();
      await expect(region).toContainText(`Current run: ${replacement.id} · Completed`);
      await expect(region).toContainText(`Referenced run: ${source.id} · Failed`);
      await expect(input).toHaveValue('later unapplied Company draft');
      await expect(card).toContainText('AI Ready');
      await card.click();
      await expect(page.getByRole('dialog')).toContainText(published.ai_description);
      await page.keyboard.press('Escape'); await expect(card).toBeFocused();
      await expect(acknowledge).toBeEnabled();
      await expectWholeWords(region.locator('h3, p, button'), 4);
      for (const locator of [check, acknowledge]) {
        const value = await locator.evaluate(element => {
          const bounds = element.getBoundingClientRect();
          return { width: bounds.width, height: bounds.height, fontSize: parseFloat(getComputedStyle(element).fontSize) };
        });
        expect(value.height).toBeGreaterThanOrEqual(44);
        expect(value.fontSize).toBe(14 * scale); geometry.push(value);
      }
      const main = await page.locator('main').evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth }));
      expect(main.scroll).toBeLessThanOrEqual(main.width + 1); geometry.push(main);
      if (research && width === 320 && scale === 2) {
        await mkdir(`${research}/screenshots`, { recursive: true });
        await region.getByRole('heading').scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${research}/screenshots/${info.project.name}-command-review-viewport.png` });
        await acknowledge.scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${research}/screenshots/${info.project.name}-command-actions-viewport.png` });
      }
      await acknowledge.focus(); await page.keyboard.press('Space');
      await expect(region).toHaveCount(0); await expect(refresh).toBeFocused();
      expect(await page.evaluate(key => sessionStorage.getItem(key), storageKey)).toBeNull();
      after = await get('/api/test/company-command/state');
      const commands = after.commands.slice(before.commands.length);
      expect(commands.map(command => command.path)).toEqual([
        '/api/companies/enrichment-runs', `/api/companies/enrichment-runs/${source.id}/retry-failed`,
      ]);
      expect(commands.every(command => command.status === 200)).toBe(true);
      expect(after.inputs.slice(before.inputs.length)).toEqual([{ title: fixture.title, attempt: 1 }, { title: fixture.title, attempt: 2 }]);
      expect(calls.filter(call => call.method === 'POST')).toHaveLength(2);
      expect(JSON.parse(calls.find(call => call.method === 'POST').body)).toEqual({
        web_search_enabled: false, mode: 'regenerate_existing', requested_limit: 1, regenerate_confirmed: true,
      });
      expect(Object.keys(after.tables)).toHaveLength(44);
      for (const [name, digest] of Object.entries(before.tables)) {
        if (!['companies', 'company_enrichment_runs', 'company_enrichment_run_items'].includes(name)) expect(after.tables[name], name).toEqual(digest);
      }
      expect(after.tables.company_enrichment_runs.rows - before.tables.company_enrichment_runs.rows).toBe(2);
      expect(after.tables.company_enrichment_run_items.rows - before.tables.company_enrichment_run_items.rows).toBe(2);
      expect(errors).toEqual([]);
    } finally {
      releaseReview();
      await routes.remove();
      if (research) await writeFile(`${research}/native-${info.project.name}-${width}-${scale}.json`,
        JSON.stringify({ fixture, before, after, calls, receipts, errors, geometry }, null, 2) + '\n');
    }
  });
}
