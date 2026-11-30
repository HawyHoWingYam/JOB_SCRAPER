import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

for (const width of [1366, 760]) {
  test(`Browser criteria stay distinct through refine, edit, restore, ranked modes and CSV at ${width}px`, async ({ page }) => {
    test.skip(!process.env.VITE_PROXY_TARGET, 'Requires isolated collected_job_smoke_api.py');
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    const canaryOrigin = process.env.VITE_PROXY_TARGET;
    expect((await (await page.request.get(`${canaryOrigin}/health`)).json()).service).toBe('collected-job-smoke-api');
    if (process.env.LIVE_BROWSER_CANARY === '1') {
      await page.route(/^https?:\/\/[^/]+\/api\//, async route => {
        const url = new URL(route.request().url());
        const response = await route.fetch({ url: `${canaryOrigin}${url.pathname}${url.search}` });
        await route.fulfill({ response });
      });
    }
    await page.clock.install({ time: new Date('2026-10-07T12:00:00Z') });
    const token = `Clarity-${width}-${Date.now()}`;
    const jobs = [];
    for (const [name, description, posted, from, to] of [
      ['Python "平台", Engineer', `${token} Python platforms\nBuild APIs`, '2026-10-07', 3, 5],
      ['Python Senior', `${token} Python systems`, '2026-10-07', 8, 10],
      ['Python Old', `${token} Python systems`, '2026-09-01', 3, 5],
      ['Python Metadata only', 'Operate warehouses', '2026-10-07', 3, 5],
      ['Python Kubernetes', `${token} Python Kubernetes platforms`, '2026-10-07', 3, 5],
    ]) {
      const title = `${token} ${name}`;
      const response = await page.request.post(`${canaryOrigin}/api/test/collected/jobs`, { data: {
        source_job_id: `${token}-${jobs.length}`, title, description,
        posted_date: `${posted}T12:00:00Z`, experience_min_years: from, experience_max_years: to,
      } });
      expect(response.ok()).toBeTruthy();
      jobs.push({ ...await response.json(), title, description });
    }
    for (const job of jobs) await expect.poll(async () => (await (await page.request.get(`${canaryOrigin}/api/test/collected/jobs/${job.id}/projection`)).json()).document_text, { timeout: 30_000 }).toBe(job.description.replace(/\s+/g, ' ').trim());
    const searches = [];
    page.on('request', request => {
      if (new URL(request.url()).pathname === '/api/jobs/search') searches.push(request.postDataJSON());
    });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/#jobs');
    const filters = page.getByRole('button', { name: 'Filters', exact: true });
    await expect(filters).toHaveAttribute('aria-expanded', 'false');
    await filters.focus();
    await page.keyboard.press('Enter');
    await expect(filters).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('jobsdb');
    const text = page.getByPlaceholder('Search Job Description...');
    await text.fill(token);
    await page.getByRole('button', { name: 'New search', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Export 4 results', exact: true })).toBeEnabled();
    await expect(page.getByRole('article', { name: `${jobs[3].title} at ${jobs[3].company_name}` })).toHaveCount(0);
    const reads = searches.length;
    await text.fill(token);
    await page.getByRole('button', { name: 'Last 7 days', exact: true }).click();
    await page.getByLabel('Job experience from', { exact: true }).fill('3');
    await page.getByLabel('Job experience to', { exact: true }).fill('5');
    await filters.click();
    await expect(filters).toHaveAttribute('aria-expanded', 'false');
    expect(searches).toHaveLength(reads);
    await expect(page.getByRole('button', { name: 'Export 4 results', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Narrow current results', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Export 2 results', exact: true })).toBeEnabled();
    const narrowed = searches.at(-1);
    expect(narrowed.scope.layers).toHaveLength(2);
    expect(narrowed.scope.layers[1].structured_filters).toMatchObject({ posted_date_from: '2026-10-01', posted_date_to: '2026-10-07', experience_years_from: '3', experience_years_to: '5' });
    // Inspect a date-filtered result without replacing its scope or the draft.
    await expect(page.getByRole('status', { name: 'Refreshing filter counts' })).toHaveCount(0);
    await text.fill('Unapplied calendar review');
    const inspectReads = searches.length;
    const inspectContext = await page.evaluate(() => ({ hash: window.location.hash, storage: { ...window.sessionStorage } }));
    const opener = page.getByRole('button', { name: `View ${jobs[0].title} at ${jobs[0].company_name}`, exact: true });
    await opener.focus();
    await page.keyboard.press('Enter');
    const detail = page.getByRole('dialog');
    await expect(detail).toContainText('Build APIs');
    await detail.getByRole('button', { name: 'Close job details' }).click();
    await expect(opener).toBeFocused();
    await expect(text).toHaveValue('Unapplied calendar review');
    expect(searches).toHaveLength(inspectReads);
    expect(await page.evaluate(() => ({ hash: window.location.hash, storage: { ...window.sessionStorage } }))).toEqual(inspectContext);
    await page.getByRole('group', { name: 'Layer 1', exact: true }).getByRole('button', { name: 'Edit layer', exact: true }).click();
    await expect(text).toBeFocused();
    await expect(filters).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByText('Enter applies changes to layer 1; other layers stay in place.', { exact: true })).toBeVisible();
    await text.fill(`"${token} Python Kubernetes platforms"`);
    await text.press('Enter');
    await expect(page.getByRole('button', { name: 'Export 1 results', exact: true })).toBeEnabled();
    expect(searches.at(-1).scope.layers[0].client_id).toBe(narrowed.scope.layers[0].client_id);
    expect(searches.at(-1).scope.layers[1]).toEqual(narrowed.scope.layers[1]);
    const applied = searches.at(-1).scope;
    await page.reload();
    await expect(page.getByRole('button', { name: 'Export 1 results', exact: true })).toBeEnabled();
    expect(searches.at(-1).scope).toEqual(applied);
    expect(searches.at(-1).page).toBe(1);
    await page.getByRole('group', { name: 'Layer 1', exact: true }).getByRole('button', { name: 'Remove layer', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Export 2 results', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Clear all layers', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Applied layers' })).toHaveCount(0);
    expect(searches.at(-1).scope.layers).toEqual([]);
    // Each ranked mode uses real Description embeddings, not a controlled result payload.
    for (const mode of ['lexical', 'semantic', 'hybrid']) {
      await page.getByLabel('Search mode', { exact: true }).selectOption(mode);
      if (await filters.getAttribute('aria-expanded') === 'false') await filters.click();
      await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('jobsdb');
      await text.fill(`${token} Python platforms`);
      const resultResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/jobs/search' && response.request().method() === 'POST');
      await page.getByRole('button', { name: 'New search', exact: true }).click();
      await expect(page.getByRole('article', { name: `${jobs[0].title} at ${jobs[0].company_name}` })).toBeVisible();
      if (mode !== 'lexical') await expect(page.getByText('Ranked results', { exact: true })).toBeVisible();
      const committed = (await (await resultResponse).json()).applied_scope;
      expect(searches.at(-1).retrieval_mode).toBe(mode);
      await text.fill('Unapplied Rust');
      await page.getByLabel('Search mode', { exact: true }).selectOption(mode === 'hybrid' ? 'lexical' : 'hybrid');
      await expect(page.getByRole('status', { name: 'Search draft' })).toContainText('unapplied');
      const exportedRequest = page.waitForRequest(request => new URL(request.url()).pathname === '/api/jobs/search/export');
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: /^Export \d+ results$/ }).click();
      expect((await exportedRequest).postDataJSON()).toEqual({ scope: committed, retrieval_mode: mode });
      const csv = await readFile(await (await download).path(), 'utf8');
      expect(csv).toContain(jobs[0].title.replaceAll('"', '""'));
      expect(csv).toContain('平台');
      expect(csv).not.toContain('Unapplied Rust');
      await page.getByRole('button', { name: 'Discard draft', exact: true }).click();
      await expect(page.getByLabel('Search mode', { exact: true })).toHaveValue(mode);
    }
    await filters.click();
    await page.screenshot({ path: `/tmp/browser-clarity-full-flow-${width}.png` });
    expect(errors).toEqual([]);
  });
}

