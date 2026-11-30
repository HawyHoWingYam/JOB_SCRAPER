import { test, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const actualAPI = process.env.BROWSER_CARD_READ_API;
const evidenceDir = process.env.BROWSER_CARD_EVIDENCE_DIR;
const fixture = JSON.parse(await readFile(new URL('../src/fixtures/job_intelligence_product_surfaces.json', import.meta.url)));
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'wait' }));

async function layout(page, width, scale) {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
    document.documentElement.style.fontSize = `${scale * 100}%`;
  }, { once: true }), scale);
}

test('a late Browser result cannot reclaim navigation while Add Job loads', async ({ page }) => {
  let releaseResults, releaseModule, reads = 0, moduleStarted = false;
  const resultGate = new Promise(resolve => { releaseResults = resolve; });
  const moduleGate = new Promise(resolve => { releaseModule = resolve; });
  const commands = [];
  await page.addInitScript(() => {
    window.cardNavigationHashes = [];
    window.addEventListener('hashchange', () => window.cardNavigationHashes.push(window.location.hash));
  });
  await page.route(url => url.pathname.endsWith('/src/components/jobs/AddJobPage.jsx'), async route => {
    moduleStarted = true;
    await moduleGate;
    await route.continue();
  });
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    let payload;
    if (path === '/api/jobs/search') {
      reads += 1;
      await resultGate;
      payload = { ...fixture.job_search, applied_scope: request.postDataJSON().scope, facets: null };
    } else if (path === '/api/capabilities') payload = { search: { lexical: { available: true } } };
    else if (path === '/api/jobs/search/facets') payload = { sources: [], employment_types: [], source_classifications: [] };
    else if (path === '/api/jobs/filters') payload = fixture.job_filters;
    else { commands.push(path); await route.abort(); return; }
    await route.fulfill({ json: payload });
  });
  try {
    await page.goto('/#jobs');
    await expect(page.getByRole('heading', { name: 'Job Browser', exact: true })).toBeVisible();
    await expect.poll(() => reads).toBeGreaterThan(0);
    await page.locator('.sidebar').getByRole('button', { name: 'Add Job', exact: true }).click();
    await expect(page).toHaveURL(/#add-job$/);
    await expect.poll(() => moduleStarted).toBe(true);
    const response = page.waitForResponse(response => new URL(response.url()).pathname === '/api/jobs/search' && response.status() === 200);
    releaseResults();
    await (await response).finished();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(page).toHaveURL(/#add-job$/);
    releaseModule();
    await expect(page.getByRole('heading', { name: 'Add Job', exact: true })).toBeVisible();
    await expect(page.getByLabel('Job Title *')).toBeVisible();
    expect(await page.evaluate(() => window.cardNavigationHashes)).toEqual(['#add-job']);
    expect(commands).toEqual([]);
  } finally {
    releaseResults();
    releaseModule();
  }
});

