import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import { aiSettingsPayload } from './scheduler/settingsFixtures.js';
import { expectSettingsBounds, setSettingsTextSize } from './settingsReflowAssertions.js';
import { expectWholeWords } from './textGeometryAssertions.js';

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Pacing committed command recovery at ${width}/${scale * 100}%`, async ({ page, routes }) => {
    const target = process.env.PACING_RECOVERY_API;
    test.skip(!target?.includes(':8014'), 'Requires owned pacing API/PostgreSQL');
    const actual = async () => {
      const result = await page.request.get(`${target}/api/settings/scraper-pacing`);
      expect(result.status()).toBe(200); return await result.json();
    };
    const baseline = await actual();
    const snapshot = await (await page.request.get(`${target}/api/test/pacing-task-state`)).json();
    await page.setViewportSize({ width, height: 900 }); await setSettingsTextSize(page, scale);
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      window.pacingCommandCopies = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async value => window.pacingCommandCopies.push(value),
      } });
    });
    const commands = [], reads = [], errors = [], blocked = [];
    page.on('pageerror', error => errors.push(error.message));
    let readFailure = false, gate = null, release;
    const diagnosticId = `req-saved-check-${'source-correlation'.repeat(8)}-${width}-${scale}`;
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      if (path === '/api/settings/ai' && request.method() === 'GET') {
        await route.fulfill({ json: aiSettingsPayload }); return;
      }
      if (!path.startsWith('/api/settings/scraper-pacing')) {
        blocked.push(path); await route.abort(); return;
      }
      if (request.method() === 'GET') {
        reads.push(path); const fail = readFailure;
        if (gate) await gate;
        if (fail) {
          await route.fulfill({ status: 503, headers: { 'X-Request-ID': diagnosticId }, json: { detail: 'Saved settings check unavailable' } }); return;
        }
      } else commands.push([request.method(), path]);
      const result = await route.fetch({ url: `${target}${path}`, maxRetries: 0 });
      expect(result.status()).toBe(200);
      if (request.method() === 'PUT' && commands.length === 1) {
        // The real API has committed; only its receipt delivery is incomplete.
        await route.fulfill({ json: null }); return;
      }
      if (request.method() === 'POST') {
        // Reset also commits, then the transport loses the response.
        await route.abort('failed'); return;
      }
      await route.fulfill({ response: result });
    });
    try {
      await page.goto('/#settings?section=scraper-pacing');
      const burst = page.getByLabel('JobsDB Burst size', { exact: true });
      const ctBurst = page.getByLabel('CTGoodJobs Burst size', { exact: true });
      const card = page.getByRole('article').filter({ has: burst });
      const check = card.getByRole('button', { name: 'Check saved JobsDB settings', exact: true });
      await expect(burst).toBeVisible(); await burst.fill('51'); await ctBurst.fill('52');
      await card.getByRole('button', { name: 'Save JobsDB', exact: true }).click();
      await expect(card.getByRole('alert')).toContainText('Save outcome is unconfirmed.');
      await expect(card.getByText('Unconfirmed', { exact: true })).toBeVisible();
      await expect(burst).toHaveValue('51');
      for (const name of ['Save JobsDB', 'Reset defaults', 'Discard JobsDB changes'])
        await expect(card.getByRole('button', { name, exact: true })).toBeDisabled();
      expect((await actual()).items.find(item => item.source_site === 'jobsdb').burst_size).toBe(51);
      expect(commands).toHaveLength(1);
      readFailure = true; await check.click();
      await expect(card.getByRole('alert')).toContainText('Saved settings remain unconfirmed.');
      const copy = card.getByRole('button', { name: 'Copy diagnostic ID', exact: true });
      await copy.focus(); const readCount = reads.length; await page.keyboard.press('Enter');
      await expect(card.getByRole('alert').getByRole('status')).toHaveText('Copied');
      expect(await page.evaluate(() => window.pacingCommandCopies)).toEqual([diagnosticId]);
      expect(reads.length).toBe(readCount); expect(commands).toHaveLength(1);
      await expectSettingsBounds(page); await expectWholeWords(card.getByRole('alert').locator('div'), 3);
      readFailure = false; gate = new Promise(resolve => { release = resolve; });
      await check.click(); await page.keyboard.press('Enter');
      await expect(card.getByRole('status', { name: 'Checking saved JobsDB settings' })).toBeVisible();
      expect(reads.length).toBe(readCount + 1);
      await burst.fill('53'); await ctBurst.fill('54');
      release(); gate = null;
      await expect(card.getByRole('status')).toHaveText('Saved settings checked. Your edits are retained; save them to apply changes.');
      await expect(burst).toHaveValue('53'); await expect(ctBurst).toHaveValue('54'); await expect(ctBurst).toBeFocused();
      expect(commands).toHaveLength(1);
      await page.getByRole('button', { name: 'AI Runtime', exact: true }).click();
      await expect(page.getByLabel('AI Enrichment Model', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Scraper Pacing', exact: true }).click();
      await expect(burst).toHaveValue('53'); await expect(ctBurst).toHaveValue('54');
      await card.getByRole('button', { name: 'Discard JobsDB changes', exact: true }).click();
      await expect(burst).toHaveValue('51');
      await burst.fill('55'); page.once('dialog', dialog => dialog.accept());
      await card.getByRole('button', { name: 'Reset defaults', exact: true }).click();
      await expect(card.getByRole('alert')).toContainText('Reset outcome is unconfirmed.');
      await expect(burst).toHaveValue('55');
      expect((await actual()).items.find(item => item.source_site === 'jobsdb').burst_size).toBe(20);
      gate = new Promise(resolve => { release = resolve; });
      await check.focus(); await page.keyboard.press('Enter');
      await expect(card.getByRole('status', { name: 'Checking saved JobsDB settings' })).toBeVisible();
      release(); gate = null;
      await expect(card.getByRole('status')).toHaveText('Saved settings checked. Your edits are retained; save them to apply changes.');
      await expect(card.getByRole('heading', { name: 'JobsDB', exact: true })).toBeFocused();
      await expect(burst).toHaveValue('55'); await expect(ctBurst).toHaveValue('54');
      await card.getByRole('button', { name: 'Discard JobsDB changes', exact: true }).click();
      await expect(burst).toHaveValue('20');
      await ctBurst.fill('56');
      await page.getByRole('button', { name: 'Save CTGoodJobs', exact: true }).click();
      await expect(page.getByRole('article').filter({ has: ctBurst }).getByRole('status')).toHaveText('Settings saved.');
      expect(commands).toEqual([
        ['PUT', '/api/settings/scraper-pacing/jobsdb'],
        ['POST', '/api/settings/scraper-pacing/jobsdb/reset'],
        ['PUT', '/api/settings/scraper-pacing/ctgoodjobs'],
      ]);
      expect(await (await page.request.get(`${target}/api/test/pacing-task-state`)).json()).toEqual(snapshot);
      await expectSettingsBounds(page); await page.reload();
      await expect(burst).toHaveValue('20'); await expect(ctBurst).toHaveValue('56');
      expect(errors).toEqual([]); expect(blocked).toEqual([]);
    } finally {
      release?.(); await routes.remove();
      for (const source of ['jobsdb', 'ctgoodjobs']) {
        const item = baseline.items.find(value => value.source_site === source);
        const result = await page.request.put(`${target}/api/settings/scraper-pacing/${source}`, {
          data: Object.fromEntries(Object.entries(item).filter(([key]) => key !== 'source_site')),
        });
        expect(result.status()).toBe(200);
      }
      expect(await actual()).toEqual(baseline);
    }
  });
}
