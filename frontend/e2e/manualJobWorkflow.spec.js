import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('manual intake stays current through browse, export, edit and ranked retrieval', async ({ page }) => {
  test.skip(!process.env.VITE_PROXY_TARGET, 'Requires the isolated manual_job_smoke_api.py service');
  test.setTimeout(120_000);
  const canaryOrigin = process.env.VITE_PROXY_TARGET;
  // The Vite proxy only forwards /api; check the dedicated service directly.
  const apiHealth = await page.request.get(`${canaryOrigin}/health`);
  expect(apiHealth.ok()).toBeTruthy();
  // The collected harness extends the same guarded Manual/real-model app.
  expect(['manual-job-smoke-api', 'collected-job-smoke-api']).toContain((await apiHealth.json()).service);
  if (process.env.LIVE_BROWSER_CANARY === '1') {
    await page.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const url = new URL(route.request().url());
      const response = await route.fetch({ url: `${canaryOrigin}${url.pathname}${url.search}` });
      await route.fulfill({ response });
    });
  }
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const token = `Manual-${Date.now()}`;
  const originalTitle = `${token} Python Engineer`;
  const editedTitle = `${token} Kubernetes Engineer`;
  await page.goto('/#add-job');
  await page.getByLabel('Job Title').fill(originalTitle);
  await page.getByLabel('New Company', { exact: true }).check();
  await page.getByLabel('Company Name').fill(`${token} Company`);
  await page.getByLabel('Description', { exact: true }).fill(`${token} Build Python platforms and APIs`);
  await page.getByText('Optional job details', { exact: true }).click();
  await expect(page.getByLabel('Employment Types').locator('option')).toHaveCount(7);
  await page.getByLabel('Employment Types').selectOption(['full_time', 'permanent']);
  const createdResponse = page.waitForResponse((response) =>
    response.url().endsWith('/api/jobs/manual') && response.request().method() === 'POST');
  await page.getByRole('main').getByRole('button', { name: 'Add Job', exact: true }).click();
  const createdHttp = await createdResponse;
  expect(createdHttp.ok()).toBeTruthy();
  const created = await createdHttp.json();
  expect(created.original_job_url).toBeNull();
  expect(created.ai_enriched_at).toBeNull();
  await expect(page.getByRole('status')).toContainText('was added successfully');
  await page.getByRole('link', { name: 'Browse jobs' }).click();
  if (await page.getByRole('button', { name: 'Filters', exact: true }).getAttribute('aria-expanded') === 'false') await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Source', exact: true })).toBeEnabled();
  await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('manual');
  await page.getByPlaceholder('Search Job Description...').fill(`${token} Build Python`);
  await page.getByRole('button', { name: 'New search', exact: true }).click();
  await expect(page.getByRole('article', { name: `${originalTitle} at ${token} Company` })).toBeVisible();
  await expect(page.getByRole('article', { name: /Collected Control/ })).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Source', exact: true })).toBeEnabled();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Export \d+ results$/ }).click();
  const download = await downloadPromise;
  const csv = await readFile(await download.path(), 'utf8');
  expect(csv).toContain(created.job_id);
  expect(csv).not.toContain('hk.jobsdb.com/job/manual:');
  expect(csv).not.toContain('Collected Control');

  await page.getByRole('button', { name: `View ${originalTitle} at ${token} Company` }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Origin: Manual Entry');
  await expect(dialog.getByRole('link', { name: 'Original job post' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Edit Manual Job' }).click();
  await dialog.getByLabel('Job Title').fill(editedTitle);
  await dialog.getByLabel('Description', { exact: true }).fill(`${token} Operate Kubernetes clusters and infrastructure`);
  const patchResponse = page.waitForResponse((response) =>
    response.url().includes(`/api/jobs/manual/${created.id}`) && response.request().method() === 'PATCH');
  await dialog.getByRole('button', { name: 'Save Job' }).click();
  expect((await patchResponse).ok()).toBeTruthy();
  await expect(dialog.getByRole('heading', { name: editedTitle, exact: true })).toBeVisible();
  await expect(dialog).toContainText('Operate Kubernetes clusters and infrastructure');
  await expect(dialog.getByRole('link', { name: 'Original job post' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Close job details' }).click();
  // The saved description no longer matches the committed Python scope.
  await expect(page.getByRole('heading', { name: 'No Jobs Found' })).toBeVisible();
  await expect(page.getByRole('article', { name: `${originalTitle} at ${token} Company` })).toHaveCount(0);
  if (await page.getByRole('button', { name: 'Filters', exact: true }).getAttribute('aria-expanded') === 'false') await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('manual');
  await page.getByPlaceholder('Search Job Description...').fill(`${token} Operate Kubernetes`);
  await page.getByRole('button', { name: 'New search', exact: true }).click();
  await expect(page.getByRole('article', { name: `${editedTitle} at ${token} Company` })).toBeVisible();
  // Real worker + real model must make the edited Job searchable without enrichment.
  for (const retrievalMode of ['semantic', 'hybrid']) {
    await expect.poll(async () => {
      const response = await page.request.post(`${canaryOrigin}/api/jobs/search`, { data: {
        scope: { layers: [{ client_id: 'manual', text_expression: 'Kubernetes',
          structured_filters: { source_site: 'manual' } }] },
        retrieval_mode: retrievalMode, include_facets: false,
      } });
      expect(response.ok()).toBeTruthy();
      return (await response.json()).jobs.map((job) => job.id);
    }, { timeout: 30_000 }).toContain(created.id);
  }
  await page.reload();
  await expect(page.getByRole('article', { name: `${editedTitle} at ${token} Company` })).toBeVisible();
  const current = await page.request.get(`${canaryOrigin}/api/jobs/${created.id}`);
  expect((await current.json()).ai_enriched_at).toBeNull();
  expect(errors).toEqual([]);
  await page.screenshot({ path: '/tmp/job-scraper-manual-workflow.png', fullPage: true });
});
