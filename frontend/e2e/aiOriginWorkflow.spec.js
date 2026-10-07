import { expect, test } from '@playwright/test';

test('a pathless Source Origin supports explicit preview and a successful real worker run', async ({ page }) => {
  test.skip(!process.env.VITE_PROXY_TARGET, 'Requires isolated source_ai_smoke_api.py with real ML');
  test.setTimeout(120_000);
  await expect.poll(async () => {
    try {
      const health = await page.request.get(`${process.env.VITE_PROXY_TARGET}/health`);
      return health.ok() ? (await health.json()).service : null;
    } catch { return null; }
  }, { timeout: 30_000 }).toBe('source-ai-smoke-api');
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const state = async () => (await (await page.request.get('/api/test/source-ai')).json());
  await expect.poll(async () => {
    const current = await state();
    return current.embedding_current && current.target_indexed;
  }, { timeout: 30_000 }).toBe(true);
  const original = await state();
  const options = await (await page.request.get('/api/ai/pending/filter-options')).json();
  expect(options).toEqual({ sources: [{ source_site: 'jobsdb', classification_paths: [], classifications: [] }] });
  await page.goto('/#ai');
  await page.getByLabel('jobsdb', { exact: true }).check();
  await expect(page.getByLabel('I understand this will select from all pending AI-eligible jobs.', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Run 1 filtered jobs', exact: true })).toBeEnabled();
  await page.screenshot({ path: '/tmp/job-scraper-ai-origin-selection.png', fullPage: true });
  const runResponse = page.waitForResponse((response) => response.url().endsWith('/api/ai/runs') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Run 1 filtered jobs', exact: true }).click();
  const http = await runResponse;
  expect(http.ok()).toBeTruthy();
  expect(http.request().postDataJSON()).toMatchObject({
    filters: { source_sites: ['jobsdb'], source_classification_ids: [], source_subclassification_ids: [] },
    all_pending_acknowledged: false,
  });
  const run = await http.json();
  expect(run.job_ids).toEqual([original.id]);
  await expect.poll(async () => (await state()).inputs.length).toBe(1);
  expect((await page.request.post('/api/test/source-ai/release')).ok()).toBeTruthy();
  await expect.poll(async () => (await (await page.request.get(`/api/ai/runs/${run.id}`)).json()).status).toBe('completed');
  await page.getByRole('link', { name: `Inspect submitted run ${run.id}`, exact: true }).click();
  await expect(page.getByRole('region', { name: `Inspect run ${run.id}`, exact: true })).toContainText('1 succeeded');
  const published = await state();
  expect(published.inputs.map((input) => input.description)).toEqual(['Build reliable Python platforms']);
  expect(published.skills.map((skill) => skill.code)).toEqual(['backend.python']);
  expect(published.snapshot_hash).toBe(published.input_fingerprint);
  expect(published.success_events).toBe(1);
  const detail = await (await page.request.get(`/api/jobs/${original.id}`)).json();
  expect(detail.source_classification_paths).toEqual([]);
  expect(detail.ai_summary).toBe('Current Python source role.');
  // Completed work leaves the selectable pending population, not the corpus.
  expect(await (await page.request.get('/api/ai/pending/filter-options')).json()).toEqual({ sources: [] });
  const empty = await page.request.post('/api/ai/pending/preview', { data: { filters: { source_sites: ['jobsdb'] }, limit: 10 } });
  expect((await empty.json()).effective_item_count).toBe(0);
  await page.goto('/#jobs');
  await page.getByRole('button', { name: 'View Source AI Platform Engineer at Source AI Canary Company', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Current Python source role.');
  await expect(dialog.getByRole('region', { name: 'Skills', exact: true })).toContainText('Python');
  await expect(dialog).toContainText('AI-ranked from the latest enrichment');
  await expect(dialog).toContainText('Current Python responsibilities');
  expect(errors).toEqual([]);
  await page.screenshot({ path: '/tmp/job-scraper-ai-origin-completed.png', fullPage: true });
});
