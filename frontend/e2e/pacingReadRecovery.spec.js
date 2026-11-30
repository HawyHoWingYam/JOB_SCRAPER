import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import { aiSettingsPayload } from './scheduler/settingsFixtures.js';
import { expectSettingsBounds, setSettingsTextSize } from './settingsReflowAssertions.js';
import { expectWholeWords } from './textGeometryAssertions.js';

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Pacing incomplete read recovery and source editing at ${width}/${scale * 100}%`, async ({ page, routes }) => {
    const target = process.env.PACING_RECOVERY_API;
    test.skip(!target?.includes(':8014'), 'Requires owned pacing API/PostgreSQL');
    const actual = async () => {
      const result = await page.request.get(`${target}/api/settings/scraper-pacing`);
      expect(result.status()).toBe(200); return await result.json();
    };
    const baseline = await actual();
    const taskState = await (await page.request.get(`${target}/api/test/pacing-task-state`)).json();
    expect(baseline.active_detail_task_count).toBe(2);
    await page.setViewportSize({ width, height: 900 });
    await setSettingsTextSize(page, scale);
    await page.addInitScript(() => {
      window.pacingCopies = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async value => { window.pacingCopies.push(value); },
      } });
    });
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    const errors = [], reads = [], commands = [], blocked = [];
    page.on('pageerror', error => errors.push(error.message));
    let phase = 'empty', gate = null, release;
    const diagnosticId = `req-pacing-${'correlation'.repeat(12)}-${width}-${scale}`;
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      if (path === '/api/settings/ai' && request.method() === 'GET') {
        await route.fulfill({ json: aiSettingsPayload }); return;
      }
      if (!path.startsWith('/api/settings/scraper-pacing')) {
        blocked.push(path); await route.abort(); return;
      }
      if (request.method() === 'GET') {
        reads.push(phase);
        const owner = phase;
        if (gate) await gate;
        if (owner === 'empty') { await route.fulfill({ json: null }); return; }
        if (owner === 'missing-count') { await route.fulfill({ json: { items: baseline.items } }); return; }
        if (owner === 'missing-source') { await route.fulfill({ json: { ...baseline, items: baseline.items.slice(1) } }); return; }
        if (owner === 'http-failure') {
          await route.fulfill({ status: 503, headers: { 'X-Request-ID': diagnosticId },
            json: { detail: 'Pacing directory unavailable' } }); return;
        }
      } else {
        expect(['PUT', 'POST']).toContain(request.method());
        commands.push({ method: request.method(), path, body: request.postData() ? request.postDataJSON() : null });
      }
      const response = await route.fetch({ url: `${target}${path}`, maxRetries: 0 });
      expect(response.status()).toBe(200); await route.fulfill({ response });
    });
    const retry = page.getByRole('button', { name: 'Retry loading pacing', exact: true });
    try {
      await page.goto('/#settings?section=scraper-pacing');
      for (const next of ['missing-count', 'missing-source', 'http-failure']) {
        await expect(page.getByRole('alert')).toContainText('Scraper pacing response is incomplete. Retry loading pacing.');
        await expect(page.getByLabel('JobsDB Burst size', { exact: true })).toHaveCount(0);
        await expect(page.getByText('Saved', { exact: true })).toHaveCount(0);
        await expect(page.getByText(/active manual detail tasks?/)).toHaveCount(0);
        expect(commands).toEqual([]);
        await expectSettingsBounds(page);
        phase = next; await retry.click();
      }
      const alert = page.getByRole('alert');
      await expect(alert).toContainText(`Diagnostic ID: ${diagnosticId}`);
      const copy = alert.getByRole('button', { name: 'Copy diagnostic ID' });
      await copy.scrollIntoViewIfNeeded();
      const bounds = await alert.evaluate(element => {
        const button = element.querySelector('button'), r = button.getBoundingClientRect();
        return { client: element.clientWidth, scroll: element.scrollWidth, width: r.width, height: r.height,
          hit: button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) };
      });
      expect(bounds.scroll).toBeLessThanOrEqual(bounds.client + 1);
      expect(bounds.width).toBeGreaterThanOrEqual(44); expect(bounds.height).toBeGreaterThanOrEqual(44);
      expect(bounds.hit).toBe(true);
      const beforeCopy = reads.length;
      await copy.focus(); await page.keyboard.press('Enter');
      await expect(alert.getByRole('status')).toHaveText('Copied');
      expect(await page.evaluate(() => window.pacingCopies)).toEqual([diagnosticId]);
      expect(reads.length).toBe(beforeCopy);
      await expectWholeWords(alert.locator('div'), 3);
      phase = 'valid'; gate = new Promise(resolve => { release = resolve; });
      await retry.click();
      await expect(page.getByRole('status', { name: 'Loading scraper pacing', exact: true })).toBeVisible();
      expect(commands).toEqual([]);
      release(); gate = null;
      const jobsBurst = page.getByLabel('JobsDB Burst size', { exact: true });
      const ctBurst = page.getByLabel('CTGoodJobs Burst size', { exact: true });
      await expect(jobsBurst).toBeVisible();
      await expect(page.getByText('2 active manual detail tasks')).toBeVisible();
      await expect(page.getByText(/Diagnostic ID:/)).toHaveCount(0);
      for (const item of baseline.items) {
        const label = { jobsdb: 'JobsDB', ctgoodjobs: 'CTGoodJobs', offertoday: 'OfferToday' }[item.source_site];
        await expect(page.getByLabel(`${label} Burst size`, { exact: true })).toHaveValue(String(item.burst_size));
      }
      await jobsBurst.fill('51'); await ctBurst.fill('52');
      await page.getByRole('button', { name: 'AI Runtime', exact: true }).click();
      await expect(page.getByLabel('AI Enrichment Model', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Scraper Pacing', exact: true }).click();
      await expect(jobsBurst).toHaveValue('51'); await expect(ctBurst).toHaveValue('52');
      const jobsCard = page.getByRole('article').filter({ has: jobsBurst });
      await jobsCard.getByRole('button', { name: 'Save JobsDB', exact: true }).click();
      await expect(jobsCard.getByRole('status')).toHaveText('Settings saved.');
      await expect(ctBurst).toHaveValue('52');
      const saved = await actual();
      expect(saved.items.find(item => item.source_site === 'jobsdb').burst_size).toBe(51);
      expect(saved.items.find(item => item.source_site === 'ctgoodjobs')).toEqual(baseline.items.find(item => item.source_site === 'ctgoodjobs'));
      await jobsBurst.fill('53');
      page.once('dialog', dialog => dialog.dismiss());
      await jobsCard.getByRole('button', { name: 'Reset defaults', exact: true }).click();
      await expect(jobsBurst).toHaveValue('53'); expect(commands).toHaveLength(1);
      page.once('dialog', dialog => dialog.accept());
      await jobsCard.getByRole('button', { name: 'Reset defaults', exact: true }).click();
      await expect(jobsCard.getByRole('status')).toHaveText('Defaults restored.');
      await expect(jobsBurst).toHaveValue('20'); await expect(ctBurst).toHaveValue('52');
      expect(commands.map(item => [item.method, item.path])).toEqual([
        ['PUT', '/api/settings/scraper-pacing/jobsdb'], ['POST', '/api/settings/scraper-pacing/jobsdb/reset']]);
      expect(await (await page.request.get(`${target}/api/test/pacing-task-state`)).json()).toEqual(taskState);
      await page.getByRole('button', { name: 'Discard CTGoodJobs changes', exact: true }).click();
      await expectSettingsBounds(page);
      await page.reload();
      await expect(jobsBurst).toHaveValue('20');
      await expect(ctBurst).toHaveValue(String(baseline.items.find(item => item.source_site === 'ctgoodjobs').burst_size));
      expect(errors).toEqual([]); expect(blocked).toEqual([]);
    } finally {
      release?.(); await routes.remove();
      const restore = await page.request.put(`${target}/api/settings/scraper-pacing/jobsdb`, {
        data: Object.fromEntries(Object.entries(baseline.items.find(item => item.source_site === 'jobsdb'))
          .filter(([key]) => key !== 'source_site')),
      });
      expect(restore.status()).toBe(200);
      expect(await actual()).toEqual(baseline);
    }
  });
}
