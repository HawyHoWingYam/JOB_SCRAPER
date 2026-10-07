import { expect, test } from '@playwright/test';
import { forwardCanaryApi } from './liveCanaryRoutes';

// Finish real canary relays before Playwright closes a dirty Manual view.
// Waiting preserves route errors instead of hiding them during teardown.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'wait' });
});

const expectFocusedVisible = async (page, link) => {
  await expect(link).toBeFocused();
  const bounds = await link.boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize().width);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(page.viewportSize().height);
  const style = await link.evaluate(element => {
    const computed = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    const luminance = color => {
      const channels = color.match(/[\d.]+/g).slice(0, 3).map(Number).map(channel => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    };
    const contrast = (first, second) => {
      const values = [luminance(first), luminance(second)].sort((a, b) => a - b);
      return (values[1] + 0.05) / (values[0] + 0.05);
    };
    return {
      outline: computed.outlineStyle, outlineWidth: computed.outlineWidth,
      atPoint: document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === element,
      textContrast: contrast(computed.color, computed.backgroundColor),
      outlineContrast: contrast(computed.outlineColor, computed.backgroundColor),
    };
  });
  expect(style).toMatchObject({ outline: 'solid', outlineWidth: '2px', atPoint: true });
  expect(style.textContrast).toBeGreaterThanOrEqual(4.5);
  expect(style.outlineContrast).toBeGreaterThanOrEqual(3);
};

for (const width of [1366, 760]) {
  test(`actual main-content entry preserves routes, drafts, modal and Manual guards at ${width}px`, async ({ page }) => {
    test.skip(!process.env.VITE_PROXY_TARGET, 'Requires guarded owned evidence API');
    const api = process.env.VITE_PROXY_TARGET;
    expect((await page.request.post(`${api}/api/test/evidence-reset`)).ok()).toBeTruthy();
    const state = async () => (await (await page.request.get(`${api}/api/test/evidence-state`)).json()).snapshot;
    await forwardCanaryApi(page, api);
    await page.setViewportSize({ width, height: 900 });
    const errors = [];
    const calls = [];
    const prompts = [];
    page.on('dialog', async prompt => { prompts.push(prompt.message()); await prompt.dismiss(); });
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (new URL(request.url()).pathname.startsWith('/api/')) calls.push({ method: request.method(), path: new URL(request.url()).pathname });
    });
    await page.goto('/#jobs?source_site=manual');
    const opener = page.getByRole('button', { name: 'View Evidence Manual Job at Manual Evidence Company', exact: true });
    await expect(opener).toBeVisible();
    const skip = page.getByRole('link', { name: 'Skip to main content', exact: true });
    const main = page.getByRole('main');
    const before = await state();
    const hash = new URL(page.url()).hash;
    const history = await page.evaluate(() => window.history.length);
    await page.keyboard.press('Tab');
    await expectFocusedVisible(page, skip);
    await page.screenshot({ path: `/tmp/keyboard-entry-${width}${process.env.LIVE_BROWSER_CANARY ? '-loaded' : ''}.png` });
    await page.keyboard.press('Enter');
    await expect(main).toBeFocused();
    expect(await main.evaluate(element => element.matches(':focus-visible'))).toBe(true);
    await page.keyboard.press('Tab');
    expect(await main.evaluate(element => element.contains(document.activeElement))).toBe(true);
    const draft = 'Unapplied keyboard entry draft 中文';
    await page.getByPlaceholder('Search Job Description...').fill(draft);
    await page.waitForLoadState('networkidle');
    const count = calls.length;
    await skip.focus();
    await page.keyboard.press('Enter');
    await expect(main).toBeFocused();
    await expect(page.getByPlaceholder('Search Job Description...')).toHaveValue(draft);
    expect(new URL(page.url()).hash).toBe(hash);
    expect(await page.evaluate(() => window.history.length)).toBe(history);
    expect(calls).toHaveLength(count);
    expect(await state()).toEqual(before);

    await opener.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'Close job details' })).toBeFocused();
    await skip.evaluate(element => element.focus());
    expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Shift+Tab');
    expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(opener).toBeFocused();

    await page.goto('/#add-job');
    await page.getByLabel('Job Title', { exact: false }).fill('Keep this unsent 中文 draft');
    await page.getByLabel('Search Company').fill('Partial company lookup');
    await page.getByText('Optional job details', { exact: true }).click();
    await page.getByLabel('Job Location').fill('香港 retained location');
    await page.waitForLoadState('networkidle');
    const manualBefore = await state();
    const manualCalls = calls.length;
    const manualHistory = await page.evaluate(() => window.history.length);
    await main.evaluate(element => { element.scrollTop = element.scrollHeight; });
    expect(await main.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
    await skip.focus();
    await page.keyboard.press('Enter');
    await expect(main).toBeFocused();
    expect(await main.evaluate(element => element.scrollTop)).toBe(0);
    await expect(page.getByLabel('Job Title', { exact: false })).toHaveValue('Keep this unsent 中文 draft');
    await expect(page.getByLabel('Search Company')).toHaveValue('Partial company lookup');
    await expect(page.getByLabel('Job Location')).toHaveValue('香港 retained location');
    expect(new URL(page.url()).hash).toBe('#add-job');
    expect(await page.evaluate(() => window.history.length)).toBe(manualHistory);
    expect(calls).toHaveLength(manualCalls);
    expect(prompts).toEqual([]);
    await page.getByRole('button', { name: 'Dashboard', exact: true }).click();
    await expect.poll(() => prompts.length).toBe(1);
    await expect(page.getByLabel('Job Title', { exact: false })).toHaveValue('Keep this unsent 中文 draft');
    expect(new URL(page.url()).hash).toBe('#add-job');
    await page.setViewportSize({ width: 320, height: 780 });
    for (const fontSize of ['100%', '200%']) {
      await page.evaluate(value => { document.documentElement.style.fontSize = value; }, fontSize);
      await skip.focus();
      await expectFocusedVisible(page, skip);
      await page.screenshot({ path: `/tmp/keyboard-entry-${width}-320-${fontSize.slice(0, -1)}.png` });
      await page.keyboard.press('Enter');
      await expect(main).toBeFocused();
      expect(new URL(page.url()).hash).toBe('#add-job');
    }
    expect(prompts).toHaveLength(1);
    expect(await state()).toEqual(manualBefore);
    expect(errors).toEqual([]);
  });
}

