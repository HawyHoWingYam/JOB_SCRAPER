import { test, expect } from '@playwright/test';

test('manual edit supersedes in-flight AI and Retry Failed publishes current facts', async ({ page }) => {
  test.skip(!process.env.VITE_PROXY_TARGET, 'Requires manual_ai_smoke_api.py');
  test.setTimeout(120_000);
  const health = await page.request.get(`${process.env.VITE_PROXY_TARGET}/health`);
  expect((await health.json()).service).toBe('manual-ai-smoke-api');
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/#add-job');
  await page.getByLabel('Job Title').fill('Manual AI Platform Engineer');
  await page.getByLabel('New Company', { exact: true }).check();
  await page.getByLabel('Company Name').fill('Manual AI Canary Company');
  await page.getByLabel('Description', { exact: true }).fill('Build reliable Python platforms');
  const createResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/jobs/manual') && response.request().method() === 'POST');
  await page.getByRole('main').getByRole('button', { name: 'Add Job', exact: true }).click();
  const createdHttp = await createResponse;
  expect(createdHttp.ok()).toBeTruthy();
  const created = await createdHttp.json();
  await page.getByRole('link', { name: 'Open AI Enrichment', exact: true }).click();
  await page.getByLabel('Manual Entry', { exact: true }).check();
  await expect(page.getByRole('button', { name: 'Run 1 filtered jobs', exact: true })).toBeEnabled();
  const runResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/ai/runs') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Run 1 filtered jobs', exact: true }).click();
  const runHttp = await runResponse;
  expect(runHttp.ok()).toBeTruthy();
  const run = await runHttp.json();
  await expect.poll(async () => (await (await page.request.get('/api/test/manual-ai')).json()).inputs.length).toBe(1);

  await page.goto('/#jobs');
  await page.getByRole('button', { name: 'View Manual AI Platform Engineer at Manual AI Canary Company', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Edit Manual Job', exact: true }).click();
  await dialog.getByLabel('Description', { exact: true }).fill('Operate Kubernetes clusters');
  await dialog.getByText('Optional job details', { exact: true }).click();
  await dialog.getByLabel('Exp. Min (years)', { exact: true }).fill('7');
  await dialog.getByLabel('Exp. Max (years)', { exact: true }).fill('9');
  const editResponse = page.waitForResponse(response =>
    response.url().includes(`/api/jobs/manual/${created.id}`) && response.request().method() === 'PATCH');
  await dialog.getByRole('button', { name: 'Save Job', exact: true }).click();
  expect((await editResponse).ok()).toBeTruthy();
  await expect(dialog).toContainText('Operate Kubernetes clusters');
  // The provider remains paused until after this UI edit committed.
  expect((await page.request.post('/api/test/manual-ai/release')).ok()).toBeTruthy();
  await expect.poll(async () => (await (await page.request.get(`/api/ai/runs/${run.id}`)).json()).status).toBe('completed_with_failures');
  const failedItems = await (await page.request.get(`/api/ai/runs/${run.id}/items`)).json();
  expect(failedItems.items[0].error_code).toBe('job_evidence_changed');
  const discarded = await (await page.request.get('/api/test/manual-ai')).json();
  expect(discarded.enriched_hash).toBeNull();
  expect(discarded.snapshot_hash).toBeNull();
  expect(discarded.mention_count).toBe(0);
  expect(discarded.success_events).toBe(0);
  const edited = await (await page.request.get(`/api/jobs/${created.id}`)).json();
  expect(edited.experience_min_years).toBe(7);
  expect(edited.experience_max_years).toBe(9);
  expect(edited.ai_summary).toBeNull();

  await page.goto(`/#ai?run=${encodeURIComponent(run.id)}`);
  await expect(page.getByText('Job facts changed during AI generation. Retry to use the current facts.', { exact: true })).toBeVisible();
  const retryResponse = page.waitForResponse(response =>
    response.url().endsWith(`/api/ai/runs/${run.id}/retry-failed`) && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Retry this run’s failed jobs (1)', exact: true }).click();
  const retryHttp = await retryResponse;
  expect(retryHttp.ok()).toBeTruthy();
  const retry = await retryHttp.json();
  await expect.poll(async () => (await (await page.request.get(`/api/ai/runs/${retry.id}`)).json()).status).toBe('completed');
  await page.getByRole('link', { name: `Inspect submitted run ${retry.id}`, exact: true }).click();
  await expect(page.getByRole('region', { name: `Inspect run ${retry.id}`, exact: true })).toContainText('1 succeeded');
  const current = await (await page.request.get(`/api/jobs/${created.id}`)).json();
  expect(current.ai_summary).toBe('Current Kubernetes platform role.');
  expect(current.experience_min_years).toBe(7);
  expect(current.experience_max_years).toBe(9);
  const published = await (await page.request.get('/api/test/manual-ai')).json();
  expect(published.inputs.map(input => input.description)).toEqual(['Build reliable Python platforms', 'Operate Kubernetes clusters']);
  expect(published.enriched_hash).toBe(published.evidence_hash);
  expect(published.snapshot_hash).toBe(published.evidence_hash);
  expect(published.skills.map(skill => skill.code)).toEqual(['platform.kubernetes']);
  expect(published.skills[0].provenance.job_evidence_hash).toBe(published.evidence_hash);
  expect(published.success_events).toBe(1);
  expect(errors).toEqual([]);
  await page.screenshot({ path: '/tmp/job-scraper-manual-ai-workflow.png', fullPage: true });
});
