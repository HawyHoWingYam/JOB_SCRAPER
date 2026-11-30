import { expect, test } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { expectWholeWords } from './textGeometryAssertions';

const ownedApi = process.env.DASHBOARD_FIRST_USE_API;
const publicApi = process.env.DASHBOARD_READ_API;
const evidenceDir = process.env.DASHBOARD_FIRST_USE_EVIDENCE_DIR;
const guide = page => page.getByRole('region', { name: 'Start a Job collection' });
const total = page => page.getByRole('article', { name: 'Retained Jobs', exact: true }).locator('strong');

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'wait' });
});

async function prepare(page, width, scale, target, allowManual = false, forcedColors = 'none') {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ forcedColors, reducedMotion: 'reduce' });
  await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
    document.documentElement.style.fontSize = `${scale * 100}%`;
  }, { once: true }), scale);
  const calls = [], blocked = [], errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const req = route.request(), url = new URL(req.url());
    const purePost = ['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(url.pathname);
    const manualWrite = allowManual && ((req.method() === 'POST' && url.pathname === '/api/jobs/manual')
      || (req.method() === 'PATCH' && url.pathname.startsWith('/api/jobs/manual/')));
    calls.push({ path: url.pathname + url.search, method: req.method(), target });
    if (req.method() !== 'GET' && !(req.method() === 'POST' && purePost) && !manualWrite) {
      blocked.push({ path: url.pathname, method: req.method() }); await route.abort(); return;
    }
    if (target !== ownedApi) {
      await route.continue({ url: target + url.pathname + url.search });
      return;
    }
    const response = await route.fetch({ url: target + url.pathname + url.search, maxRetries: 0 });
    if (target === ownedApi && url.pathname === '/api/ai/overview') {
      expect(response.status()).toBe(200);
      await route.fulfill({ status: 503, json: { detail: 'Controlled optional AI telemetry delivery failure' } });
    } else if (target === ownedApi && url.pathname === '/api/capabilities') {
      const actual = await response.json();
      await route.fulfill({ response, json: { ...actual, recommendations: { similar_jobs: { available: false } } } });
    } else await route.fulfill({ response });
  });
  return { calls, blocked, errors };
}

async function record(page, name, extra = {}) {
  const region = guide(page);
  if (await region.count()) await expectWholeWords(region, 4);
  await expectWholeWords(page.locator('.dashboard-container article strong'), 4);
  const geometry = await page.locator('main').evaluate(main => ({
    mainClient: main.clientWidth, mainScroll: main.scrollWidth,
    documentWidth: document.documentElement.scrollWidth, viewport: innerWidth,
    buttons: [...main.querySelectorAll('.dashboard-collection-actions button')].map(button => ({
      text: button.textContent, font: parseFloat(getComputedStyle(button).fontSize),
      height: button.getBoundingClientRect().height, width: button.getBoundingClientRect().width,
      focused: document.activeElement === button, outline: getComputedStyle(button).outlineWidth,
    })), hash: location.hash,
  }));
  expect(geometry.mainScroll).toBeLessThanOrEqual(geometry.mainClient + 1);
  expect(geometry.documentWidth).toBeLessThanOrEqual(geometry.viewport);
  for (const button of geometry.buttons) expect(button.height).toBeGreaterThanOrEqual(44);
  if (evidenceDir) {
    await mkdir(evidenceDir, { recursive: true });
    await writeFile(`${evidenceDir}/${name}.json`, JSON.stringify({ geometry, ...extra }, null, 2) + '\n');
    await page.screenshot({ path: `${evidenceDir}/${name}.png` });
  }
  return geometry;
}

