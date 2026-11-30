import { expect, test } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { expectWholeWords } from './textGeometryAssertions';

const api = process.env.DASHBOARD_READ_API;
const evidenceDir = process.env.DASHBOARD_SKILL_EVIDENCE_DIR;
const layouts = [[1366, 1], [1366, 2], [760, 1], [760, 2], [320, 1], [320, 2], [320, 2, 'active']];
const chart = page => page.getByRole('region', { name: 'Top Matched Canonical Skills' });
const refresh = page => page.getByRole('button', { name: 'Refresh', exact: true });
const skillStatus = page => page.getByRole('list', { name: 'Dashboard data status' }).locator('li').filter({ hasText: /^Skills/ });
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'wait' }); });

async function setup(page, width, scale, forcedColors = 'none') {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ forcedColors, reducedMotion: 'reduce' });
  await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
    document.documentElement.style.fontSize = `${scale * 100}%`;
  }, { once: true }), scale);
  const guard = { calls: [], blocked: [], errors: [], mode: 'actual', actual: null, delivered: null };
  page.on('pageerror', error => guard.errors.push(error.message));
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const req = route.request(), url = new URL(req.url()), mode = guard.mode, gate = guard.gate;
    guard.calls.push({ path: url.pathname, method: req.method() });
    if (req.method() !== 'GET' && !(req.method() === 'POST' && ['/api/jobs/search', '/api/jobs/search/facets'].includes(url.pathname))) {
      guard.blocked.push({ path: url.pathname, method: req.method() }); await route.abort(); return;
    }
    if (url.pathname !== '/api/stats/skills') {
      await route.continue({ url: api + url.pathname + url.search }); return;
    }
    const response = await route.fetch({ url: api + url.pathname + url.search + (mode === 'filtered-empty' ? '&category=__ui_audit_no_bucket__' : ''), maxRetries: 0 });
    expect(response.status()).toBe(200);
    const actual = await response.json(), delivered = structuredClone(actual);
    guard.actual = actual;
    if (mode === 'missing') {
      for (const key of ['processed_total', 'matched_job_total', 'match_coverage']) delete delivered[key];
      const row = delivered.skills.find(skill => skill.dashboard_bucket != null);
      expect(row).toBeTruthy(); delete row.count; delete row.prevalence;
    }
    if (mode === 'invalid-list') delivered.skills = {};
    if (mode === 'invalid-row') delivered.skills[0].code = '';
    if (mode === 'zero-denominator') Object.assign(delivered, { processed_total: 0, matched_job_total: 0, match_coverage: 0, skills: [] });
    if (mode === 'null-buckets') delivered.skills = delivered.skills.map(skill => ({ ...skill, dashboard_bucket: null }));
    guard.delivered = delivered;
    if (mode === 'held') await gate;
    await route.fulfill({ status: 200, json: delivered });
  });
  guard.counts = () => Object.fromEntries(['/api/stats/overview', '/api/ai/overview', '/api/stats/skills'].map(path => [path, guard.calls.filter(call => call.path === path).length]));
  guard.hold = () => { guard.mode = 'held'; guard.gate = new Promise(resolve => { guard.release = resolve; }); };
  return guard;
}

