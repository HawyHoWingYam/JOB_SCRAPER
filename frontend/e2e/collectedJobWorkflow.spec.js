import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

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
