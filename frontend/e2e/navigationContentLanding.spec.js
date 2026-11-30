import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const actualAPI = process.env.NAVIGATION_LANDING_READ_API;
const evidenceDir = process.env.NAVIGATION_LANDING_EVIDENCE_DIR;
const fixture = JSON.parse(await readFile(new URL('../src/fixtures/job_intelligence_product_surfaces.json', import.meta.url)));
const destinations = [
  ['Dashboard', 'Dashboard'], ['Job Browser', 'Job Browser'], ['Add Job', 'Add Job'],
  ['Companies', 'Companies'], ['Scheduler', 'Scheduler'], ['Crawl Tasks', 'Crawl Tasks'],
  ['OfferToday Keywords', 'OfferToday Keyword Packs'], ['AI Enrichment', 'AI Enrichment'], ['Settings', 'AI Runtime'],
];
const nav = page => page.getByRole('navigation', { name: 'Main navigation', exact: true });

async function layout(page, width, scale) {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
    document.documentElement.style.fontSize = `${scale * 100}%`;
  }, { once: true }), scale);
}
async function ready(page, name) {
  await page.getByRole('heading', { name, exact: true }).first().waitFor();
  await page.waitForLoadState('networkidle');
}
async function landing(page, heading) {
  await expect(page.getByRole('main')).toHaveJSProperty('scrollTop', 0);
  const title = page.getByRole('heading', { name: heading, exact: true }).first();
  await expect(title).toBeInViewport({ ratio: 1 });
  const data = await title.evaluate(element => {
    const h = element.getBoundingClientRect(), main = document.querySelector('#main-content'), m = main.getBoundingClientRect();
    return { heading: element.textContent, hash: location.hash, scrollTop: main.scrollTop,
      headingTop: h.top, headingBottom: h.bottom, mainTop: m.top, mainBottom: m.bottom,
      mainClientWidth: main.clientWidth, mainScrollWidth: main.scrollWidth,
      sameMain: main === window.landingMain, focused: document.activeElement?.getAttribute('aria-label') || document.activeElement?.id };
  });
  expect(data.sameMain).toBe(true);
  expect(data.headingTop).toBeGreaterThanOrEqual(data.mainTop);
  expect(data.headingBottom).toBeLessThanOrEqual(data.mainBottom);
  expect(data.mainScrollWidth).toBeLessThanOrEqual(data.mainClientWidth + 1);
  return data;
}
async function evidence(page, name, data) {
  if (!evidenceDir) return;
  await mkdir(evidenceDir, { recursive: true });
  await writeFile(`${evidenceDir}/${name}.json`, JSON.stringify(data, null, 2) + '\n');
  await page.screenshot({ path: `${evidenceDir}/${name}.png` });
}

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`actual warmed destinations preserve navigation and current context at ${width}px ${scale * 100}%`, async ({ page, routes }) => {
    test.skip(!actualAPI, 'Requires explicit NAVIGATION_LANDING_READ_API.');
    expect(new URL(actualAPI).origin).toBe('http://127.0.0.1:8000');
    await layout(page, width, scale);
    const reads = [], commands = [], errors = [], measurements = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith('/api/')) reads.push({ path, method: request.method(), body: request.postData() ? request.postDataJSON() : null });
    });
    await routes.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      if (request.method() !== 'GET' && !(request.method() === 'POST' && ['/api/jobs/search', '/api/jobs/search/facets'].includes(path))) {
        commands.push(path); await route.abort(); return;
      }
      if (path.endsWith('/similar')) { commands.push(path); await route.abort(); return; }
      if (path === '/api/capabilities') {
        const response = await route.fetch({ maxRetries: 0 }), payload = await response.json();
        expect(response.status()).toBe(200);
        await route.fulfill({ response, json: { ...payload, recommendations: { ...payload.recommendations,
          similar_jobs: { ...payload.recommendations?.similar_jobs, available: false, reason: 'controlled_navigation_landing_audit' } } } });
      } else await route.continue();
    });
    await page.goto('/#jobs'); await ready(page, 'Job Browser');
    await page.locator('main').evaluate(element => { window.landingMain = element; });
    // Warm every lazy module; an initial fallback can conceal inherited scroll.
    for (const [label, heading] of destinations) {
      await nav(page).getByRole('button', { name: label, exact: true }).click();
      await ready(page, heading);
    }
    for (const [label, heading] of destinations) {
      const origin = label === 'Job Browser' ? 'Companies' : 'Job Browser';
      await nav(page).getByRole('button', { name: origin, exact: true }).click();
      await ready(page, origin);
      await page.locator(origin === 'Companies' ? '.company-card' : '.job-card').first().waitFor();
      await page.getByRole('main').evaluate(element => { element.scrollTop = element.scrollHeight; });
      const outgoingScroll = await page.getByRole('main').evaluate(element => element.scrollTop);
      expect(outgoingScroll).toBeGreaterThan(0);
      const destination = nav(page).getByRole('button', { name: label, exact: true });
      await destination.focus(); await page.keyboard.press('Enter');
      await ready(page, heading);
      await expect(destination).toBeFocused();
      const result = { outgoingScroll, ...(await landing(page, heading)) };
      measurements.push(result); await evidence(page, `destination-${label.replaceAll(' ', '-')}-${width}-${scale}`, result);
    }

    await nav(page).getByRole('button', { name: 'Job Browser', exact: true }).click();
    await ready(page, 'Job Browser');
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await page.getByRole('button', { name: 'Employment Type, 0 selected', exact: true }).click();
    await page.getByRole('checkbox', { name: /^Full-time \(/ }).check();
    const appliedResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/jobs/search' && response.status() === 200);
    await page.getByRole('button', { name: 'New search', exact: true }).click();
    const applied = await (await appliedResponse).json();
    expect(applied.total).toBeGreaterThan(24);
    expect(applied.jobs.every(job => job.employment_types.some(type => type.code === 'full_time'))).toBe(true);
    await ready(page, 'Job Browser');
    // Facets load independently; their pending notice can still change height
    // after result paging has finished, with native card scroll anchoring.
    await expect(page.getByRole('button', { name: 'Employment Type, 0 selected', exact: true })).toBeEnabled();
    const draft = page.getByPlaceholder('Search Job Description...');
    await draft.fill('Unapplied navigation return draft');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.locator('.query-console-results')).toContainText('2 /');
    await ready(page, 'Job Browser');
    const card = page.locator('.job-card').last(), opener = card.locator('.view-btn');
    await opener.scrollIntoViewIfNeeded(); await opener.focus();
    await card.evaluate(element => { window.landingCard = element; });
    const scroll = await page.getByRole('main').evaluate(element => element.scrollTop);
    const searches = reads.filter(item => item.path === '/api/jobs/search').length;
    const title = await card.locator('.job-title').textContent();
    const detailResponse = () => page.waitForResponse(response =>
      /^\/api\/jobs\/[^/]+$/.test(new URL(response.url()).pathname)
      && response.request().method() === 'GET' && response.status() === 200);
    const openedDetail = detailResponse();
    await page.keyboard.press('Enter');
    await openedDetail;
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: title, exact: true })).toBeVisible();
    const refreshedDetail = detailResponse();
    await dialog.getByRole('button', { name: 'Refresh job details', exact: true }).click();
    await refreshedDetail;
    await expect(dialog.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    expect(await card.evaluate(element => element === window.landingCard)).toBe(true);
    expect(await page.getByRole('main').evaluate(element => element.scrollTop)).toBe(scroll);
    await expect(draft).toHaveValue('Unapplied navigation return draft');
    expect(reads.filter(item => item.path === '/api/jobs/search')).toHaveLength(searches);
    await nav(page).getByRole('button', { name: 'Job Browser', exact: true }).click();
    expect(await page.getByRole('main').evaluate(element => element.scrollTop)).toBe(scroll);
    await expect(draft).toHaveValue('Unapplied navigation return draft');
    await nav(page).getByRole('button', { name: 'Companies', exact: true }).click();
    await ready(page, 'Companies'); measurements.push(await landing(page, 'Companies'));
    await page.goBack(); await ready(page, 'Job Browser');
    measurements.push(await landing(page, 'Job Browser'));
    await expect(page.getByRole('group', { name: 'Layer 1' })).toContainText('Full-time');
    await expect(page.locator('.query-console-results')).toContainText('1 /');
    // Existing session restores applied scope at page1, not an unsent cross-view draft.
    await expect(page.getByPlaceholder('Search Job Description...')).toHaveValue('');
    await page.goForward(); await ready(page, 'Companies'); measurements.push(await landing(page, 'Companies'));

    await nav(page).getByRole('button', { name: 'Add Job', exact: true }).click();
    await ready(page, 'Add Job');
    await page.getByLabel('Job Title *').fill('Retain this unsaved navigation draft');
    await page.getByText('Optional job details', { exact: true }).click();
    await page.getByRole('main').evaluate(element => { element.scrollTop = element.scrollHeight; });
    const manualScroll = await page.getByRole('main').evaluate(element => element.scrollTop);
    expect(manualScroll).toBeGreaterThan(0);
    let prompts = 0, accept = false;
    page.on('dialog', async prompt => {
      prompts += 1;
      expect(prompt.message()).toBe('Discard unsaved Job changes? Choose Cancel to keep editing.');
      await (accept ? prompt.accept() : prompt.dismiss());
    });
    await nav(page).getByRole('button', { name: 'Dashboard', exact: true }).click();
    expect(prompts).toBe(1); await expect(page).toHaveURL(/#add-job$/);
    expect(await page.getByLabel('Job Title *').inputValue()).toBe('Retain this unsaved navigation draft');
    expect(await page.getByRole('main').evaluate(element => element.scrollTop)).toBe(manualScroll);
    accept = true;
    await nav(page).getByRole('button', { name: 'Dashboard', exact: true }).click();
    await ready(page, 'Dashboard'); expect(prompts).toBe(2); measurements.push(await landing(page, 'Dashboard'));
    expect(commands).toEqual([]); expect(errors).toEqual([]);
    await evidence(page, `context-${width}-${scale}`, { measurements, applied: { total: applied.total, scope: applied.applied_scope,
      ids: applied.jobs.map(job => job.id) }, detailScroll: scroll, manualScroll, prompts, reads, commands, errors });
  });
}

