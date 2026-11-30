import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { writeFile } from 'node:fs/promises';
import { interceptScheduler } from './scheduler/fixtures';
import { backgroundCandidates, compositeColor, contrastRatio } from './contrastColors';

const layouts = [[1366, 1], [1366, 2], [760, 1], [760, 2], [320, 1], [320, 2]];

async function paint(control) {
  return control.evaluate(element => {
    const css = getComputedStyle(element), layers = [];
    for (let node = element.parentElement; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      layers.unshift({ color: style.backgroundColor, image: style.backgroundImage, opacity: style.opacity, filter: style.filter });
    }
    const marker = element.querySelector('.active-indicator');
    const label = element.querySelector('strong') || element.querySelector('span') || element;
    const text = getComputedStyle(label), mark = marker && getComputedStyle(marker);
    const rect = element.getBoundingClientRect(), hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return { name: element.textContent.trim(), background: css.backgroundColor, backgroundImage: css.backgroundImage,
      color: text.color, textOpacity: text.opacity, textFilter: text.filter, layers,
      decoration: css.textDecorationLine, decorationColor: css.textDecorationColor,
      textDecoration: text.textDecorationLine, textDecorationColor: text.textDecorationColor,
      border: { color: css.borderLeftColor, style: css.borderLeftStyle, width: parseFloat(css.borderLeftWidth) },
      outline: { color: css.outlineColor, style: css.outlineStyle, width: parseFloat(css.outlineWidth), offset: parseFloat(css.outlineOffset) },
      focusVisible: element.matches(':focus-visible'), forcedColorAdjust: css.forcedColorAdjust,
      marker: mark && { background: mark.backgroundColor, border: mark.borderLeftColor,
        borderStyle: mark.borderLeftStyle, borderWidth: parseFloat(mark.borderLeftWidth),
        width: marker.getBoundingClientRect().width, height: marker.getBoundingClientRect().height },
      rect: { x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
      hit: hit === element || element.contains(hit) };
  });
}

async function selectedPair(page, selected, unselected, name, forced, records) {
  await selected.scrollIntoViewIfNeeded();
  await selected.evaluate(element => element.blur()); await page.mouse.move(0, 0);
  const active = await paint(selected), other = await paint(unselected);
  const record = { name, forced, active, other };
  record.surfaces = backgroundCandidates(active.layers).map(adjacent => {
    const fill = compositeColor(active.background, adjacent);
    const cue = active.decoration.includes('underline') ? active.decorationColor : active.textDecorationColor;
    return { adjacent, fill, text: contrastRatio(compositeColor(active.color, fill), fill),
      textCue: contrastRatio(compositeColor(cue, fill), fill),
      marker: active.marker ? contrastRatio(compositeColor(active.marker.background, fill), fill) : null,
      markerBorder: active.marker?.borderWidth ? contrastRatio(compositeColor(active.marker.border, fill), fill) : null };
  });
  records.push(record);
  expect.soft(active.forcedColorAdjust, name).toBe('auto');
  expect.soft(active.backgroundImage, name).toBe('none');
  expect.soft(active.textOpacity, name).toBe('1'); expect.soft(active.textFilter, name).toBe('none');
  for (const colors of record.surfaces) expect.soft(colors.text, `${name} text`).toBeGreaterThanOrEqual(4.5);
  if (active.marker) {
    expect.soft(active.marker.width, name).toBeGreaterThanOrEqual(3);
    expect.soft(active.marker.height, name).toBeGreaterThanOrEqual(10);
    for (const colors of record.surfaces) expect.soft(Math.max(colors.marker, colors.markerBorder || 0), `${name} selected marker`).toBeGreaterThanOrEqual(3);
  } else if (forced) {
    // Selection must remain visually identifiable after author colors collapse.
    // A text cue does not compete with the separate keyboard focus outline.
    expect.soft([active.decoration, active.textDecoration].some(line => line.includes('underline')), `${name} selected text cue`).toBe(true);
    expect.soft([other.decoration, other.textDecoration].some(line => line.includes('underline')), `${name} unselected text cue`).toBe(false);
    for (const colors of record.surfaces) expect.soft(colors.textCue, `${name} underline`).toBeGreaterThanOrEqual(3);
  } else {
    expect.soft([active.background, active.border.color], `${name} ordinary selection paint`).not.toEqual([other.background, other.border.color]);
  }
  expect.soft(active.rect.width, name).toBeGreaterThanOrEqual(44);
  expect.soft(active.rect.height, name).toBeGreaterThanOrEqual(44);
  expect.soft(active.rect.x, name).toBeGreaterThanOrEqual(-1);
  expect.soft(active.rect.right, name).toBeLessThanOrEqual(page.viewportSize().width + 1);
  expect.soft(active.hit, name).toBe(true);
  await selected.focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
  await expect(selected).toBeFocused();
  await selected.evaluate(element => element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }));
  const focus = await paint(selected); record.focus = focus;
  expect.soft(focus.focusVisible, name).toBe(true); expect.soft(focus.outline.style, name).toBe('solid');
  expect.soft(focus.outline.width, name).toBeGreaterThanOrEqual(2);
  for (const adjacent of backgroundCandidates(focus.layers)) {
    expect.soft(contrastRatio(compositeColor(focus.outline.color, adjacent), adjacent), `${name} focus`).toBeGreaterThanOrEqual(3);
  }
  const inset = Math.max(0, focus.outline.width + focus.outline.offset);
  expect.soft(focus.rect.x - inset, name).toBeGreaterThanOrEqual(-1);
  expect.soft(focus.rect.right + inset, name).toBeLessThanOrEqual(page.viewportSize().width + 1);
  expect.soft(focus.rect.y - inset, name).toBeGreaterThanOrEqual(-1);
  expect.soft(focus.rect.bottom + inset, name).toBeLessThanOrEqual(page.viewportSize().height + 1);
}

