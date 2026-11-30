import { expect, test } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { expectWholeWords } from './textGeometryAssertions';

const api = process.env.DASHBOARD_READ_API;
const evidenceDir = process.env.DASHBOARD_FOCUS_EVIDENCE_DIR;
const sections = [
  { key: 'overview', path: '/api/stats/overview', name: 'Retry overview', heading: 'Dashboard' },
  { key: 'ai', path: '/api/ai/overview', name: 'Retry AI telemetry', heading: 'AI run telemetry' },
  { key: 'skills', path: '/api/stats/skills', name: 'Retry skills', heading: 'Top Matched Canonical Skills' },
];
const layouts = [[1366, 1], [1366, 2], [760, 1], [760, 2], [320, 1], [320, 2], [320, 2, 'active']];
const refresh = page => page.getByRole('button', { name: 'Refresh', exact: true });
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'wait' }); });

async function setup(page, width, scale, forcedColors, initiallyFailed = false) {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ forcedColors: forcedColors || 'none', reducedMotion: 'reduce' });
  await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
    document.documentElement.style.fontSize = `${scale * 100}%`;
  }, { once: true }), scale);
  const reads = Object.fromEntries(sections.map(({ key }) => [key, { count: 0, mode: initiallyFailed ? 'failure' : 'actual' }]));
  const commands = [], errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request(), url = new URL(request.url());
    if (request.method() !== 'GET') { commands.push({ path: url.pathname, method: request.method() }); await route.abort(); return; }
    const section = sections.find(section => section.path === url.pathname);
    if (!section) { await route.continue({ url: api + url.pathname + url.search }); return; }
    const read = reads[section.key], mode = read.mode, gate = read.gate;
    read.count += 1;
    const response = await route.fetch({ url: api + url.pathname + url.search, maxRetries: 0 });
    expect(response.status()).toBe(200); read.actual = await response.json();
    if (mode.startsWith('held')) await gate;
    if (mode.includes('failure')) await route.fulfill({ status: 503, json: { detail: `Controlled ${section.key} delivery failure` } });
    else await route.fulfill({ response });
  });
  return {
    reads, commands, errors,
    hold(key, failure = false) {
      const read = reads[key]; read.mode = failure ? 'held-failure' : 'held-success';
      read.gate = new Promise(resolve => { read.release = resolve; });
    },
    releaseAll() { for (const read of Object.values(reads)) read.release?.(); },
    counts() { return Object.fromEntries(Object.entries(reads).map(([key, read]) => [key, read.count])); },
  };
}

