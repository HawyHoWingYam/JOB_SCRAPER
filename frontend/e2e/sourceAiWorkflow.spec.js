import { test, expect } from '@playwright/test';

test('Source repair supersedes AI and failed-only retry publishes current intelligence', async ({ page }) => {
  test.skip(!process.env.VITE_PROXY_TARGET, 'Requires isolated source_ai_smoke_api.py with real ML');
  test.setTimeout(120_000);
  await expect.poll(async () => {
    try {
      const health = await page.request.get(`${process.env.VITE_PROXY_TARGET}/health`);
      return health.ok() ? (await health.json()).service : null;
    } catch {
      return null;
    }
  }, { timeout: 30_000 }).toBe('source-ai-smoke-api');
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 1366, height: 900 });
  const state = async () => (await (await page.request.get('/api/test/source-ai')).json());
  await expect.poll(async () => {
    const current = await state();
    return current.embedding_current && current.target_indexed;
  }, { timeout: 30_000 }).toBe(true);
  const original = await state();
  await page.goto('/#ai');
  await page.getByLabel('I understand this will select from all pending AI-eligible jobs.', { exact: true }).check();
  await expect(page.getByRole('button', { name: 'Run 1 filtered jobs', exact: true })).toBeEnabled();
  const runResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/ai/runs') && response.request().method() === 'POST');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Run 1 filtered jobs', exact: true }).click();
  const runHttp = await runResponse;
  expect(runHttp.ok()).toBeTruthy();
  const run = await runHttp.json();
  await expect.poll(async () => (await state()).inputs.length).toBe(1);
  expect((await state()).inputs[0].candidate_count).toBe(1);

  expect((await page.request.post('/api/test/source-ai/repair')).ok()).toBeTruthy();
  await expect.poll(async () => (await state()).document_text, { timeout: 30_000 }).toBe('Operate Kubernetes clusters');
  const repaired = await state();
  expect(repaired.attribute_hash).toBe(original.attribute_hash);
  expect(repaired.input_fingerprint).not.toBe(original.input_fingerprint);
  expect((await page.request.post('/api/test/source-ai/release')).ok()).toBeTruthy();
  await expect.poll(async () => (await (await page.request.get(`/api/ai/runs/${run.id}`)).json()).status).toBe('completed_with_failures');
  const failedItems = await (await page.request.get(`/api/ai/runs/${run.id}/items`)).json();
  expect(failedItems.items[0].error_code).toBe('job_evidence_changed');
  const discarded = await state();
  expect(discarded.snapshot_hash).toBeNull();
  expect(discarded.mention_count).toBe(0);
  expect(discarded.success_events).toBe(0);
  const fresh = await (await page.request.get(`/api/jobs/${original.id}`)).json();
  expect(fresh.description).toBe('<p>Operate Kubernetes clusters</p>');
  expect(fresh.ai_summary).toBeNull();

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
  const published = await state();
  expect(published.inputs.map(input => input.description)).toEqual(['Build reliable Python platforms', '<p>Operate Kubernetes clusters</p>']);
  expect(published.inputs.map(input => input.candidate_count)).toEqual([1, 1]);
  expect(published.snapshot_hash).toBe(published.input_fingerprint);
  expect(published.snapshot_hash).not.toBe(published.attribute_hash);
  expect(published.skills.map(skill => skill.code)).toEqual(['platform.kubernetes']);
  expect(published.skills[0].provenance.job_evidence_hash).toBe(published.input_fingerprint);
  expect(published.success_events).toBe(1);

  await page.goto('/#jobs');
  await page.getByRole('button', { name: 'View Source AI Platform Engineer at Source AI Canary Company', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Current Kubernetes source role.');
  await expect(dialog.getByRole('region', { name: 'Skills', exact: true })).toContainText('Kubernetes');
  await expect(dialog).toContainText('AI-ranked from the latest enrichment');
  await expect(dialog).toContainText('Kubernetes Platform Peer');
  await expect(dialog).toContainText('Current Kubernetes responsibilities');
  await dialog.getByText('Current Kubernetes responsibilities', { exact: true }).scrollIntoViewIfNeeded();
  await expect(dialog.getByText('AI-ranked from the latest enrichment', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Current Kubernetes responsibilities', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Edit Manual Job', exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
  await page.screenshot({ path: '/tmp/job-scraper-source-ai-workflow.png', fullPage: true });
});