const layouts = [[1366, 1], [1366, 2], [760, 1], [760, 2], [320, 1], [320, 2]];
for (const [width, scale, forcedColors = 'none'] of [...layouts, [320, 2, 'active']]) {
  test(`actual empty Dashboard first-use draft and return at ${width}px ${scale * 100}% ${forcedColors}`, async ({ page, request }) => {
    test.skip(!ownedApi, 'Requires a fresh explicitly owned empty PostgreSQL canary.');
    expect((await (await request.get(`${ownedApi}/health`)).json()).service).toBe('manual-ai-smoke-api');
    const before = await (await request.get(`${ownedApi}/api/stats/overview`)).json();
    expect(before.total_jobs).toBe(0);
    const guard = await prepare(page, width, scale, ownedApi, false, forcedColors);
    await page.goto('/#dashboard');
    await expect(guide(page)).toBeVisible(); await expect(total(page)).toHaveText('0');
    await expect(page.getByRole('article', { name: 'Active AI runs' })).toContainText('Unavailable');
    await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeEnabled();
    await page.getByRole('link', { name: 'Skip to main content' }).focus();
    await page.keyboard.press('Enter'); await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    const add = guide(page).getByRole('button', { name: 'Add a Manual Job' });
    await expect(add).toBeFocused(); await add.scrollIntoViewIfNeeded();
    const bounds = await record(page, `empty-${width}-${scale}-${forcedColors}`, { before, guard });
    expect(bounds.buttons.every(button => button.font === 14 * scale)).toBe(true);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#add-job$/);
    const title = page.getByLabel('Job Title'); await title.fill(`Retain draft ${width}-${scale}`);
    const draft = await title.inputValue();
    page.once('dialog', dialog => dialog.dismiss());
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Dashboard', exact: true }).click();
    await expect(page).toHaveURL(/#add-job$/); await expect(title).toHaveValue(draft);
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Dashboard', exact: true }).click();
    await expect(guide(page)).toBeVisible(); await expect(total(page)).toHaveText('0');
    expect(guard.blocked).toEqual([]); expect(guard.errors).toEqual([]);
    expect(guard.calls.every(call => call.method === 'GET')).toBe(true);
    await record(page, `returned-${width}-${scale}-${forcedColors}`, { guard, retainedDraftOnRefusal: true });
  });
}

for (const width of [1366, 760, 320]) {
  test(`actual Dashboard first-use count authority and retained recovery at ${width}px 200%`, async ({ page }) => {
    test.skip(!publicApi, 'Requires explicit read-only public Dashboard API.');
    const guard = await prepare(page, width, 2, publicApi);
    let mode = 'missing', delivered, release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route('**/api/stats/overview', async route => {
      const phase = mode, response = await route.fetch({ url: publicApi + '/api/stats/overview', maxRetries: 0 });
      expect(response.status()).toBe(200); delivered = await response.json();
      if (phase === 'missing') await route.fulfill({ response, json: {} });
      else if (phase === 'invalid') { await gate; await route.fulfill({ response, json: [] }); }
      else await route.fulfill({ response });
    });
    try {
      await page.goto('/#dashboard'); await expect(total(page)).toHaveText('Unavailable');
      await expect(page.locator('.dashboard-pending-action strong')).toHaveText('Unavailable');
      await expect(guide(page)).toHaveCount(0); expect(delivered.total_jobs).toBeGreaterThan(0);
      mode = 'actual'; await page.getByRole('button', { name: 'Refresh', exact: true }).click();
      await expect(total(page)).toHaveText(Number(delivered.total_jobs).toLocaleString('en-US'));
      const retained = await total(page).textContent();
      mode = 'invalid'; await page.getByRole('button', { name: 'Refresh', exact: true }).click();
      await expect(total(page)).toHaveText(retained); await expect(guide(page)).toHaveCount(0);
      release(); await expect(page.getByRole('alert')).toContainText('Operational overview response is unavailable.');
      await expect(total(page)).toHaveText(retained);
      mode = 'actual'; const priorAi = guard.calls.filter(call => call.path === '/api/ai/overview').length;
      await page.getByRole('button', { name: 'Retry overview' }).click();
      await expect(page.getByRole('alert')).toHaveCount(0); await expect(total(page)).toHaveText(retained);
      await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeEnabled();
      expect(guard.calls.filter(call => call.path === '/api/ai/overview')).toHaveLength(priorAi);
      expect(guard.blocked).toEqual([]); expect(guard.errors).toEqual([]);
      await record(page, `counts-${width}`, { delivered, guard, retained });
    } finally { release(); await page.unrouteAll({ behavior: 'wait' }); }
  });
}

test('Dashboard first-use Scheduler action opens the actual public Source board without a command', async ({ page, request }) => {
  test.skip(!ownedApi || !publicApi, 'Requires owned empty overview and separate public Source reader.');
  const empty = await (await request.get(`${ownedApi}/api/stats/overview`)).json(); expect(empty.total_jobs).toBe(0);
  const guard = await prepare(page, 760, 2, publicApi);
  await page.route('**/api/stats/overview', async route => {
    const response = await route.fetch({ url: ownedApi + '/api/stats/overview', maxRetries: 0 });
    await route.fulfill({ response });
  });
  await page.goto('/#dashboard');
  await guide(page).getByRole('button', { name: 'Open Scheduler' }).click();
  await expect(page).toHaveURL(/#scheduler$/);
  await expect(page.getByRole('heading', { name: 'Scheduler', exact: true })).toBeVisible();
  await expect(page.getByRole('tablist', { name: 'Task Control Source' }).getByRole('tab', { name: /JobsDB/ })).toBeVisible();
  await page.goBack(); await expect(guide(page)).toBeVisible();
  expect(guard.blocked).toEqual([]);
  expect(guard.calls.every(call => call.method === 'GET')).toBe(true);
  await record(page, 'task-control-return', { guard, overviewOwner: 'owned empty DB', boardOwner: 'public read-only Source data', noCrawlCommand: true });
});

test('actual empty Dashboard first-use creates, inspects, edits and exports one Manual Job without AI at 320px 200%', async ({ page, request }) => {
  test.skip(!ownedApi, 'Requires explicit owned empty PostgreSQL canary.');
  expect((await (await request.get(`${ownedApi}/api/stats/overview`)).json()).total_jobs).toBe(0);
  const guard = await prepare(page, 320, 2, ownedApi, true);
  await page.goto('/#dashboard'); await guide(page).getByRole('button', { name: 'Add a Manual Job' }).click();
  await page.getByLabel('Job Title').fill('First use Manual Engineer');
  await page.getByLabel('New Company', { exact: true }).check();
  await page.getByLabel('Company Name').fill('First use Manual Company');
  await page.getByLabel('Description', { exact: true }).fill('First use reliable Python platforms');
  const createdRead = page.waitForResponse(response => new URL(response.url()).pathname === '/api/jobs/manual' && response.request().method() === 'POST');
  await page.getByRole('main').getByRole('button', { name: 'Add Job', exact: true }).click();
  const createdResponse = await createdRead; expect(createdResponse.status()).toBe(200); const created = await createdResponse.json();
  expect(created.ai_enriched_at).toBeNull();
  await page.getByRole('link', { name: 'Browse jobs' }).click();
  const opener = page.getByRole('button', { name: 'View First use Manual Engineer at First use Manual Company', exact: true });
  await opener.click();
  const dialog = page.getByRole('dialog'); await expect(dialog).toContainText('Origin: Manual Entry');
  await dialog.getByRole('button', { name: 'Edit Manual Job', exact: true }).click();
  await dialog.getByLabel('Description', { exact: true }).fill('First use current Kubernetes platforms');
  const editedRead = page.waitForResponse(response => new URL(response.url()).pathname === `/api/jobs/manual/${created.id}` && response.request().method() === 'PATCH');
  await dialog.getByRole('button', { name: 'Save Job', exact: true }).click();
  expect((await editedRead).ok()).toBe(true); await expect(dialog).toContainText('First use current Kubernetes platforms');
  await page.keyboard.press('Escape'); await expect(opener).toBeFocused();
  const downloadRead = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export 1 results', exact: true }).click();
  const csv = await readFile(await (await downloadRead).path(), 'utf8');
  expect(csv).toContain(created.job_id); expect(csv).toContain('First use current Kubernetes platforms');
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Dashboard', exact: true }).click();
  await expect(total(page)).toHaveText('1'); await expect(guide(page)).toHaveCount(0);
  const state = await (await request.get(`${ownedApi}/api/test/manual-ai`)).json();
  expect(state.inputs).toEqual([]); expect(state.success_events).toBe(0); expect(state.enriched_hash).toBeNull();
  const history = await (await request.get(`${ownedApi}/api/ai/runs?limit=20`)).json(); expect(history.runs).toEqual([]);
  expect(guard.blocked).toEqual([]); expect(guard.errors).toEqual([]);
  expect(guard.calls.filter(call => call.method === 'POST' && call.path.startsWith('/api/ai/'))).toEqual([]);
  await record(page, 'manual-complete', { createdId: created.id, jobId: created.job_id, state, history, guard, csvContainsCurrentFacts: true });
});