for (const [width, scale] of [[1366, 1], [320, 2]]) {
  test(`committed lazy content resets inherited scroll without moving deliberate focus at ${width}px ${scale * 100}%`, async ({ page, routes }) => {
    await layout(page, width, scale);
    let releaseModule, moduleStarted = false;
    const gate = new Promise(resolve => { releaseModule = resolve; });
    const commands = [];
    await routes.route(url => url.pathname.endsWith('/src/components/companies/CompaniesPage.jsx'), async route => {
      moduleStarted = true; await gate; await route.continue();
    });
    await routes.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      let payload;
      if (path === '/api/jobs/search') payload = { ...fixture.job_search,
        jobs: Array.from({ length: 24 }, (_, index) => ({ ...fixture.job_search.jobs[0], id: `role-${index}`, title: `Navigation role ${index}` })),
        total: 24, total_pages: 1, applied_scope: request.postDataJSON().scope, facets: null };
      else if (path === '/api/jobs/search/facets') payload = { sources: [], employment_types: [], source_classifications: [] };
      else if (path === '/api/capabilities') payload = { search: { lexical: { available: true } }, recommendations: { similar_jobs: { available: false } } };
      else if (path === '/api/companies/enrichment-runs/current') payload = null;
      else if (path === '/api/companies') payload = { items: Array.from({ length: 25 }, (_, index) => ({ ...fixture.companies[0], id: `company-${index}`, name: `Navigation Company ${index}` })), total: 25, page: 1, page_size: 25, total_pages: 1 };
      else { commands.push(path); await route.abort(); return; }
      await route.fulfill({ json: payload });
    });
    try {
      await page.goto('/#jobs'); await ready(page, 'Job Browser');
      await page.locator('main').evaluate(element => { window.landingMain = element; element.scrollTop = element.scrollHeight; });
      await nav(page).getByRole('button', { name: 'Companies', exact: true }).click();
      await expect.poll(() => moduleStarted).toBe(true);
      await page.getByRole('main').evaluate(element => { element.scrollTop = element.scrollHeight; element.focus({ preventScroll: true }); });
      await expect(page.getByRole('main')).toBeFocused();
      const pendingScroll = await page.getByRole('main').evaluate(element => element.scrollTop);
      releaseModule(); await ready(page, 'Companies');
      const result = await landing(page, 'Companies');
      await expect(page.getByRole('main')).toBeFocused();
      await page.keyboard.press('Tab');
      expect(await page.getByRole('main').evaluate(element => element.contains(document.activeElement))).toBe(true);
      expect(commands).toEqual([]);
      await evidence(page, `lazy-${width}-${scale}`, { pendingScroll, result, commands });
    } finally { releaseModule(); }
  });
}