async function measure(page, phase, width, scale) {
  const data = await page.locator('.job-grid').evaluate(grid => {
    const main = document.querySelector('#main-content'), clipped = [], bounds = [], split = [];
    const cards = [...grid.querySelectorAll('.job-card')].map(card => {
      for (const element of card.querySelectorAll('.job-title,.meta-item span,.meta-item time,.tag,.view-btn span')) {
        const rect = element.getBoundingClientRect(), walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        if (element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1) clipped.push(element.textContent);
        while (walker.nextNode()) {
          const node = walker.currentNode, range = document.createRange();
          if (!node.textContent.trim()) continue;
          range.selectNodeContents(node);
          for (const line of range.getClientRects()) if (line.width && (line.left < rect.left - 1 || line.right > rect.right + 1 || line.top < rect.top - 1 || line.bottom > rect.bottom + 1)) bounds.push(node.textContent);
          for (const word of node.textContent.matchAll(/[A-Za-z]{4,}/g)) {
            range.setStart(node, word.index); range.setEnd(node, word.index + word[0].length);
            if ([...range.getClientRects()].filter(line => line.width && line.height).length > 1) split.push(word[0]);
          }
        }
      }
      const button = card.querySelector('.view-btn'), rect = button.getBoundingClientRect();
      return { title: card.querySelector('.job-title').textContent, titleFont: parseFloat(getComputedStyle(card.querySelector('.job-title')).fontSize),
        detailText: button.textContent.trim(), buttonFont: parseFloat(getComputedStyle(button).fontSize), width: rect.width, height: rect.height };
    });
    return { mainClient: main.clientWidth, mainScroll: main.scrollWidth, documentScroll: document.documentElement.scrollWidth, clipped, bounds, split, cards };
  });
  expect(data.mainScroll).toBeLessThanOrEqual(data.mainClient + 1);
  expect(data.documentScroll).toBeLessThanOrEqual(width);
  expect(data.clipped).toEqual([]); expect(data.bounds).toEqual([]); expect(data.split).toEqual([]);
  for (const card of data.cards) {
    expect(card.detailText).toBe('View details'); expect(card.buttonFont).toBe(14 * scale);
    expect(card.width).toBeGreaterThanOrEqual(44); expect(card.height).toBeGreaterThanOrEqual(44);
  }
  if (evidenceDir) {
    await mkdir(evidenceDir, { recursive: true });
    await writeFile(`${evidenceDir}/${phase}-${width}-${scale}.json`, JSON.stringify(data, null, 2) + '\n');
    await page.locator('.job-card').first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${evidenceDir}/${phase}-${width}-${scale}.png` });
  }
}

async function expectActualCards(page, payload) {
  await expect(page.locator('.job-card')).toHaveCount(payload.jobs.length);
  for (const [index, job] of payload.jobs.entries()) {
    const card = page.locator('.job-card').nth(index);
    await expect(card).toHaveAccessibleName(`${job.title} at ${job.company_name}`);
    await expect(card.locator('.job-title')).toHaveText(job.title);
    await expect(card.locator('.meta-item').nth(0).locator('span')).toHaveText(job.company_name);
    await expect(card.locator('.meta-item').nth(1).locator('span')).toHaveText(job.location);
    await expect(card.locator('.meta-item-salary')).toContainText('Salary:');
    if (job.posted_date) await expect(card.locator('.meta-item-date')).toContainText(String(new Date(job.posted_date).getFullYear()));
    for (const employment of job.employment_types || []) await expect(card.locator('.type-tag').filter({ hasText: employment.label })).toHaveText(employment.label);
  }
}

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`actual Browser cards retain complete facts and keyboard inspect return at ${width}px ${scale * 100}%`, async ({ page }) => {
    test.skip(!actualAPI, 'Requires explicit BROWSER_CARD_READ_API.');
    await layout(page, width, scale);
    const reads = [], commands = [], similarReads = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), path = new URL(request.url()).pathname, method = request.method();
      if (path.endsWith('/similar')) { similarReads.push(path); await route.abort(); return; }
      if (method !== 'GET' && !(method === 'POST' && ['/api/jobs/search', '/api/jobs/search/facets'].includes(path))) {
        commands.push(path); await route.abort(); return;
      }
      const response = await route.fetch({ maxRetries: 0 });
      expect(response.status()).toBe(200);
      const payload = await response.json();
      reads.push({ path, method, request: request.postData() ? request.postDataJSON() : null, payload,
        controlledRecommendationCapability: path === '/api/capabilities' });
      if (path === '/api/capabilities') {
        await route.fulfill({ response, json: { ...payload, recommendations: { ...payload.recommendations,
          similar_jobs: { ...payload.recommendations?.similar_jobs, available: false, reason: 'controlled_card_read_audit' } } } });
        return;
      }
      await route.fulfill({ response });
    });
    await page.goto('/#jobs'); await expect(page.locator('.job-card')).toHaveCount(24);
    await expect.poll(() => reads.some(item => item.path === '/api/jobs/search/facets')).toBe(true);
    await expectActualCards(page, reads.filter(item => item.path === '/api/jobs/search').at(-1).payload);
    await measure(page, 'all-facts', width, scale);
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await page.getByRole('button', { name: 'Employment Type, 0 selected', exact: true }).click();
    const employment = reads.filter(item => item.path === '/api/jobs/search/facets').at(-1).payload.employment_types.find(option => option.id === 'full_time');
    expect(employment.count).toBeGreaterThan(24);
    await page.getByRole('checkbox', { name: `${employment.label} (${employment.count} jobs)`, exact: true }).check();
    await page.getByRole('button', { name: 'New search', exact: true }).click();
    await expect(page.getByRole('group', { name: 'Layer 1' })).toContainText('Full-time');
    await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Employment Type, 0 selected', exact: true })).toBeEnabled();
    let selected = reads.filter(item => item.path === '/api/jobs/search').at(-1);
    expect(selected.payload.jobs.every(job => job.employment_types.some(type => type.code === 'full_time'))).toBe(true);
    await expectActualCards(page, selected.payload); await measure(page, 'governed-facts', width, scale);
    const draft = page.getByPlaceholder('Search Job Description...');
    await draft.fill('Unapplied card inspection draft');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.locator('.query-console-results')).toContainText('2 /');
    selected = reads.filter(item => item.path === '/api/jobs/search').at(-1);
    expect(selected.request.scope.layers[0].structured_filters.employment_type_codes).toEqual(['full_time']);
    await expectActualCards(page, selected.payload); await measure(page, 'page-two-facts', width, scale);
    const job = selected.payload.jobs[0], card = page.locator('.job-card').first();
    await expect(card).toHaveAccessibleName(`${job.title} at ${job.company_name}`);
    const opener = card.getByRole('button', { name: `View ${job.title} at ${job.company_name}`, exact: true });
    await expect(opener).toHaveText('View details'); await opener.scrollIntoViewIfNeeded();
    expect(await opener.evaluate(element => { const r = element.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return hit === element || element.contains(hit); })).toBe(true);
    const searchCount = reads.filter(item => item.path === '/api/jobs/search').length;
    await card.evaluate(element => { window.inspectedCard = element; });
    await opener.focus(); await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: job.title, exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Close job details' })).toBeFocused();
    const detail = reads.filter(item => item.path === `/api/jobs/${job.id}`).at(-1).payload;
    expect(detail.title).toBe(job.title); expect(detail.company_name).toBe(job.company_name);
    await draft.evaluate(element => element.focus());
    expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true);
    await dialog.getByRole('button', { name: 'Refresh job details', exact: true }).click();
    await expect.poll(() => reads.filter(item => item.path === `/api/jobs/${job.id}`).length).toBe(2);
    await expect(dialog.getByRole('heading', { name: job.title, exact: true })).toBeVisible();
    await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(opener).toBeFocused();
    expect(await card.evaluate(element => element === window.inspectedCard)).toBe(true);
    await expect(draft).toHaveValue('Unapplied card inspection draft');
    await expect(page.locator('.query-console-results')).toContainText('2 /');
    expect(reads.filter(item => item.path === '/api/jobs/search')).toHaveLength(searchCount);
    expect(similarReads).toEqual([]); expect(commands).toEqual([]); expect(errors).toEqual([]);
    await measure(page, 'inspect-return-facts', width, scale);
    if (evidenceDir) await writeFile(`${evidenceDir}/actual-reads-${width}-${scale}.json`, JSON.stringify({ reads, commands, similarReads }, null, 2) + '\n');
  });

  test(`controlled card field states remain complete at ${width}px ${scale * 100}%`, async ({ page }) => {
    await layout(page, width, scale);
    const base = fixture.job_search.jobs[0];
    const long = { ...base, title: 'Senior Software Engineer / Backend Platform and Infrastructure Automation (Java+Openshift / 香港辦公室)',
      company_name: 'International Technology Services (Hong Kong) Limited / 國際科技服務有限公司', location: 'Kwun Tong, Kowloon / 觀塘九龍 (Hybrid)',
      posted_date: '2026-03-08', salary_min: null, salary_max: null, salary_currency: null,
      experience_min_years: null, experience_max_years: null, experience_level: null, experience_provenance: null,
      experience_is_estimated: false, employment_types: [] };
    const jobs = [
      { ...long, id: 'source-card', salary_range: 'HK$40,000–60,000 per month' },
      { ...long, id: 'manual-card', origin: 'manual_entry', title: 'Manual Platform Engineer / 原始輸入職位', salary_range: '', salary_min: 0, salary_max: 20000, salary_currency: 'HKD',
        experience_min_years: 0, experience_max_years: 2, experience_provenance: 'manual',
        employment_types: [{ code: 'full_time', label: 'Full-time' }, { code: 'permanent', label: 'Permanent' }] },
      { ...long, id: 'unspecified-card', title: 'Posting with unspecified experience / 原始職位', salary_range: 'N/A', experience_level: 'not_specified' },
      { ...long, id: 'estimated-card', title: 'Estimated Experience Role / 經驗估算', salary_range: null, experience_min_years: 7, experience_max_years: 9, experience_provenance: 'inferred' },
    ];
    const commands = [];
    await page.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      let payload;
      if (path === '/api/capabilities') payload = { search: { lexical: { available: true }, semantic: { available: false }, hybrid: { available: false } }, recommendations: { similar_jobs: { available: false } } };
      else if (path === '/api/jobs/search') payload = { ...fixture.job_search, jobs, total: jobs.length, total_pages: 1, applied_scope: request.postDataJSON().scope, facets: null };
      else if (path === '/api/jobs/search/facets') payload = { sources: [], employment_types: [], source_classifications: [] };
      else { commands.push(path); await route.abort(); return; }
      await route.fulfill({ json: payload });
    });
    await page.goto('/#jobs'); await expect(page.locator('.job-card')).toHaveCount(4);
    const source = page.getByRole('article', { name: `${jobs[0].title} at ${long.company_name}`, exact: true });
    await expect(source).toContainText('Salary: HK$40,000–60,000 per month');
    await expect(source).toContainText('Employment Type: Unknown'); await expect(source).toContainText('Experience: Not available');
    await expect(source).toContainText('Posted 8 Mar 2026');
    const manual = page.getByRole('article', { name: `${jobs[1].title} at ${long.company_name}`, exact: true });
    await expect(manual).toContainText('Salary: HKD 0–20,000'); await expect(manual).not.toContainText('per month');
    await expect(manual).toContainText('Full-time'); await expect(manual).toContainText('Permanent'); await expect(manual).toContainText('Experience: 0+');
    await expect(page.getByRole('article', { name: `${jobs[2].title} at ${long.company_name}`, exact: true })).toContainText('Experience: Not specified');
    await expect(page.getByRole('article', { name: `${jobs[3].title} at ${long.company_name}`, exact: true })).toContainText('Experience: About 7+');
    await measure(page, 'controlled-field-facts', width, scale); expect(commands).toEqual([]);
  });
}
