import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { expectSettingsBounds, expectSettingsDestination, setSettingsTextSize } from './settingsReflowAssertions';

const target = process.env.SETTINGS_READONLY_API_URL;
const evidenceDir = process.env.SETTINGS_STATE_HEADER_EVIDENCE_DIR;
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
// Actual saved settings are compared by digest. Keep raw credential payloads
// out of retained traces and artifacts; screenshots cover only the public hero.
test.use({ trace: 'off' });
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'wait' }));

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Settings state headers and actual GET recovery at ${width}/${scale * 100}%`, async ({ page }) => {
    test.skip(!target, 'Explicit populated read-only Settings API required.');
    expect(new URL(target).origin).toBe('http://127.0.0.1:8000');
    const baseline = await page.request.get(`${target}/api/settings/ai`);
    expect(baseline.status()).toBe(200);
    const savedDigest = digest(await baseline.json());
    const commands = [], reads = [], errors = [], states = [];
    let phase = 'initial-failure', releaseInitial, releaseRetry, releaseRefresh;
    const initialGate = new Promise(resolve => { releaseInitial = resolve; });
    const retryGate = new Promise(resolve => { releaseRetry = resolve; });
    const refreshGate = new Promise(resolve => { releaseRefresh = resolve; });
    page.on('pageerror', error => errors.push(error.message));
    await page.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      if (request.method() !== 'GET') { commands.push({ path, method: request.method() }); await route.abort(); return; }
      if (path !== '/api/settings/ai') { await route.continue(); return; }
      const delivery = phase;
      reads.push({ path, method: 'GET', delivery });
      if (delivery === 'initial-failure') await initialGate;
      if (delivery === 'retry-held') await retryGate;
      if (delivery === 'refresh-failure') await refreshGate;
      if (['initial-failure', 'refresh-failure'].includes(delivery)) {
        await route.fulfill({ status: 503, json: { detail: 'Runtime configuration is temporarily unavailable. Retry loading settings to check again.' } });
      } else await route.continue();
    });
    await page.setViewportSize({ width, height: 900 });
    await setSettingsTextSize(page, scale);
    async function header(state) {
      await expect(page.getByRole('heading', { name: 'AI Runtime', exact: true })).toHaveCount(1);
      await expectSettingsBounds(page);
      const geometry = await page.locator('.ai-settings-hero').evaluate(hero => {
        const main = hero.closest('main'), h = hero.querySelector('h1'), r = h.getBoundingClientRect();
        return { hash: location.hash, heading: h.textContent, headingFont: getComputedStyle(h).fontSize,
          headingWidth: r.width, headingHeight: r.height, heroClient: hero.clientWidth, heroScroll: hero.scrollWidth,
          mainClient: main.clientWidth, mainScroll: main.scrollWidth, rootText: getComputedStyle(document.documentElement).fontSize };
      });
      expect(geometry.rootText).toBe(`${16 * scale}px`);
      states.push({ state, ...geometry });
      if (evidenceDir) {
        await mkdir(evidenceDir, { recursive: true });
        await page.locator('.ai-settings-hero').screenshot({ path: `${evidenceDir}/${state}-${width}-${scale}.png` });
      }
    }
    try {
      await page.goto('/#settings?section=ai-runtime&profile=companies');
      await expect(page.getByText('Loading runtime configuration...', { exact: true })).toBeVisible();
      await header('initial-loading');
      releaseInitial();
      const retry = page.getByRole('button', { name: 'Retry loading settings', exact: true });
      await expect(retry).toBeVisible();
      await expect(page.getByRole('alert')).toContainText('Failed to load AI settings (503)');
      await header('initial-error');
      phase = 'retry-held';
      await retry.focus(); await page.keyboard.press('Enter');
      await expect(page.getByText('Loading runtime configuration...', { exact: true })).toBeVisible();
      await header('retry-loading');
      const readyRead = page.waitForResponse(response => new URL(response.url()).pathname === '/api/settings/ai' && response.status() === 200);
      phase = 'ready'; releaseRetry();
      expect(digest(await (await readyRead).json())).toBe(savedDigest);
      await expect(page.getByRole('region', { name: 'Companies saved runtime', exact: true })).toBeVisible();
      await expectSettingsDestination(page, 'companies');
      const acceptedHash = new URL(page.url()).hash;
      await header('actual-ready');
      for (const [name, label] of [['AI Enrichment provider', 'AI Enrichment Model'], ['Companies provider', 'Companies Model']]) {
        await page.getByRole('group', { name, exact: true }).getByRole('button', { name: /^Custom\b/ }).click();
        await page.getByLabel(label, { exact: true }).fill(`Retained ${label} header recovery draft`);
      }
      phase = 'refresh-failure';
      const refresh = page.getByRole('button', { name: 'Refresh saved status', exact: true });
      const beforeFailure = reads.length;
      await refresh.focus(); await page.keyboard.press('Enter');
      await expect(refresh).toHaveAttribute('aria-disabled', 'true');
      await expect(refresh).toHaveAttribute('aria-busy', 'true');
      await expect(refresh).toBeFocused();
      await page.keyboard.press('Enter'); await page.keyboard.press('Space');
      await refresh.evaluate(button => button.click());
      expect(reads.length).toBe(beforeFailure + 1);
      await expect(refresh).toBeFocused();
      releaseRefresh();
      await expect(page.getByRole('alert')).toContainText('Could not refresh saved runtime status');
      await expect(refresh).toHaveAttribute('aria-disabled', 'false');
      await expect(refresh).toBeFocused();
      expect(reads.length).toBe(beforeFailure + 1);
      await header('retained-status-error');
      phase = 'ready';
      const refreshedRead = page.waitForResponse(response => new URL(response.url()).pathname === '/api/settings/ai' && response.status() === 200);
      const beforeRecovery = reads.length;
      await refresh.focus(); await page.keyboard.press('Enter');
      expect(digest(await (await refreshedRead).json())).toBe(savedDigest);
      await expect(page.getByRole('alert')).toHaveCount(0);
      expect(reads.length).toBe(beforeRecovery + 1);
      await expect(refresh).toBeFocused();
      for (const label of ['AI Enrichment Model', 'Companies Model'])
        await expect(page.getByLabel(label, { exact: true })).toHaveValue(`Retained ${label} header recovery draft`);
      expect(new URL(page.url()).hash).toBe(acceptedHash);
      await header('actual-status-recovery');
      await page.getByRole('button', { name: 'Scraper Pacing', exact: true }).click();
      await expect(page.getByLabel('JobsDB Burst size', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'AI Runtime', exact: true }).click();
      for (const label of ['AI Enrichment Model', 'Companies Model'])
        await expect(page.getByLabel(label, { exact: true })).toHaveValue(`Retained ${label} header recovery draft`);
      await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
      expect(commands).toEqual([]); expect(errors).toEqual([]);
      const after = await page.request.get(`${target}/api/settings/ai`);
      expect(after.status()).toBe(200); expect(digest(await after.json())).toBe(savedDigest);
      if (evidenceDir) await writeFile(`${evidenceDir}/states-${width}-${scale}.json`, JSON.stringify({ width, scale, states, reads, commands, errors, savedDigest }, null, 2) + '\n');
    } finally { releaseInitial(); releaseRetry(); releaseRefresh(); }
  });
}