async function record(page, name, guard, scale) {
  const bounds = await page.locator('main').evaluate(main => ({ mainClient: main.clientWidth, mainScroll: main.scrollWidth,
    documentWidth: document.documentElement.scrollWidth, viewport: innerWidth }));
  const buttons = await chart(page).getByRole('button').evaluateAll(buttons => buttons.map(button => ({ name: button.getAttribute('aria-label') || button.textContent,
    height: button.getBoundingClientRect().height, font: parseFloat(getComputedStyle(button).fontSize), focused: document.activeElement === button })));
  const result = { bounds, buttons, counts: guard.counts(), actual: guard.actual, delivered: guard.delivered,
    canonicalBrowse: guard.canonicalBrowse, errors: guard.errors, blocked: guard.blocked };
  if (evidenceDir) {
    await mkdir(evidenceDir, { recursive: true }); await writeFile(`${evidenceDir}/${name}.json`, JSON.stringify(result, null, 2) + '\n');
    await chart(page).scrollIntoViewIfNeeded(); await page.screenshot({ path: `${evidenceDir}/${name}.png` });
  }
  expect(bounds.mainScroll).toBeLessThanOrEqual(bounds.mainClient + 1);
  expect(bounds.documentWidth).toBeLessThanOrEqual(bounds.viewport);
  for (const button of buttons) { expect(button.height).toBeGreaterThanOrEqual(44); expect(button.font).toBe(14 * scale); }
  await expectWholeWords(chart(page), 4);
  expect(guard.errors).toEqual([]); expect(guard.blocked).toEqual([]);
}