async function record(page, label, button, guard, scale) {
  await expectWholeWords(page.locator('.dashboard-header, .dashboard-section-error, .dashboard-compact-error, .dashboard-chart-error'), 4);
  const bounds = await page.locator('main').evaluate(main => ({ mainClient: main.clientWidth, mainScroll: main.scrollWidth,
    documentWidth: document.documentElement.scrollWidth, viewport: innerWidth }));
  expect(bounds.mainScroll).toBeLessThanOrEqual(bounds.mainClient + 1);
  expect(bounds.documentWidth).toBeLessThanOrEqual(bounds.viewport);
  const focus = await button.evaluate(button => {
    const css = getComputedStyle(button), rect = button.getBoundingClientRect();
    return { focused: document.activeElement === button, nativeDisabled: button.disabled,
      ariaDisabled: button.getAttribute('aria-disabled'), ariaBusy: button.getAttribute('aria-busy'),
      font: parseFloat(css.fontSize), height: rect.height, width: rect.width, color: css.color,
      background: css.backgroundColor, opacity: css.opacity, cursor: css.cursor,
      outline: css.outlineStyle, outlineWidth: css.outlineWidth, forcedColorAdjust: css.forcedColorAdjust };
  });
  expect(focus.nativeDisabled).toBe(false); expect(focus.font).toBe(14 * scale); expect(focus.height).toBeGreaterThanOrEqual(44);
  if (focus.ariaBusy === 'true') { expect(focus.opacity).toBe('1'); expect(focus.cursor).toBe('wait'); }
  const result = { label, bounds, focus, counts: guard.counts(), hash: await page.evaluate(() => location.hash) };
  if (evidenceDir) {
    await mkdir(evidenceDir, { recursive: true });
    await writeFile(`${evidenceDir}/${label}.json`, JSON.stringify(result, null, 2) + '\n');
    await button.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${evidenceDir}/${label}.png` });
  }
  return result;
}

async function duplicate(page, button, guard, counts) {
  await button.scrollIntoViewIfNeeded();
  const box = await button.boundingBox();
  expect(await button.evaluate(button => { const r = button.getBoundingClientRect(); return button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })).toBe(true);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.press('Enter'); await page.keyboard.press('Space');
  await button.evaluate(button => { button.click(); button.click(); });
  expect(guard.counts()).toEqual(counts); await expect(button).toBeFocused();
}

for (const [width, scale, forcedColors] of layouts) {
  const suffix = `${width}-${scale}-${forcedColors || 'none'}`;
  test(`actual Dashboard Refresh keeps focus through all three streams at ${suffix}`, async ({ page }) => {
    test.skip(!api, 'Requires explicitly read-only public Dashboard API.');
    const guard = await setup(page, width, scale, forcedColors);
    try {
      await page.goto('/#dashboard'); await expect(refresh(page)).toHaveAttribute('aria-busy', 'false');
      const expected = Object.fromEntries(Object.entries(guard.counts()).map(([key, count]) => [key, count + 1]));
      const retained = await page.getByRole('article', { name: 'Retained Jobs', exact: true }).locator('strong').textContent();
      for (const { key } of sections) guard.hold(key, true);
      await refresh(page).focus(); await page.keyboard.press('Enter');
      await expect(refresh(page)).toHaveAttribute('aria-busy', 'true'); await expect(refresh(page)).toBeFocused();
      await expect.poll(() => guard.counts()).toEqual(expected);
      await duplicate(page, refresh(page), guard, expected);
      await record(page, `refresh-${suffix}-all-pending`, refresh(page), guard, scale);
      for (const { key } of sections) {
        guard.reads[key].release();
        await expect(page.getByRole('button', { name: sections.find(section => section.key === key).name, exact: true })).toHaveAttribute('aria-busy', 'false');
        await expect(refresh(page)).toBeFocused();
        if (key !== 'skills') {
          await expect(refresh(page)).toHaveAttribute('aria-busy', 'true');
          await duplicate(page, refresh(page), guard, expected);
        }
        await record(page, `refresh-${suffix}-${key}-settled`, refresh(page), guard, scale);
      }
      await expect(refresh(page)).toHaveAttribute('aria-busy', 'false');
      await expect(page.getByRole('article', { name: 'Retained Jobs', exact: true }).locator('strong')).toHaveText(retained);
      for (const { key } of sections) guard.reads[key].mode = 'actual';
      await page.keyboard.press('Enter'); await expect(refresh(page)).toHaveAttribute('aria-busy', 'false');
      await expect(page.getByRole('alert')).toHaveCount(0); await expect(refresh(page)).toBeFocused();
      expect(guard.counts()).toEqual(Object.fromEntries(Object.entries(expected).map(([key, count]) => [key, count + 1])));
      expect(guard.commands).toEqual([]); expect(guard.errors).toEqual([]);
      await record(page, `refresh-${suffix}-recovered`, refresh(page), guard, scale);
    } finally { guard.releaseAll(); }
  });

  test(`actual Dashboard section retries retain focus and independent GET ownership at ${suffix}`, async ({ page }) => {
    test.skip(!api, 'Requires explicitly read-only public Dashboard API.');
    const guard = await setup(page, width, scale, forcedColors, true);
    try {
      await page.goto('/#dashboard'); await expect(refresh(page)).toHaveAttribute('aria-busy', 'false');
      const counts = { ...guard.counts() };
      for (const section of sections) {
        const button = page.getByRole('button', { name: section.name, exact: true });
        guard.hold(section.key, true); await button.focus(); await page.keyboard.press('Enter');
        await expect(button).toHaveAttribute('aria-busy', 'true'); await expect(button).toBeFocused();
        counts[section.key] += 1;
        await expect.poll(() => guard.counts()).toEqual(counts);
        await duplicate(page, button, guard, counts);
        await record(page, `retry-${suffix}-${section.key}-pending`, button, guard, scale);
        guard.reads[section.key].release(); await expect(button).toHaveAttribute('aria-busy', 'false'); await expect(button).toBeFocused();
        await record(page, `retry-${suffix}-${section.key}-failed`, button, guard, scale);
        guard.hold(section.key); await page.keyboard.press('Enter');
        await expect(button).toHaveAttribute('aria-busy', 'true'); counts[section.key] += 1;
        await expect.poll(() => guard.counts()).toEqual(counts); await duplicate(page, button, guard, counts);
        guard.reads[section.key].release(); await expect(button).toHaveCount(0);
        await expect(page.getByRole('heading', { name: section.heading, exact: true })).toBeFocused();
        expect(guard.counts()).toEqual(counts);
      }
      await expect(refresh(page)).toHaveAttribute('aria-busy', 'false');
      expect(guard.commands).toEqual([]); expect(guard.errors).toEqual([]);
    } finally { guard.releaseAll(); }
  });
}

test('actual Dashboard independent retry and deliberate later focus win at 320px 200%', async ({ page }) => {
  test.skip(!api, 'Requires explicitly read-only public Dashboard API.');
  const guard = await setup(page, 320, 2, 'active', true);
  try {
    await page.goto('/#dashboard'); await expect(refresh(page)).toHaveAttribute('aria-busy', 'false');
    const counts = { ...guard.counts() }; counts.overview += 1; counts.ai += 1;
    guard.hold('overview'); guard.hold('ai');
    await page.getByRole('button', { name: 'Retry overview', exact: true }).click();
    const ai = page.getByRole('button', { name: 'Retry AI telemetry', exact: true }); await ai.click();
    await expect.poll(() => guard.counts()).toEqual(counts);
    await refresh(page).evaluate(button => { button.click(); button.click(); });
    expect(guard.counts()).toEqual(counts);
    await expect(ai).toBeFocused(); await page.keyboard.press('Tab');
    const deliberate = await page.locator(':focus').elementHandle();
    guard.reads.overview.release(); guard.reads.ai.release();
    await expect(ai).toHaveCount(0); await expect(refresh(page)).toHaveAttribute('aria-busy', 'false');
    expect(await deliberate.evaluate(element => document.activeElement === element)).toBe(true);
    const skills = page.getByRole('button', { name: 'Retry skills', exact: true });
    guard.hold('skills'); await skills.focus(); await page.keyboard.press('Enter');
    await expect(skills).toHaveAttribute('aria-busy', 'true');
    await refresh(page).focus(); guard.reads.skills.release(); await expect(skills).toHaveCount(0);
    await expect(refresh(page)).toBeFocused();
    counts.skills += 1; expect(guard.counts()).toEqual(counts);
    expect(guard.commands).toEqual([]); expect(guard.errors).toEqual([]);
    await record(page, 'intentional-320200', refresh(page), guard, 2);
  } finally { guard.releaseAll(); }
});
