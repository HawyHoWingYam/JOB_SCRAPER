import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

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
    await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('jobsdb');
    await page.getByPlaceholder('Search Job Description...').fill(token);
    await page.getByRole('button', { name: 'Search all jobs', exact: true }).click();
    await expect(page.getByText('1 / 3', { exact: true })).toBeVisible();
    await expect(page.getByRole('status', { name: 'Refreshing filter counts' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByText('2 / 3', { exact: true })).toBeVisible();
    const originalFacetReads = facetReads;
    await page.getByPlaceholder('Search Job Description...').fill('Unapplied draft');
    await page.getByLabel('Retrieval mode', { exact: true }).selectOption('semantic');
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
      await expect(page.getByLabel('Retrieval mode', { exact: true })).toHaveValue('semantic');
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
    await page.getByLabel('Retrieval mode', { exact: true }).selectOption('lexical');
    await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('jobsdb');
    await page.getByPlaceholder('Search Job Description...').fill(token);
    await page.getByRole('button', { name: 'Search all jobs', exact: true }).click();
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
  await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('jobsdb');
  await page.getByPlaceholder('Search Job Description...').fill('Python platforms');
  await page.getByRole('button', { name: 'Search all jobs', exact: true }).click();
  await expect(page.getByRole('article', { name: `${originalTitle} at ${job.company_name}` })).toBeVisible();

  const repair = await page.request.post(`/api/test/collected/jobs/${job.id}/repair`, { data: {
    source_job_id: token, title: editedTitle,
    description: '<p>Operate Kubernetes clusters and infrastructure</p>',
  } });
  expect(repair.ok()).toBeTruthy();
  await expect.poll(projection, { timeout: 30_000 }).toBe('Operate Kubernetes clusters and infrastructure');
  await page.getByPlaceholder('Search Job Description...').fill('Kubernetes clusters');
  await page.getByRole('button', { name: 'Search all jobs', exact: true }).click();
  await expect(page.getByRole('article', { name: `${editedTitle} at ${job.company_name}` })).toBeVisible();
  await page.getByRole('button', { name: `View ${editedTitle} at ${job.company_name}` }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Operate Kubernetes clusters and infrastructure');
  await expect(dialog.getByRole('link', { name: 'Original job post' })).toHaveAttribute('href', `https://hk.jobsdb.com/job/${token}`);
  await expect(dialog.getByRole('button', { name: 'Edit Manual Job' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Close job details' }).click();
  for (const mode of ['semantic', 'hybrid']) {
    await page.getByLabel('Retrieval mode', { exact: true }).selectOption(mode);
    await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('jobsdb');
    await page.getByPlaceholder('Search Job Description...').fill('Kubernetes clusters');
    await page.getByRole('button', { name: 'Search all jobs', exact: true }).click();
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
  await page.getByLabel('Retrieval mode', { exact: true }).selectOption('semantic');
  await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('jobsdb');
  await page.getByPlaceholder('Search Job Description...').fill('Kubernetes clusters');
  await page.getByRole('button', { name: 'Search all jobs', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'No Jobs Found' })).toBeVisible();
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
