import { expect, test } from '@playwright/test';

test('a pathless Origin runs enrichment and shows truthful AI ranking and current similarity fallback', async ({ page }) => {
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
  expect(detail.job_intelligence_freshness).toBe('current');
  // Completed work leaves the selectable pending population, not the corpus.
  expect(await (await page.request.get('/api/ai/pending/filter-options')).json()).toEqual({ sources: [] });
  const empty = await page.request.post('/api/ai/pending/preview', { data: { filters: { source_sites: ['jobsdb'] }, limit: 10 } });
  expect((await empty.json()).effective_item_count).toBe(0);
  const rankedHttp = await page.request.get(`/api/jobs/${original.id}/similar`);
  expect(rankedHttp.ok()).toBeTruthy();
  const ranked = await rankedHttp.json();
  expect(ranked.result_source).toBe('ai_ranked');
  expect(ranked.recommendations.map((job) => job.id)).toEqual([original.target_id]);
  expect(ranked.recommendations[0].reason).toBe('Current Python responsibilities');
  expect(ranked.recommendations[0].combined_score).toBeNull();
  await page.goto('/#jobs');
  await page.getByRole('button', { name: 'View Source AI Platform Engineer at Source AI Canary Company', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Current Python source role.');
  await expect(dialog.getByRole('region', { name: 'Skills', exact: true })).toContainText('Python');
  await expect(dialog).toContainText('AI-ranked from the latest enrichment');
  await expect(dialog).toContainText('Current Python responsibilities');
  const related = dialog.getByRole('article', { name: 'Kubernetes Platform Peer', exact: true });
  await expect(related.locator('.related-job-score')).toHaveCount(0);
  for (const width of [1366, 760]) {
    await page.setViewportSize({ width, height: 900 });
    await related.scrollIntoViewIfNeeded();
    await expect(related).toBeVisible();
    await expect(related).toContainText('Current Python responsibilities');
    await page.screenshot({ path: `/tmp/job-scraper-related-ai-ranked-${width}.png` });
    const action = related.getByRole('button', { name: /^View details for Kubernetes Platform Peer/ });
    await action.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveAccessibleName('Kubernetes Platform Peer');
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(dialog.getByRole('button', { name: 'Close job details' })).toBeFocused();
    await page.screenshot({ path: `/tmp/job-scraper-related-target-${width}.png` });
    await dialog.getByRole('button', { name: 'Back to Source AI Platform Engineer', exact: true }).click();
    await expect(dialog).toHaveAccessibleName('Source AI Platform Engineer');
    await expect(action).toBeFocused();
    await expect(dialog).toContainText('Current Python responsibilities');
  }
  await page.screenshot({ path: '/tmp/job-scraper-ai-origin-completed.png', fullPage: true });
  await page.getByRole('button', { name: 'Close job details' }).click();
  // Existing Source repair changes Python facts to Kubernetes after publication.
  // The saved AI snapshot is now stale; actual embeddings must be rebuilt.
  expect((await page.request.post('/api/test/source-ai/repair')).ok()).toBeTruthy();
  await expect.poll(async () => {
    const current = await state();
    return current.embedding_current
      && current.snapshot_hash !== current.input_fingerprint
      && current.document_text.includes('Operate Kubernetes clusters');
  }, { timeout: 30_000 }).toBe(true);
  const retained = await (await page.request.get(`/api/jobs/${original.id}`)).json();
  expect(retained.job_intelligence_freshness).toBe('stale');
  expect(retained.description).toBe('<p>Operate Kubernetes clusters</p>');
  expect(retained.ai_summary).toBe(detail.ai_summary);
  expect(retained.ai_enriched_at).toBe(detail.ai_enriched_at);
  expect(retained.skill_state.skills.map((skill) => skill.name)).toEqual(['Python']);
  const similarityHttp = await page.request.get(`/api/jobs/${original.id}/similar`);
  expect(similarityHttp.ok()).toBeTruthy();
  const similarity = await similarityHttp.json();
  expect(similarity.result_source).toBe('similarity');
  expect(similarity.recommendations.map((job) => job.id)).toEqual([original.target_id]);
  const score = similarity.recommendations[0].combined_score;
  expect(typeof score).toBe('number');
  expect(Number.isFinite(score)).toBe(true);
  expect(similarity.recommendations[0].reason).toBeNull();
  await page.getByRole('button', { name: 'View Source AI Platform Engineer at Source AI Canary Company', exact: true }).click();
  await expect(dialog).toContainText('Suggested by job similarity');
  await expect(dialog).not.toContainText('Current Python responsibilities');
  const staleMessage = dialog.getByText('Job Intelligence may be out of date for the current job facts. Run AI enrichment again to refresh it.', { exact: true });
  await expect(staleMessage).toBeVisible();
  await expect(dialog).toContainText('Current Python source role.');
  await expect(dialog.getByRole('region', { name: 'Skills', exact: true })).toContainText('Python');
  for (const width of [1366, 760]) {
    await page.setViewportSize({ width, height: 900 });
    await related.scrollIntoViewIfNeeded();
    await expect(related.locator('.related-job-score')).toHaveText(`${Math.round(score * 100)}%`);
    await page.screenshot({ path: `/tmp/job-scraper-related-similarity-${width}.png` });
    await related.getByRole('button', { name: /^View details for Kubernetes Platform Peer/ }).click();
    await expect(dialog).toHaveAccessibleName('Kubernetes Platform Peer');
    await dialog.getByRole('button', { name: 'Back to Source AI Platform Engineer', exact: true }).click();
    await expect(dialog).toHaveAccessibleName('Source AI Platform Engineer');
    await expect(dialog).toContainText('Suggested by job similarity');
    await staleMessage.scrollIntoViewIfNeeded();
    await expect(staleMessage).toBeVisible();
    await page.screenshot({ path: `/tmp/job-scraper-source-stale-${width}.png` });
  }
  expect((await state()).inputs).toHaveLength(1);
  expect((await state()).success_events).toBe(1);
  await page.getByRole('button', { name: 'Close job details' }).click();
  await page.goto('/#ai');
  await expect(page.getByLabel('jobsdb', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run 1 filtered jobs', exact: true })).toBeEnabled();
  const refreshResponse = page.waitForResponse((response) => response.url().endsWith('/api/ai/runs') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Run 1 filtered jobs', exact: true }).click();
  const refreshHttp = await refreshResponse;
  expect(refreshHttp.ok()).toBeTruthy();
  const refreshRun = await refreshHttp.json();
  expect(refreshRun.job_ids).toEqual([original.id]);
  await expect.poll(async () => (await (await page.request.get(`/api/ai/runs/${refreshRun.id}`)).json()).status).toBe('completed');
  const refreshed = await (await page.request.get(`/api/jobs/${original.id}`)).json();
  expect(refreshed.job_intelligence_freshness).toBe('current');
  expect(refreshed.ai_summary).toBe('Current Kubernetes source role.');
  expect(refreshed.skill_state.skills.map((skill) => skill.name)).toEqual(['Kubernetes']);
  expect(await (await page.request.get('/api/ai/pending/filter-options')).json()).toEqual({ sources: [] });
  await page.goto('/#jobs');
  await page.getByRole('button', { name: 'View Source AI Platform Engineer at Source AI Canary Company', exact: true }).click();
  await expect(dialog).toContainText('Current Kubernetes source role.');
  await expect(dialog.getByRole('region', { name: 'Skills', exact: true })).toContainText('Kubernetes');
  await expect(dialog).not.toContainText('Job Intelligence may be out of date');
  await expect(dialog).toContainText('Current Kubernetes responsibilities');
  const final = await state();
  expect(final.inputs.map((input) => input.description)).toEqual(['Build reliable Python platforms', '<p>Operate Kubernetes clusters</p>']);
  expect(final.snapshot_hash).toBe(final.input_fingerprint);
  expect(final.success_events).toBe(2);
  expect(errors).toEqual([]);
});

for (const width of [1366, 760]) {
  test(`Related navigation reads current targets, recovers removal and edits a Manual target at ${width}px`, async ({ page }) => {
    test.skip(!process.env.VITE_PROXY_TARGET, 'Requires isolated source_ai_smoke_api.py with real ML');
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const state = async () => (await (await page.request.get('/api/test/source-ai')).json());
    const original = await state();
    const manualTitle = `Related Manual ${width}`;
    const manualResponse = await page.request.post('/api/jobs/manual', { headers: { 'Idempotency-Key': `related-manual-${width}-${Date.now()}` }, data: {
      title: manualTitle, description: 'Operate Kubernetes clusters and Python platforms',
      company: { mode: 'new', name: `Related Manual Company ${width}` },
    } });
    expect(manualResponse.ok()).toBeTruthy();
    const manual = await manualResponse.json();
    await expect.poll(async () => {
      const response = await page.request.get(`/api/jobs/${original.target_id}/similar`);
      expect(response.ok()).toBeTruthy();
      return (await response.json()).recommendations.map((job) => job.id);
    }, { timeout: 30_000 }).toContain(manual.id);
    const beforeReads = await state();
    await page.goto('/#jobs');
    const search = page.getByPlaceholder('Search Job Description...');
    await expect(search).toBeEnabled();
    await search.fill('Kubernetes');
    await page.getByRole('button', { name: 'Search all jobs', exact: true }).click();
    const opener = page.getByRole('button', { name: 'View Source AI Platform Engineer at Source AI Canary Company', exact: true });
    await expect(opener).toBeVisible();
    await search.fill('Unsubmitted Python');
    const searchRequests = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/api/jobs/search') || request.url().endsWith('/api/jobs/search/facets')) searchRequests.push(request.url());
    });
    await opener.click();
    const dialog = page.getByRole('dialog');
    const targetAction = dialog.getByRole('button', { name: /^View details for Kubernetes Platform Peer/ });
    await expect(targetAction).toBeVisible();
    // Removal happens after the actual recommendation read; the target detail
    // must now be the real public 404, with Back still available.
    expect((await page.request.post('/api/test/source-ai/target-availability?deleted=true')).ok()).toBeTruthy();
    try {
      await targetAction.click();
      await expect(dialog.getByRole('alert')).toContainText('Job not found');
      await expect(dialog.getByRole('heading', { name: 'Source AI Platform Engineer', exact: true })).toHaveCount(0);
      expect((await page.request.post('/api/test/source-ai/target-availability?deleted=false')).ok()).toBeTruthy();
      await dialog.getByRole('button', { name: 'Retry job details', exact: true }).click();
      await expect(dialog).toHaveAccessibleName('Kubernetes Platform Peer');
      await dialog.getByRole('button', { name: 'Back to Source AI Platform Engineer', exact: true }).click();
      await expect(dialog).toHaveAccessibleName('Source AI Platform Engineer');
      await expect(targetAction).toBeFocused();
      expect(searchRequests).toEqual([]);
      expect((await state()).event_counts).toEqual(beforeReads.event_counts);
      expect((await state()).snapshot_hash).toBe(beforeReads.snapshot_hash);
      expect((await state()).inputs).toEqual(beforeReads.inputs);
      await page.route(`**/api/jobs/${original.target_id}/similar`, (route) => route.fulfill({
        status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Canary recommendation delivery unavailable' }),
      }), { times: 1 });
      await targetAction.click();
      await expect(dialog).toHaveAccessibleName('Kubernetes Platform Peer');
      await expect(dialog.getByRole('alert')).toContainText('Canary recommendation delivery unavailable');
      await dialog.getByRole('button', { name: 'Retry related jobs', exact: true }).click();
      await expect(dialog).toHaveAccessibleName('Kubernetes Platform Peer');
      await dialog.getByRole('button', { name: `View details for ${manualTitle} at Related Manual Company ${width}`, exact: true }).click();
      await expect(dialog).toHaveAccessibleName(manualTitle);
      await expect(page.getByRole('dialog')).toHaveCount(1);
      await dialog.getByRole('button', { name: 'Edit Manual Job', exact: true }).click();
      const title = dialog.getByRole('textbox', { name: /Job Title/ });
      await expect(title).toBeFocused();
      await expect(dialog.getByRole('button', { name: 'Back to Kubernetes Platform Peer', exact: true })).toBeDisabled();
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).focus();
      await page.keyboard.press('Space');
      await expect(dialog.getByRole('button', { name: 'Edit Manual Job', exact: true })).toBeFocused();
      await dialog.getByRole('button', { name: 'Edit Manual Job', exact: true }).click();
      await title.fill(`${manualTitle} Updated`);
      const savedResponse = page.waitForResponse((response) => response.url().includes(`/api/jobs/manual/${manual.id}`) && response.request().method() === 'PATCH');
      await dialog.getByRole('button', { name: 'Save Job', exact: true }).click();
      expect((await savedResponse).ok()).toBeTruthy();
      await expect(dialog).toHaveAccessibleName(`${manualTitle} Updated`);
      await expect(dialog.getByRole('button', { name: 'Edit Manual Job', exact: true })).toBeFocused();
      const currentManual = await (await page.request.get(`/api/jobs/${manual.id}`)).json();
      expect(currentManual.title).toBe(`${manualTitle} Updated`);
      expect(currentManual.ai_enriched_at).toBeNull();
      await dialog.getByRole('button', { name: 'Back to Kubernetes Platform Peer', exact: true }).click();
      await expect(dialog).toHaveAccessibleName('Kubernetes Platform Peer');
      await dialog.getByRole('button', { name: 'Back to Source AI Platform Engineer', exact: true }).click();
      await expect(dialog).toHaveAccessibleName('Source AI Platform Engineer');
      await page.screenshot({ path: `/tmp/job-scraper-related-return-${width}.png` });
      const geometry = await dialog.evaluate((element) => ({ width: element.clientWidth, scrollWidth: element.scrollWidth, right: element.getBoundingClientRect().right, viewport: window.innerWidth }));
      expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.width + 1);
      expect(geometry.right).toBeLessThanOrEqual(geometry.viewport);
      await page.keyboard.press('Escape');
      await expect(opener).toBeFocused();
      await expect(search).toHaveValue('Unsubmitted Python');
      const downloadPromise = page.waitForEvent('download');
      await page.getByRole('button', { name: /^Export \d+ results$/ }).click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toBe('job-search-export.csv');
      expect((await state()).inputs).toEqual(beforeReads.inputs);
      expect(errors).toEqual([]);
    } finally {
      expect((await page.request.post('/api/test/source-ai/target-availability?deleted=false')).ok()).toBeTruthy();
    }
  });
}
