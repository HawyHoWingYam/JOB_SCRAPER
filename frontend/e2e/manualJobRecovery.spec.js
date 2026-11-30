import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { forwardCanaryApi } from './liveCanaryRoutes';

test('recovers committed create, edit and duplicate approval after dropped responses', async ({ page }) => {
  test.skip(!process.env.VITE_PROXY_TARGET, 'Requires the isolated manual_recovery_smoke_api.py service');
  test.setTimeout(120_000);
  const api = process.env.VITE_PROXY_TARGET;
  const health = await page.request.get(`${api}/health`);
  expect((await health.json()).service).toBe('manual-recovery-smoke-api');
  if (process.env.LIVE_BROWSER_CANARY === '1') await forwardCanaryApi(page, api);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const attempts = [];
  let dropNext = true;
  let committed;
  await page.route('**/api/jobs/manual**', async (route) => {
    const request = route.request();
    if (!['POST', 'PATCH'].includes(request.method())) return route.fallback();
    attempts.push({ method: request.method(), body: request.postData(), key: request.headers()['idempotency-key'] });
    if (!dropNext) return route.fallback();
    dropNext = false;
    const url = new URL(request.url());
    const actual = await route.fetch({ url: `${api}${url.pathname}${url.search}` });
    expect(actual.ok()).toBeTruthy();
    committed = await actual.json();
    await route.abort('failed');
  });
  const token = `Recovery-${Date.now()}`;
  const title = `${token} Python Engineer`;
  const editedTitle = `${token} Kubernetes Engineer`;
  const company = `${token} Company`;
  await page.goto('/#add-job');
  await page.getByLabel('Job Title').fill(title);
  await page.getByLabel('New Company', { exact: true }).check();
  await page.getByLabel('Company Name').fill(company);
  await page.getByLabel('Website', { exact: true }).fill('example.com');
  await page.getByLabel('Description', { exact: true }).fill(`${token} Build Python platforms`);
  await page.getByText('Optional job details', { exact: true }).click();
  await expect(page.getByLabel('Employment Types').locator('option')).toHaveCount(7);
  await page.getByLabel('Employment Types').selectOption(['full_time', 'permanent']);
  await page.getByLabel('Salary Min').fill('30000');
  await page.getByRole('main').getByRole('button', { name: 'Add Job', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(/fetch/i);
  const originalId = committed.id;
  const state = async () => {
    const result = await page.request.get(`${api}/api/test/manual-recovery?job_id=${originalId}`);
    expect(result.ok()).toBeTruthy();
    return result.json();
  };
  await expect.poll(async () => (await state()).embedding_current, { timeout: 30_000 }).toBe(true);
  expect(await state()).toMatchObject({ manual_jobs: 1, companies: 2, created_events: 1, updated_events: 0 });
  await page.evaluate(() => { window.location.hash = 'jobs'; });
  await expect(page.getByRole('heading', { name: 'Job Browser' })).toBeVisible();
  await page.goto('/#add-job');
  await expect(page.getByLabel('Job Title')).toHaveValue(title);
  await expect(page.getByLabel('Company Name')).toHaveValue(company);
  await expect(page.getByLabel('Description', { exact: true })).toBeDisabled();
  expect(attempts).toHaveLength(1);
  const replayCreate = page.waitForResponse((r) => r.url().endsWith('/api/jobs/manual') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Retry previous save' }).click();
  expect((await (await replayCreate).json()).id).toBe(originalId);
  await expect(page.getByRole('status')).toContainText('was added successfully');
  expect(attempts[1]).toEqual(attempts[0]);
  expect((await state()).receipts).toHaveLength(1);

  await page.getByRole('link', { name: 'Browse jobs' }).click();
  await page.getByRole('button', { name: `View ${title} at ${company}` }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Edit Manual Job' }).click();
  await dialog.getByLabel('Job Title').fill(editedTitle);
  await dialog.getByLabel('Description', { exact: true }).fill(`${token} Operate Kubernetes clusters`);
  await dialog.getByText('Optional job details', { exact: true }).click();
  await dialog.getByLabel('Exp. Min (years)').fill('4');
  dropNext = true;
  await dialog.getByRole('button', { name: 'Save Job' }).click();
  await expect(dialog.getByRole('alert')).toContainText(/fetch/i);
  expect(committed.id).toBe(originalId);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await dialog.getByRole('button', { name: 'Edit Manual Job' }).click();
  await expect(dialog.getByLabel('Job Title')).toHaveValue(editedTitle);
  await expect(dialog.getByLabel('Exp. Min (years)')).toHaveValue('4');
  await page.reload();
  await page.getByRole('button', { name: `View ${editedTitle} at ${company}` }).click();
  await dialog.getByRole('button', { name: 'Edit Manual Job' }).click();
  await expect(dialog.getByRole('button', { name: 'Retry previous save' })).toBeEnabled();
  expect(attempts).toHaveLength(3);
  await dialog.getByRole('button', { name: 'Retry previous save' }).click();
  await expect(dialog.getByRole('heading', { name: editedTitle, exact: true })).toBeVisible();
  await expect(dialog).toContainText('Operate Kubernetes clusters');
  expect(attempts[3]).toEqual(attempts[2]);
  await expect.poll(async () => (await state()).embedding_current, { timeout: 30_000 }).toBe(true);
  expect(await state()).toMatchObject({ manual_jobs: 1, companies: 2, created_events: 1, updated_events: 1 });
  expect((await state()).receipts).toHaveLength(2);
  expect((await state()).document_text).toContain('Operate Kubernetes clusters');
  await page.getByRole('button', { name: 'Close job details' }).click();
  await page.getByPlaceholder('Search Job Description...').fill(`${token} Operate Kubernetes`);
  await page.getByRole('button', { name: 'New search', exact: true }).click();
  await expect(page.getByRole('article', { name: `${editedTitle} at ${company}` })).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Export \d+ results$/ }).click();
  const csv = await readFile(await (await downloadPromise).path(), 'utf8');
  expect(csv).toContain(editedTitle);
  expect(csv).toContain('Operate Kubernetes clusters');
  for (const retrieval_mode of ['semantic', 'hybrid']) {
    await expect.poll(async () => {
      const result = await page.request.post(`${api}/api/jobs/search`, { data: {
        scope: { layers: [{ client_id: 'manual', text_expression: 'Kubernetes', structured_filters: { source_site: 'manual' } }] },
        retrieval_mode, include_facets: false,
      } });
      expect(result.ok()).toBeTruthy();
      return (await result.json()).jobs.map((job) => job.id);
    }, { timeout: 30_000 }).toContain(originalId);
  }

  // The operator deliberately adds one duplicate. Losing that approved result
  // and replaying it must produce two Jobs total, never a third Job/Company.
  await page.goto('/#add-job');
  await page.getByLabel('Job Title').fill(editedTitle);
  await page.getByLabel('Search Company').fill(token);
  await page.getByRole('button', { name: new RegExp(company) }).click();
  await page.getByLabel('Description', { exact: true }).fill(`${token} Operate Kubernetes clusters`);
  await page.getByRole('main').getByRole('button', { name: 'Add Job', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Add anyway' })).toBeVisible();
  dropNext = true;
  await page.getByRole('button', { name: 'Add anyway' }).click();
  await expect(page.getByRole('alert')).toContainText(/fetch/i);
  const duplicateId = committed.id;
  expect(duplicateId).not.toBe(originalId);
  const approvedAttempt = attempts.at(-1);
  expect(JSON.parse(approvedAttempt.body).duplicate_confirmation).toBeTruthy();
  await page.reload();
  const replayDuplicate = page.waitForResponse((r) => r.url().endsWith('/api/jobs/manual') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Retry previous save' }).click();
  expect((await (await replayDuplicate).json()).id).toBe(duplicateId);
  await expect(page.getByRole('status')).toContainText('was added successfully');
  expect(attempts.at(-1)).toEqual(approvedAttempt);
  expect(await state()).toMatchObject({ manual_jobs: 2, companies: 2, created_events: 1, updated_events: 1 });
  const duplicateState = await (await page.request.get(`${api}/api/test/manual-recovery?job_id=${duplicateId}`)).json();
  expect(duplicateState.created_events).toBe(1);
  expect(duplicateState.receipts).toHaveLength(1);
  expect(errors).toEqual([]);
  await page.screenshot({ path: '/tmp/job-scraper-manual-recovery.png', fullPage: true });
});
