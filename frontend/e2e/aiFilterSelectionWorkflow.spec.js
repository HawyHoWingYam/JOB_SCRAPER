import { expect, test } from '@playwright/test';

test('retained conditions stay visible through scoped real-worker execution and absent-Origin reload', async ({ page }) => {
  test.skip(!process.env.VITE_PROXY_TARGET, 'Requires isolated source_ai_smoke_api.py with real ML');
  test.setTimeout(120_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await expect.poll(async () => {
    try {
      const response = await page.request.get(`${process.env.VITE_PROXY_TARGET}/health`);
      return response.ok() ? (await response.json()).service : null;
    } catch { return null; }
  }, { timeout: 30_000 }).toBe('source-ai-smoke-api');
  const state = async () => (await (await page.request.get('/api/test/source-ai')).json());
  await expect.poll(async () => {
    const current = await state();
    return current.embedding_current && current.target_indexed;
  }, { timeout: 30_000 }).toBe(true);
  const original = await state();
  await page.goto('/#ai');
  await page.evaluate(() => localStorage.setItem('ai-enrichment-filtered-run:v1', JSON.stringify({
    filters: {
      source_sites: ['jobsdb'], source_classification_ids: ['jobsdb:999'],
      source_subclassification_ids: ['jobsdb:9999'],
    }, limit: 17,
  })));
  await page.reload();
  const summary = page.getByRole('region', { name: 'Selected filters' });
  await expect(summary.getByRole('button', { name: 'Remove jobsdb:999 from Source Classifications' })).toBeVisible();
  await expect(summary.getByRole('button', { name: 'Remove jobsdb:9999 from Source Subclassifications' })).toBeVisible();
  await expect(page.getByText('0 match · 0 will run', { exact: true })).toBeVisible();
  await expect(summary.getByText('Not in current choices', { exact: true })).toHaveCount(2);
  for (const width of [1366, 760]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(summary.getByRole('button', { name: 'Remove jobsdb from Origins' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/job-scraper-ai-filter-retained-${width}.png`, fullPage: true });
  }
  await summary.getByRole('button', { name: 'Remove jobsdb:999 from Source Classifications' }).click();
  await expect(summary.getByRole('button', { name: 'Remove jobsdb:9999 from Source Subclassifications' })).toBeVisible();
  await expect(page.getByText('0 match · 0 will run', { exact: true })).toBeVisible();
  await summary.getByRole('button', { name: 'Remove jobsdb:9999 from Source Subclassifications' }).click();
  const launch = page.getByRole('button', { name: 'Run 1 filtered jobs', exact: true });
  await expect(launch).toBeEnabled();
  const submitted = page.waitForResponse((response) => response.url().endsWith('/api/ai/runs') && response.request().method() === 'POST');
  await launch.click();
  const http = await submitted;
  expect(http.ok()).toBeTruthy();
  expect(http.request().postDataJSON()).toMatchObject({
    filters: { source_sites: ['jobsdb'], source_classification_ids: [], source_subclassification_ids: [] },
    limit: 17, all_pending_acknowledged: false,
  });
  const run = await http.json();
  expect(run.job_ids).toEqual([original.id]);
  await expect.poll(async () => (await state()).inputs.length).toBe(1);
  expect((await page.request.post('/api/test/source-ai/release')).ok()).toBeTruthy();
  await expect.poll(async () => (await (await page.request.get(`/api/ai/runs/${run.id}`)).json()).status).toBe('completed');
  const published = await state();
  expect(published.skills.map((skill) => skill.code)).toEqual(['backend.python']);
  expect(published.snapshot_hash).toBe(published.input_fingerprint);
  expect(published.success_events).toBe(1);
  expect((await (await page.request.get(`/api/jobs/${original.id}`)).json()).ai_summary).toBe('Current Python source role.');
  expect(await (await page.request.get('/api/ai/pending/filter-options')).json()).toEqual({ sources: [] });
  await page.reload();
  await expect(summary.getByRole('button', { name: 'Remove jobsdb from Origins' })).toBeVisible();
  await expect(summary.getByText('Not in current choices', { exact: true })).toBeVisible();
  await expect(page.getByText('0 match · 0 will run', { exact: true })).toBeVisible();
  await expect(page.getByLabel('I understand this will select from all pending AI-eligible jobs.', { exact: true })).toHaveCount(0);
  await page.screenshot({ path: '/tmp/job-scraper-ai-filter-completed-760.png', fullPage: true });
  const unscopedPreviews = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/api/ai/pending/preview') && request.postDataJSON().filters.source_sites.length === 0) unscopedPreviews.push(request.url());
  });
  await summary.getByRole('button', { name: 'Remove jobsdb from Origins' }).click();
  await expect(summary).toHaveCount(0);
  await expect(page.getByLabel('I understand this will select from all pending AI-eligible jobs.', { exact: true })).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Run 0 filtered jobs', exact: true })).toBeDisabled();
  // Let the normal preview debounce elapse while checking for an unsolicited wider scope.
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('ai-enrichment-filtered-run:v1')).filters.source_sites)).toEqual([]);
  await page.waitForTimeout(500);
  expect(unscopedPreviews).toEqual([]);
  expect(errors).toEqual([]);
});