test('main entry remains usable during lazy loading and with enlarged text/forced colors', async ({ page }) => {
  let release;
  await page.route('**/src/components/Dashboard.jsx*', async route => {
    await new Promise(resolve => { release = resolve; });
    await route.continue();
  });
  await page.route(/^https?:\/\/[^/]+\/api\//, route => route.fulfill({ status: 503, json: { detail: 'Controlled unavailable page reads' } }));
  await page.setViewportSize({ width: 320, height: 780 });
  await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: 'active' });
  try {
    await page.goto('/#dashboard', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Loading view...', { exact: true })).toBeVisible();
    await expect.poll(() => typeof release).toBe('function');
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    const skip = page.getByRole('link', { name: 'Skip to main content' });
    await page.keyboard.press('Tab');
    await expectFocusedVisible(page, skip);
    await page.screenshot({ path: '/tmp/keyboard-entry-forced-colors-320.png' });
    await page.keyboard.press('Enter');
    const main = page.getByRole('main');
    await expect(main).toBeFocused();
    expect(new URL(page.url()).hash).toBe('#dashboard');
    release();
    await expect(page.getByRole('heading', { name: 'Command Center', exact: true })).toBeVisible();
    await expect(main).toBeFocused();
    await page.keyboard.press('Tab');
    expect(await main.evaluate(element => element.contains(document.activeElement))).toBe(true);
    await page.evaluate(() => { document.documentElement.style.fontSize = '100%'; });
    for (const name of ['Job Browser', 'Add Job', 'Companies', 'Scheduler', 'Crawl Tasks', 'OfferToday Keywords', 'AI Enrichment', 'Settings', 'Dashboard']) {
      await page.locator('.sidebar').getByRole('button', { name, exact: true }).click();
      const route = new URL(page.url()).hash;
      await skip.focus();
      await expectFocusedVisible(page, skip);
      await page.keyboard.press('Enter');
      await expect(main).toBeFocused();
      expect(new URL(page.url()).hash).toBe(route);
    }
  } finally { release?.(); }
});