for (const [width, scale, forcedColors = 'none'] of layouts) {
  const suffix = `${width}-${scale}-${forcedColors}`;
  test(`actual Skills retain unknown metrics and stable-code browse at ${suffix}`, async ({ page }) => {
    test.skip(!api, 'Requires explicitly read-only public Dashboard API.');
    const guard = await setup(page, width, scale, forcedColors); guard.mode = 'missing';
    await page.goto('/#dashboard'); await expect(refresh(page)).toHaveAttribute('aria-busy', 'false');
    expect(guard.actual.processed_total).toBeGreaterThan(0); expect(guard.actual.matched_job_total).toBeGreaterThan(0);
    const selected = guard.actual.skills.find(skill => skill.dashboard_bucket != null);
    await expect(chart(page).locator('.skill-chart-summary-grid strong')).toHaveText('Unavailable');
    await expect(chart(page)).toContainText('The matched or successfully enriched Job count is unavailable.');
    await expect(chart(page)).toContainText('Enriched Job count unavailable · Prevalence unavailable');
    expect(await chart(page).locator('.skill-chart-summary-grid strong, .skill-chart-row strong').allTextContents())
      .not.toEqual(expect.arrayContaining([expect.stringMatching(/(?:^|\s)0%/)]));
    await expect(skillStatus(page)).toContainText('Current');
    await record(page, `unknown-${suffix}`, guard, scale);
    const searchRead = page.waitForResponse(response => new URL(response.url()).pathname === '/api/jobs/search');
    await chart(page).getByRole('button', { name: `Browse retained Jobs matched to ${selected.name}`, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#jobs\\?skill_ids=${encodeURIComponent(selected.code)}$`));
    const search = await searchRead; expect(search.status()).toBe(200);
    const submitted = search.request().postDataJSON(); expect(submitted.scope.layers[0].structured_filters.skill_ids).toEqual([selected.code]);
    const result = await search.json(); expect(result.total).toBeGreaterThan(0); expect(result.jobs.length).toBeGreaterThan(0);
    guard.canonicalBrowse = { code: selected.code, submittedSkillIds: submitted.scope.layers[0].structured_filters.skill_ids,
      total: result.total, rows: result.jobs.length };
    await expect(page.getByRole('heading', { name: 'Job Browser', exact: true })).toBeVisible();
    await page.goBack(); await expect(refresh(page)).toHaveAttribute('aria-busy', 'false');
    await expect(chart(page).locator('.skill-chart-summary-grid strong')).toHaveText('Unavailable');
    await record(page, `browse-return-${suffix}`, guard, scale);
  });

  test(`actual Skills malformed reads recover independently and retain successful rows at ${suffix}`, async ({ page }) => {
    test.skip(!api, 'Requires explicitly read-only public Dashboard API.');
    const guard = await setup(page, width, scale, forcedColors); guard.mode = 'invalid-list';
    try {
      await page.goto('/#dashboard'); await expect(refresh(page)).toHaveAttribute('aria-busy', 'false');
      await expect(chart(page).getByRole('alert')).toContainText('Skills data is unavailable.');
      await expect(page.getByRole('article', { name: 'Retained Jobs', exact: true }).locator('strong')).not.toHaveText('Unavailable');
      await expect(skillStatus(page)).toContainText('Unavailable');
      await expect(chart(page).locator('.skill-chart-summary-grid')).toHaveCount(0);
      await record(page, `invalid-initial-${suffix}`, guard, scale);
      const counts = guard.counts(), retry = chart(page).getByRole('button', { name: 'Retry skills' });
      const trigger = await retry.elementHandle(); guard.hold(); await retry.focus(); await page.keyboard.press('Enter');
      await expect(retry).toHaveAttribute('aria-busy', 'true'); await expect(retry).toBeFocused();
      await page.keyboard.press('Space'); await retry.evaluate(button => button.click());
      await expect.poll(() => guard.counts()).toEqual({ ...counts, '/api/stats/skills': counts['/api/stats/skills'] + 1 });
      await record(page, `invalid-pending-${suffix}`, guard, scale); guard.release();
      await expect(retry).toHaveCount(0); await expect(chart(page).getByRole('heading', { level: 3 })).toBeFocused();
      const selected = guard.actual.skills.find(skill => skill.dashboard_bucket != null);
      const row = chart(page).getByRole('button', { name: `Browse retained Jobs matched to ${selected.name}`, exact: true });
      await expect(row).toBeVisible(); expect(await trigger.evaluate(button => button.isConnected)).toBe(false);
      const timestamp = (await skillStatus(page).locator('small').textContent()).match(/Updated at (.+)\./)[1];
      guard.mode = 'invalid-row'; await refresh(page).click();
      await expect(chart(page).getByRole('alert')).toContainText('Skills data is stale.');
      await expect(chart(page).getByRole('alert')).toContainText(`Last successful update: ${timestamp}`);
      await expect(row).toBeVisible(); await expect(skillStatus(page)).toContainText('Stale');
      await record(page, `invalid-retained-${suffix}`, guard, scale);
      const retainedCounts = guard.counts(); guard.mode = 'actual'; await retry.focus(); await page.keyboard.press('Enter');
      await expect(chart(page).getByRole('alert')).toHaveCount(0); await expect(chart(page).getByRole('heading', { level: 3 })).toBeFocused();
      expect(guard.counts()).toEqual({ ...retainedCounts, '/api/stats/skills': retainedCounts['/api/stats/skills'] + 1 });
      await record(page, `invalid-recovered-${suffix}`, guard, scale);
    } finally { guard.release?.(); }
  });
}

for (const mode of ['filtered-empty', 'zero-denominator', 'null-buckets']) {
  test(`actual Skills distinguish ${mode} at 320px 200%`, async ({ page }) => {
    test.skip(!api, 'Requires explicitly read-only public Dashboard API.');
    const guard = await setup(page, 320, 2); guard.mode = mode;
    await page.goto('/#dashboard'); await expect(refresh(page)).toHaveAttribute('aria-busy', 'false');
    if (mode === 'filtered-empty') {
      expect(guard.actual.skills).toEqual([]); expect(guard.actual.matched_job_total).toBeGreaterThan(0);
      await expect(chart(page).locator('.skill-chart-summary-grid strong')).toHaveText(`${guard.actual.match_coverage}%`);
      await expect(chart(page)).toContainText('No ranked canonical Skills returned for this view.');
    } else if (mode === 'zero-denominator') {
      await expect(chart(page).locator('.skill-chart-summary-grid strong')).toHaveText('N/A');
      await expect(chart(page)).toContainText('No successfully enriched Jobs are in this corpus.');
    } else {
      expect(guard.actual.skills.length).toBeGreaterThan(0);
      await expect(chart(page)).toContainText('No dashboard Skill groups in this response.');
    }
    await expect(chart(page)).not.toContainText('No matched canonical Skills yet.');
    await record(page, mode, guard, 2);
  });
}
