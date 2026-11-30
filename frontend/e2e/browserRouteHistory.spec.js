import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { test } from './routeLifecycle';

const product = JSON.parse(await readFile(new URL('../src/fixtures/job_intelligence_product_surfaces.json', import.meta.url), 'utf8'));
const sessionKey = 'job-browser-applied-scope:v1';
const labels = { all: 'All', manual: 'Manual', jobsdb: 'JobsDB', skill: 'Skill' };
const bucketFor = scope => scope.layers[0]?.structured_filters.source_site
  || (scope.layers[0]?.structured_filters.skill_ids?.length ? 'skill' : 'all');
const jobFor = (bucket, number) => ({ ...product.job_search.jobs[0],
  id: `route-${bucket}-${number}`, job_id: `route-${bucket}-${number}`,
  title: `${labels[bucket]} route job ${number}`, source_site: bucket,
});
const csvFor = bucket => 'job_id,title\r\n' + Array.from({ length: 25 }, (_, index) => (
  `route-${bucket}-${index + 1},"${labels[bucket]} 中文 ""review""\nrole ${index + 1}"\r\n`
)).join('');

async function controlledBrowser(page, routes, width, scale) {
  const searches = [], facets = [], exports = [], errors = [], unsupported = [];
  let failReads = false;
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(textScale => document.addEventListener('DOMContentLoaded', () => {
    document.documentElement.style.fontSize = `${14 * textScale}px`;
  }, { once: true }), scale);
  await routes.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (path === '/api/capabilities') return route.fulfill({ json: {
      search: { semantic: { available: true }, hybrid: { available: true } },
      similar_jobs: { available: false },
    } });
    if (path === '/api/jobs/filters') return route.fulfill({ json: product.job_filters });
    if (path === '/api/jobs/search/facets') {
      facets.push(request.postDataJSON());
      return route.fulfill({ json: { sources: [
        { id: 'manual', label: 'Manual Entry', count: 25 },
        { id: 'jobsdb', label: 'JobsDB', count: 25 },
      ], employment_types: [], source_classifications: [] } });
    }
    if (path === '/api/jobs/search') {
      const body = request.postDataJSON(); searches.push(body);
      if (failReads) return route.fulfill({ status: 503, json: { detail: 'Controlled history read failure' } });
      const bucket = bucketFor(body.scope);
      const start = (body.page - 1) * body.page_size;
      const jobs = Array.from({ length: Math.max(0, Math.min(body.page_size, 25 - start)) },
        (_, index) => jobFor(bucket, start + index + 1));
      return route.fulfill({ json: { ...product.job_search, jobs, total: 25, total_pages: 2,
        page: body.page, page_size: body.page_size, applied_scope: body.scope } });
    }
    if (path === '/api/jobs/search/export') {
      const body = request.postDataJSON(); exports.push(body);
      return route.fulfill({ contentType: 'text/csv; charset=utf-8',
        headers: { 'X-Export-Row-Count': '25' }, body: csvFor(bucketFor(body.scope)) });
    }
    const detail = /^\/api\/jobs\/route-(all|manual|jobsdb|skill)-(\d+)$/.exec(path);
    if (detail) return route.fulfill({ json: {
      ...product.job_detail, ...jobFor(detail[1], Number(detail[2])),
    } });
    if (path.endsWith('/similar')) return route.fulfill({ json: {
      source_job_id: path.split('/').at(-2), result_source: 'similarity', recommendations: [],
    } });
    if (path === '/api/companies') return route.fulfill({ json: {
      items: [], total: 0, total_pages: 0, page: 1, page_size: 25,
    } });
    if (path === '/api/companies/enrichment-runs/current') return route.fulfill({ json: null });
    unsupported.push({ path, method: request.method() });
    return route.fulfill({ status: 404, json: { detail: 'Unsupported controlled route' } });
  });
  const draft = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
  const mode = page.getByRole('combobox', { name: 'Search mode', exact: true });
  const ready = async (bucket, pageNumber = 1) => {
    await expect(page.getByRole('region', { name: 'Job results', exact: true })).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('.job-card')).toHaveCount(pageNumber === 1 ? 24 : 1);
    await expect(page.locator('.job-card').first()).toContainText(`${labels[bucket]} route job ${pageNumber === 1 ? 1 : 25}`);
    await expect(page.getByRole('status', { name: 'Refreshing filter counts' })).toHaveCount(0);
    await expect(draft).not.toHaveAttribute('readonly', '');
    expect(bucketFor(searches.at(-1).scope)).toBe(bucket);
    expect(searches.at(-1)).toMatchObject({ page: pageNumber, retrieval_mode: 'lexical' });
  };
  const saved = () => page.evaluate(key => JSON.parse(sessionStorage.getItem(key)), sessionKey);
  const navigate = async (action, bucket, pageNumber = 1) => {
    const before = searches.length;
    const time = page.locator('.query-result-read-state time');
    const priorTime = await time.count() ? await time.getAttribute('datetime') : null;
    await action();
    await expect.poll(() => searches.length).toBeGreaterThan(before);
    await ready(bucket, pageNumber);
    // Identical accepted rows can otherwise let a navigation assertion pass
    // before the newly requested restoration has actually committed.
    if (priorTime) await expect(time).not.toHaveAttribute('datetime', priorTime);
  };
  const exportCurrent = async bucket => {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export 25 results', exact: true }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('job-search-export.csv');
    expect(await readFile(await file.path(), 'utf8')).toBe(csvFor(bucket));
    expect(bucketFor(exports.at(-1).scope)).toBe(bucket);
    expect(exports.at(-1).retrieval_mode).toBe('lexical');
  };
  const chooseManual = async () => {
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('manual');
    await page.getByRole('button', { name: 'New search', exact: true }).click();
  };
  const clean = async () => {
    expect(errors).toEqual([]); expect(unsupported).toEqual([]);
    expect(await page.locator('main').evaluate(main => main.scrollWidth <= main.clientWidth + 1)).toBe(true);
  };
  return { searches, facets, exports, draft, mode, ready, saved, navigate, exportCurrent, chooseManual, clean,
    failReads: value => { failReads = value; } };
}

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Browser ordinary history preserves accepted identity at ${width}px ${scale * 100}%`, async ({ page, routes }) => {
    const h = await controlledBrowser(page, routes, width, scale);
    const navigation = page.getByRole('navigation', { name: 'Main navigation' });
    await page.goto('/#companies');
    await page.getByRole('heading', { name: 'Companies', exact: true }).waitFor();
    await navigation.getByRole('button', { name: 'Job Browser', exact: true }).click();
    await h.ready('all');
    const count = h.searches.length, facetCount = h.facets.length;
    await h.navigate(h.chooseManual, 'manual');
    await expect(page).toHaveURL(/#jobs\?source_site=manual$/);
    expect(h.searches).toHaveLength(count + 1);
    expect(h.facets).toHaveLength(facetCount + 1);
    await h.draft.fill('Later unapplied review'); await h.mode.selectOption('hybrid');
    await page.getByRole('button', { name: 'Next', exact: true }).click(); await h.ready('manual', 2);
    const accepted = await h.saved(); expect(accepted.page).toBe(2);
    await expect(h.draft).toHaveValue('Later unapplied review');
    await expect(h.mode).toHaveValue('hybrid');
    await h.exportCurrent('manual');
    const opener = page.locator('.job-card').getByRole('button', { name: 'View Manual route job 25 at Fixture Company', exact: true });
    await opener.focus();
    const scroll = await page.locator('main').evaluate(main => main.scrollTop);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog').locator('#job-detail-title')).toHaveText('Manual route job 25');
    await page.keyboard.press('Escape'); await expect(opener).toBeFocused();
    expect(await page.locator('main').evaluate(main => main.scrollTop)).toBe(scroll);
    expect(await h.saved()).toEqual(accepted);
    await expect(h.draft).toHaveValue('Later unapplied review');

    // Back targets bare Jobs. Its latest tab snapshot is Manual/page2, but
    // restoring that snapshot must not push the Source URL and trap Back.
    await h.navigate(() => page.goBack(), 'manual', 2);
    await expect(page).toHaveURL(/#jobs$/);
    await expect(h.draft).toHaveValue(''); await expect(h.mode).toHaveValue('lexical');
    await page.goBack();
    await expect(page).toHaveURL(/#companies$/);
    await expect(page.getByRole('heading', { name: 'Companies', exact: true })).toBeVisible();
    expect(await page.locator('main').evaluate(main => main.scrollTop)).toBe(0);
    await h.navigate(() => page.goForward(), 'manual', 2);
    await expect(page).toHaveURL(/#jobs$/);
    expect(await page.locator('main').evaluate(main => main.scrollTop)).toBe(0);
    await h.exportCurrent('manual');
    await h.navigate(() => page.goForward(), 'manual');
    await expect(page).toHaveURL(/#jobs\?source_site=manual$/);
    expect((await h.saved()).page).toBe(1); // Explicit Source entry precedence.
    await h.navigate(() => page.goBack(), 'manual'); await expect(page).toHaveURL(/#jobs$/);
    await page.getByRole('button', { name: 'Next', exact: true }).click(); await h.ready('manual', 2);
    h.failReads(true); await page.reload();
    await expect(page.getByRole('alert', { name: 'Job results read' })).toContainText('Controlled history read failure');
    await expect(page).toHaveURL(/#jobs$/);
    await h.draft.fill('Draft during restoration recovery');
    h.failReads(false); await page.getByRole('button', { name: 'Retry job results', exact: true }).click();
    await h.ready('manual', 2); await expect(page).toHaveURL(/#jobs$/);
    await expect(h.draft).toHaveValue('Draft during restoration recovery');
    await h.exportCurrent('manual');
    await h.clean();
  });

  test(`Browser superseded hash acknowledgement expires at ${width}px ${scale * 100}%`, async ({ page, routes }) => {
    const h = await controlledBrowser(page, routes, width, scale);
    await page.addInitScript(() => {
      window.routeHistoryRedirected = false;
      window.routeHistoryRaceArmed = false;
      window.addEventListener('hashchange', () => {
        if (!window.routeHistoryRaceArmed || location.hash !== '#jobs?source_site=manual') return;
        window.routeHistoryRaceArmed = false;
        window.routeHistoryRedirected = true;
        location.hash = '#jobs?source_site=jobsdb';
      }, true);
      // Model a second user navigation before App observes its own hash write.
      // Install before App so its listener cannot acknowledge the first hash.
    });
    await page.goto('/#jobs'); await h.ready('all');
    await page.evaluate(() => { window.routeHistoryRaceArmed = true; });
    await h.navigate(h.chooseManual, 'jobsdb');
    expect(await page.evaluate(() => window.routeHistoryRedirected)).toBe(true);
    await expect(page).toHaveURL(/#jobs\?source_site=jobsdb$/);
    await h.navigate(() => page.goBack(), 'manual');
    await expect(page).toHaveURL(/#jobs\?source_site=manual$/);
    expect(bucketFor((await h.saved()).scope)).toBe('manual');
    expect(bucketFor(h.facets.at(-1).scope)).toBe('manual');
    await h.exportCurrent('manual');
    await h.navigate(() => page.goForward(), 'jobsdb');
    expect(bucketFor((await h.saved()).scope)).toBe('jobsdb');
    await h.exportCurrent('jobsdb');
    await h.navigate(() => page.evaluate(() => { location.hash = '#jobs?skill_ids=python'; }), 'skill');
    expect(h.searches.at(-1).scope.layers[0].structured_filters.skill_ids).toEqual(['python']);
    await h.navigate(() => page.goBack(), 'jobsdb');
    await h.navigate(() => page.goForward(), 'skill');
    await h.navigate(() => page.reload(), 'skill');
    await h.exportCurrent('skill');
    await h.clean();
  });
}
