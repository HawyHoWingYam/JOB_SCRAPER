import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import { expectSettingsBounds, setSettingsTextSize } from './settingsReflowAssertions.js';
import { expectWholeWords } from './textGeometryAssertions.js';

test.use({ trace: 'off' });
for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Settings read diagnostics preserve drafts and GET recovery at ${width}/${scale * 100}%`, async ({ page, routes }) => {
    const target = process.env.VITE_PROXY_TARGET;
    test.skip(!target?.includes(':8013'), 'Requires an owned Settings readiness API');
    await page.setViewportSize({ width, height: 900 });
    await setSettingsTextSize(page, scale);
    await page.addInitScript(() => {
      window.settingsDiagnosticCopies = [];
      window.settingsCopyRejected = false;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async value => {
          if (window.settingsCopyRejected) throw new Error('Controlled clipboard unavailable');
          window.settingsDiagnosticCopies.push(value);
        },
      } });
    });
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    const baselineResponse = await page.request.get(`${target}/api/settings/ai`);
    expect(baselineResponse.status()).toBe(200);
    const baseline = await baselineResponse.json();
    const probeCalls = await (await page.request.get(`${target}/api/test/settings-state`)).json();
    const reads = [], commands = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const initialId = `req-settings-initial-${'correlation'.repeat(12)}-${width}-${scale}`;
    const statusId = `req-settings-status-${'correlation'.repeat(12)}-${width}-${scale}`;
    const replacementId = `req-settings-replacement-${width}-${scale}`;
    let phase = 'initial-failure', gate = null, release;
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET') {
        commands.push({ method: request.method(), path: url.pathname });
        await route.abort(); return;
      }
      expect(url.pathname).toBe('/api/settings/ai');
      reads.push({ path: url.pathname, phase });
      const owner = phase;
      if (gate) await gate;
      if (owner.endsWith('failure')) {
        const id = owner === 'initial-failure' ? initialId : owner === 'status-failure' ? statusId : replacementId;
        await route.fulfill({ status: 503, headers: { 'X-Request-ID': id },
          json: { detail: 'Controlled saved-status read unavailable' } });
      } else {
        const response = await route.fetch({ url: `${target}${url.pathname}`, maxRetries: 0 });
        expect(response.status()).toBe(200);
        await route.fulfill({ response });
      }
    });

    async function diagnosticFits(id) {
      const alert = page.getByRole('alert');
      await expect(alert).toContainText(`Diagnostic ID: ${id}`);
      const copy = alert.getByRole('button', { name: 'Copy diagnostic ID' });
      await copy.scrollIntoViewIfNeeded();
      const bounds = await alert.evaluate(element => {
        const button = element.querySelector('.request-diagnostic-copy'), rect = button.getBoundingClientRect();
        return { client: element.clientWidth, scroll: element.scrollWidth,
          width: rect.width, height: rect.height,
          hit: button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)) };
      });
      expect(bounds.scroll).toBeLessThanOrEqual(bounds.client + 1);
      expect(bounds.width).toBeGreaterThanOrEqual(44); expect(bounds.height).toBeGreaterThanOrEqual(44);
      expect(bounds.hit).toBe(true);
      await expectWholeWords(alert.locator('div'), 3);
      await expectSettingsBounds(page);
      return copy;
    }

    try {
      await page.goto('/#settings?section=ai-runtime');
      const initialCopy = await diagnosticFits(initialId);
      const beforeCopy = reads.length;
      await initialCopy.focus(); await page.keyboard.press('Enter');
      await expect(page.getByRole('alert').getByRole('status')).toHaveText('Copied');
      expect(await page.evaluate(() => window.settingsDiagnosticCopies)).toEqual([initialId]);
      expect(reads.length).toBe(beforeCopy);
      phase = 'current';
      await page.getByRole('button', { name: 'Retry loading settings' }).click();
      const jobsModel = page.getByLabel('AI Enrichment Model', { exact: true });
      const companiesModel = page.getByLabel('Companies Model', { exact: true });
      await expect(jobsModel).toBeVisible();
      await expect(page.getByText(/Diagnostic ID:/)).toHaveCount(0);
      await jobsModel.fill(`Retained Jobs ${width}-${scale}`);
      await companiesModel.fill(`Retained Companies ${width}-${scale}`);
      const secret = page.getByLabel('AI Enrichment API key', { exact: true });
      await secret.fill('isolated-retained-diagnostic-draft');
      phase = 'status-failure';
      const refresh = page.getByRole('button', { name: 'Refresh saved status', exact: true });
      await refresh.click();
      const statusCopy = await diagnosticFits(statusId);
      await page.evaluate(() => { window.settingsCopyRejected = true; });
      await statusCopy.click();
      await expect(page.getByRole('alert').getByRole('status')).toHaveText('Copy unavailable');
      await page.evaluate(() => { window.settingsCopyRejected = false; });
      await statusCopy.focus(); await page.keyboard.press('Space');
      await expect(page.getByRole('alert').getByRole('status')).toHaveText('Copied');

      phase = 'replacement-failure';
      gate = new Promise(resolve => { release = resolve; });
      const beforeReplacement = reads.length;
      await refresh.focus(); await page.keyboard.press('Enter');
      await expect(refresh).toHaveAttribute('aria-disabled', 'true');
      await page.keyboard.press('Enter'); await page.keyboard.press('Space');
      await refresh.evaluate(button => button.click());
      expect(reads.length).toBe(beforeReplacement + 1);
      await expect(page.getByRole('alert')).toContainText(statusId);
      await jobsModel.fill(`Later Jobs ${width}-${scale}`);
      release(); gate = null;
      await expect(page.getByRole('alert')).toContainText(replacementId);
      await expect(page.getByRole('alert').getByText('Copied', { exact: true })).toHaveCount(0);
      await expect(jobsModel).toBeFocused();
      const nextCopy = await diagnosticFits(replacementId);
      await nextCopy.click();
      await expect(page.getByRole('alert').getByRole('status')).toHaveText('Copied');
      expect(await page.evaluate(() => window.settingsDiagnosticCopies)).toEqual([initialId, statusId, replacementId]);
      phase = 'current';
      await refresh.click();
      await expect(refresh).toHaveAttribute('aria-disabled', 'false');
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(page.getByText(/Diagnostic ID:/)).toHaveCount(0);
      await expect(jobsModel).toHaveValue(`Later Jobs ${width}-${scale}`);
      await expect(companiesModel).toHaveValue(`Retained Companies ${width}-${scale}`);
      await expect(secret).toHaveValue('isolated-retained-diagnostic-draft');
      await expectSettingsBounds(page);
      expect(await (await page.request.get(`${target}/api/settings/ai`)).json()).toEqual(baseline);
      expect(await (await page.request.get(`${target}/api/test/settings-state`)).json()).toEqual(probeCalls);
      expect(commands).toEqual([]); expect(errors).toEqual([]);
      await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
    } finally { release?.(); await routes.remove(); }
  });
}