for (const width of [1366, 760]) {
  test(`collected pages recover shrinking results and export the applied scope at ${width}px`, async ({ page }) => {
    test.skip(!process.env.VITE_PROXY_TARGET, 'Requires isolated collected_job_smoke_api.py');
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    const health = await page.request.get(`${process.env.VITE_PROXY_TARGET}/health`);
    expect(health.ok()).toBeTruthy();
    expect((await health.json()).service).toBe('collected-job-smoke-api');
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const token = `Pages-${width}-${Date.now()}`;
    const seeded = await page.request.post('/api/test/collected/page-cohorts', { data: { token, size: 49 } });
    expect(seeded.ok()).toBeTruthy();
    const cohort = await seeded.json();
    expect(cohort.jobs).toHaveLength(49);
    const shrink = async keep => {
      const response = await page.request.post(`/api/test/collected/page-cohorts/${token}/shrink`, { data: { keep } });
      expect(response.ok()).toBeTruthy();
      expect((await response.json()).remaining).toBe(keep);
    };
    let facetReads = 0;
    page.on('request', request => {
      if (new URL(request.url()).pathname === '/api/jobs/search/facets') facetReads += 1;
    });
    await page.goto('/#jobs');
    if (await page.getByRole('button', { name: 'Filters', exact: true }).getAttribute('aria-expanded') === 'false') await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('jobsdb');
    await page.getByPlaceholder('Search Job Description...').fill(token);
    await page.getByRole('button', { name: 'New search', exact: true }).click();
    await expect(page.getByText('1 / 3', { exact: true })).toBeVisible();
    await expect(page.getByRole('status', { name: 'Refreshing filter counts' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByText('2 / 3', { exact: true })).toBeVisible();
    const originalFacetReads = facetReads;
    await page.getByPlaceholder('Search Job Description...').fill('Unapplied draft');
    await page.getByLabel('Search mode', { exact: true }).selectOption('semantic');
    await shrink(25);
    const requests = [];
    let release;
    const held = new Promise(resolve => { release = resolve; });
    const searchRoute = async route => {
      const body = route.request().postDataJSON();
      requests.push(body);
      const response = await route.fetch();
      if (body.page === 2) await held;
      await route.fulfill({ response });
    };
    await page.route('**/api/jobs/search', searchRoute);
    try {
      await page.getByRole('button', { name: 'Next', exact: true }).click();
      await expect.poll(() => requests.length).toBe(2);
      expect(requests.map(request => request.page)).toEqual([3, 2]);
      expect(requests[1]).toEqual({ ...requests[0], page: 2 });
      expect(requests[1].retrieval_mode).toBe('lexical');
      expect(requests[1].scope.layers[0].text_expression).toBe(token);
      await expect(page.getByText('Querying jobs…', { exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'No Jobs Found' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Export 49 results' })).toBeDisabled();
      release();
      await expect(page.getByText('2 / 2', { exact: true })).toBeVisible();
      await expect(page.getByRole('article')).toHaveCount(1);
      await expect(page.getByPlaceholder('Search Job Description...')).toHaveValue('Unapplied draft');
      await expect(page.getByLabel('Search mode', { exact: true })).toHaveValue('semantic');
      expect(facetReads).toBe(originalFacetReads);
      const exportRequest = page.waitForRequest(request => new URL(request.url()).pathname === '/api/jobs/search/export');
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export 25 results' }).click();
      const exported = (await exportRequest).postDataJSON();
      expect(exported.scope).toEqual(requests[0].scope);
      expect(exported.retrieval_mode).toBe('lexical');
      const csv = await readFile(await (await download).path(), 'utf8');
      for (const job of cohort.jobs.slice(0, 25)) expect(csv).toContain(job.title);
      for (const job of cohort.jobs.slice(25)) expect(csv).not.toContain(job.title);
      expect(csv.match(new RegExp(`${token} Role`, 'g'))).toHaveLength(25);
      await page.screenshot({ path: `/tmp/job-scraper-page-recovered-${width}.png`, fullPage: true });
    } finally {
      release();
    }
    await page.unroute('**/api/jobs/search', searchRoute);
    await page.getByRole('button', { name: 'Previous', exact: true }).click();
    await expect(page.getByText('1 / 2', { exact: true })).toBeVisible();
    await shrink(1);
    const recoveredPages = [];
    page.on('request', request => {
      if (new URL(request.url()).pathname === '/api/jobs/search') recoveredPages.push(request.postDataJSON().page);
    });
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByText('1 / 1', { exact: true })).toBeVisible();
    await expect(page.getByRole('article', { name: `${cohort.jobs[0].title} at ${cohort.company_name}` })).toBeVisible();
    expect(recoveredPages).toEqual([2, 1]);
    await shrink(0);
    await page.getByLabel('Search mode', { exact: true }).selectOption('lexical');
    if (await page.getByRole('button', { name: 'Filters', exact: true }).getAttribute('aria-expanded') === 'false') await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('jobsdb');
    await page.getByPlaceholder('Search Job Description...').fill(token);
    await page.getByRole('button', { name: 'New search', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'No Jobs Found' })).toBeVisible();
    await expect(page.getByText('1 / 1', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Export 0 results' })).toBeDisabled();
    expect(errors).toEqual([]);
  });
}

test('collected detail repair stays current through real ranked search and CSV', async ({ page }) => {
  test.skip(!process.env.VITE_PROXY_TARGET, 'Requires isolated collected_job_smoke_api.py');
  test.setTimeout(120_000);
  const health = await page.request.get(`${process.env.VITE_PROXY_TARGET}/health`);
  expect(health.ok()).toBeTruthy();
  expect((await health.json()).service).toBe('collected-job-smoke-api');
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const token = `Collected-${Date.now()}`;
  const originalTitle = `${token} Python Engineer`;
  const editedTitle = `${token} Kubernetes Engineer`;
  const create = await page.request.post('/api/test/collected/jobs', { data: {
    source_job_id: token, title: originalTitle, description: 'Build Python platforms and APIs',
  } });
  expect(create.ok()).toBeTruthy();
  const job = await create.json();
  const projection = async () => {
    const response = await page.request.get(`/api/test/collected/jobs/${job.id}/projection`);
    expect(response.ok()).toBeTruthy();
    return (await response.json()).document_text;
  };
  await expect.poll(projection, { timeout: 30_000 }).toBe('Build Python platforms and APIs');
  await page.goto('/#jobs');
  if (await page.getByRole('button', { name: 'Filters', exact: true }).getAttribute('aria-expanded') === 'false') await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('jobsdb');
  await page.getByPlaceholder('Search Job Description...').fill('Python platforms');
  await page.getByRole('button', { name: 'New search', exact: true }).click();
  await expect(page.getByRole('article', { name: `${originalTitle} at ${job.company_name}` })).toBeVisible();

  const repair = await page.request.post(`/api/test/collected/jobs/${job.id}/repair`, { data: {
    source_job_id: token, title: editedTitle,
    description: '<p>Operate Kubernetes clusters and infrastructure</p>',
  } });
  expect(repair.ok()).toBeTruthy();
  await expect.poll(projection, { timeout: 30_000 }).toBe('Operate Kubernetes clusters and infrastructure');
  await page.getByPlaceholder('Search Job Description...').fill('Kubernetes clusters');
  await page.getByRole('button', { name: 'New search', exact: true }).click();
  await expect(page.getByRole('article', { name: `${editedTitle} at ${job.company_name}` })).toBeVisible();
  await page.getByRole('button', { name: `View ${editedTitle} at ${job.company_name}` }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Operate Kubernetes clusters and infrastructure');
  await expect(dialog.getByRole('link', { name: 'Original job post' })).toHaveAttribute('href', `https://hk.jobsdb.com/job/${token}`);
  await expect(dialog.getByRole('button', { name: 'Edit Manual Job' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Close job details' }).click();
  for (const mode of ['semantic', 'hybrid']) {
    await page.getByLabel('Search mode', { exact: true }).selectOption(mode);
    if (await page.getByRole('button', { name: 'Filters', exact: true }).getAttribute('aria-expanded') === 'false') await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('jobsdb');
    await page.getByPlaceholder('Search Job Description...').fill('Kubernetes clusters');
    await page.getByRole('button', { name: 'New search', exact: true }).click();
    await expect(page.getByRole('article', { name: `${editedTitle} at ${job.company_name}` })).toBeVisible();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /^Export \d+ results$/ }).click();
    const csv = await readFile(await (await downloadPromise).path(), 'utf8');
    expect(csv).toContain(editedTitle);
    expect(csv).not.toContain(originalTitle);
    expect(csv).toContain(`https://hk.jobsdb.com/job/${token}`);
  }
  await page.screenshot({ path: '/tmp/job-scraper-collected-ranked-results.png', fullPage: true });
  const cleared = await page.request.post(`/api/test/collected/jobs/${job.id}/clear`);
  expect(cleared.ok()).toBeTruthy();
  await expect.poll(projection).toBeNull();
  await page.getByLabel('Search mode', { exact: true }).selectOption('semantic');
  if (await page.getByRole('button', { name: 'Filters', exact: true }).getAttribute('aria-expanded') === 'false') await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('jobsdb');
  await page.getByPlaceholder('Search Job Description...').fill('Kubernetes clusters');
  await page.getByRole('button', { name: 'New search', exact: true }).click();
  await expect(page.getByText('Meaning search', { exact: true })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Loading job results' })).toHaveCount(0);
  await expect(page.getByRole('article', { name: `${editedTitle} at ${job.company_name}` })).toHaveCount(0);
  const emptyExport = await page.request.post('/api/jobs/search/export', { data: {
    retrieval_mode: 'semantic', scope: { layers: [{ client_id: 'collected',
      text_expression: 'Kubernetes clusters', structured_filters: { source_site: 'jobsdb' },
    }] },
  } });
  expect(emptyExport.ok()).toBeTruthy();
  expect(await emptyExport.text()).not.toContain(editedTitle);
  const current = await page.request.get(`/api/jobs/${job.id}`);
  expect((await current.json()).description).toBeNull();
  expect(errors).toEqual([]);
  await page.screenshot({ path: '/tmp/job-scraper-collected-workflow.png', fullPage: true });
});