for (const [width, scale] of layouts) for (const theme of ['normal', 'light', 'dark']) {
  const forced = theme !== 'normal';
  test(`selected controls preserve visible state and explicit workflow at ${width}px ${scale * 100}% ${forced ? `forced-${theme}` : 'normal'}`, async ({ page, routes }, testInfo) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width, height: 900 });
    const colorScheme = theme === 'dark' ? 'dark' : 'light';
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme, forcedColors: forced ? 'active' : 'none' });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true }), scale);
    const requests = await interceptScheduler({ route: routes.route }), records = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const pair = (a, b, name) => selectedPair(page, a, b, name, forced, records);
    try {
      await page.goto('/#scheduler');
      const nav = page.getByRole('navigation', { name: 'Main navigation', exact: true });
      await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
      await pair(nav.getByRole('button', { name: 'Scheduler', exact: true }), nav.getByRole('button', { name: 'Companies', exact: true }), 'current Scheduler');
      const sources = page.getByRole('tablist', { name: 'Task Control Source', exact: true });
      const jobsdb = sources.getByRole('tab', { name: /^JobsDB/ }), ct = sources.getByRole('tab', { name: /^CTgoodjobs/i });
      await expect(jobsdb).toHaveAttribute('aria-selected', 'true'); await pair(jobsdb, ct, 'JobsDB Source');
      await ct.focus(); await page.keyboard.press('Enter');
      await expect(ct).toHaveAttribute('aria-selected', 'true'); await expect(jobsdb).toHaveAttribute('aria-selected', 'false');
      await expect(page).toHaveURL(/#scheduler\?source=ctgoodjobs$/); await pair(ct, jobsdb, 'CTgoodjobs Source');
      const offertoday = sources.getByRole('tab', { name: /^OfferToday/ });
      await offertoday.focus(); await page.keyboard.press('Space');
      await expect(offertoday).toHaveAttribute('aria-selected', 'true');
      await expect(page).toHaveURL(/#scheduler\?source=offertoday$/); await pair(offertoday, ct, 'OfferToday Source');
      await jobsdb.focus(); await page.keyboard.press('Space'); await expect(jobsdb).toHaveAttribute('aria-selected', 'true');
      if (width === 320) {
        await jobsdb.scrollIntoViewIfNeeded();
        await page.screenshot({ path: testInfo.outputPath('selected-source.png') });
      }
      await page.getByRole('button', { name: 'New Automation', exact: true }).click();
      const listing = page.getByRole('button', { name: /^Discover listings/ }), detail = page.getByRole('button', { name: /^Fetch job details/ });
      await listing.click(); await pair(listing, detail, 'listing intent');
      await detail.focus(); await page.keyboard.press('Enter'); await expect(detail).toHaveAttribute('aria-pressed', 'true');
      await pair(detail, listing, 'detail intent');
      await listing.focus(); await page.keyboard.press('Space'); await expect(listing).toHaveAttribute('aria-pressed', 'true');
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      const all = page.getByRole('button', { name: 'All major categories', exact: true });
      const chosen = page.getByRole('button', { name: 'Selected major categories', exact: true });
      await all.click(); await expect(all).toHaveAttribute('aria-pressed', 'true'); await pair(all, chosen, 'all scope');
      await chosen.focus(); await page.keyboard.press('Enter'); await expect(chosen).toHaveAttribute('aria-pressed', 'true');
      await page.getByRole('checkbox').first().check(); await pair(chosen, all, 'selected scope');
      if (width === 320) await page.screenshot({ path: testInfo.outputPath('selected-scope.png') });
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.getByLabel('Name', { exact: true }).fill('Visible choices 中文');
      await page.getByLabel('Page Depth per Query Target', { exact: true }).fill('2');
      await page.getByLabel('Run Page Cap', { exact: true }).fill('20');
      const route = page.url(), before = requests.filter(request => request.method !== 'GET').length;
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme, forcedColors: forced ? 'none' : 'active' });
      await expect(page).toHaveURL(route); await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Visible choices 中文');
      expect(requests.filter(request => request.method !== 'GET')).toHaveLength(before);
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme, forcedColors: forced ? 'active' : 'none' });
      await page.reload(); await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Visible choices 中文');
      await expect(page.getByLabel('Run Page Cap', { exact: true })).toHaveValue('20');
      expect(requests.filter(request => request.method !== 'GET')).toEqual([]);
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      const save = page.getByRole('button', { name: 'Save reviewed Automation', exact: true }); await expect(save).toBeEnabled();
      const review = requests.find(request => request.path === '/api/automations/reviews');
      expect(review.body.configuration).toMatchObject({ name: 'Visible choices 中文',
        scope: { source_site: 'jobsdb', mode: 'selected', classification_ids: ['jobsdb:1'] },
        listing_settings: { page_depth: 2, run_page_cap: 20, crawl_mode: 'headless' } });
      expect(requests.filter(request => request.method !== 'GET' && request.path !== '/api/automations/reviews')).toEqual([]);
      await save.focus(); await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { name: 'Automation saved.', exact: true })).toBeFocused();
      const saves = requests.filter(request => request.method === 'POST' && request.path === '/api/automations');
      expect(saves).toHaveLength(1); expect(saves[0].body.configuration).toEqual(review.body.configuration);
      expect(saves[0].body.review_fingerprint).toBe(JSON.stringify(review.body.configuration));
      await page.getByRole('button', { name: 'Back to board', exact: true }).click();
      await page.getByRole('button', { name: 'Run now', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Confirm and start', exact: true })).toBeEnabled();
      expect(requests.filter(request => /\/dispatch$/.test(request.path))).toEqual([]);
      await page.getByRole('button', { name: 'Confirm and start', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Run request accepted.', exact: true })).toBeFocused();
      await expect(page.getByRole('link', { name: 'View task', exact: true })).toHaveAttribute('href', '#crawl-tasks?task=created-task');
      const dispatched = requests.filter(request => /\/dispatch$/.test(request.path));
      expect(dispatched).toHaveLength(1); expect(dispatched[0].body).toEqual({ confirmation_token: 'token-1', expected_plan_fingerprint: 'fingerprint-1' });
      expect(errors).toEqual([]);
      const bounds = await page.locator('main').evaluate(main => ({ width: main.clientWidth, scroll: main.scrollWidth, document: document.documentElement.scrollWidth }));
      expect(bounds.scroll).toBeLessThanOrEqual(bounds.width + 1); expect(bounds.document).toBeLessThanOrEqual(width);
    } finally {
      const path = testInfo.outputPath('selection-measurements.json');
      await writeFile(path, JSON.stringify({ records, requests, errors }, null, 2) + '\n');
      await testInfo.attach('selection-measurements', { path, contentType: 'application/json' });
      if (width === 320) await page.screenshot({ path: testInfo.outputPath('selection-workflow.png') });
      page.once('dialog', dialog => dialog.accept());
      await page.goto('about:blank', { timeout: 10000 });
    }
  });
}
