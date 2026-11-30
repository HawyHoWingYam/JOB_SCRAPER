import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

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

  let failConsoleReads = process.env.AI_CONSOLE_RECOVERY_CANARY === '1';
  if (failConsoleReads) {
    for (const path of ['/api/ai/overview?include_excluded_job_ids=false', '/api/ai/runs?monitor=true&include_excluded_job_ids=false']) {
      await page.route(`**${path}`, async route => {
        const actual = await route.fetch({ maxRetries: 0 });
        expect(actual.status()).toBe(200);
        if (failConsoleReads) await route.fulfill({ status: 503, json: { detail: 'Controlled console delivery failure' } });
        else await route.fulfill({ response: actual });
      });
    }
  }
  await page.goto(`/#ai?run=${encodeURIComponent(run.id)}`);
  if (failConsoleReads) {
    const beforeRecovery = await (await page.request.get('/api/ai/runs?limit=20')).json();
    const consoleRetry = page.getByRole('button', { name: 'Retry AI console' });
    await expect(consoleRetry).toHaveAttribute('aria-disabled', 'false');
    await expect(page.getByRole('button', { name: 'Retry this run’s failed jobs (1)' })).toHaveCount(0);
    failConsoleReads = false;
    await consoleRetry.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByLabel('AI overview read status', { exact: true })).toContainText('Current');
    await expect(page.getByLabel('Run monitor read status', { exact: true })).toContainText('Current');
    await expect(page.locator('.ai-console-refresh')).toBeFocused();
    const afterRecovery = await (await page.request.get('/api/ai/runs?limit=20')).json();
    expect(afterRecovery.runs.map(item => item.id)).toEqual(beforeRecovery.runs.map(item => item.id));
  }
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
  await page.unrouteAll({ behavior: 'wait' });
});

for (const width of [1366, 760]) {
  test(`Dashboard Manual repair reaches an explicit AI run at ${width}px`, async ({ page }) => {
    test.skip(!process.env.VITE_PROXY_TARGET, 'Requires manual_ai_smoke_api.py');
    test.setTimeout(120_000);
    const target = process.env.VITE_PROXY_TARGET;
    const read = async (path) => {
      const response = await page.request.get(`${target}/api${path}`);
      expect(response.ok()).toBeTruthy();
      return response.json();
    };
    expect((await (await page.request.get(`${target}/health`)).json()).service).toBe('manual-ai-smoke-api');
    if (process.env.MANUAL_READINESS_LOADED_UI === '1') {
      await page.route(/^https?:\/\/[^/]+\/api\//, async route => {
        const url = new URL(route.request().url());
        const response = await route.fetch({ url: `${target}${url.pathname}${url.search}` });
        await route.fulfill({ response });
      });
    }
    const errors = [];
    const submittedRuns = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (new URL(request.url()).pathname === '/api/ai/runs' && request.method() === 'POST') submittedRuns.push(request.url());
    });
    await page.setViewportSize({ width, height: 900 });
    const fixtureHttp = await page.request.post(`${target}/api/test/manual-ai/source-fixture`);
    expect(fixtureHttp.ok()).toBeTruthy();
    const source = await fixtureHttp.json();
    const title = `Manual repair ${width} ${Date.now()}`;
    const company = `Readiness Company ${width}`;
    await page.goto('/#add-job');
    await page.getByLabel('Job Title').fill(title);
    await page.getByLabel('New Company', { exact: true }).check();
    await page.getByLabel('Company Name').fill(company);
    const creation = page.waitForResponse(response => response.url().endsWith('/api/jobs/manual') && response.request().method() === 'POST');
    await page.getByRole('main').getByRole('button', { name: 'Add Job', exact: true }).click();
    const createdHttp = await creation;
    expect(createdHttp.ok()).toBeTruthy();
    const created = await createdHttp.json();
    expect(created.enrichment_eligibility).toBe('needs_job_description');
    const before = await read(`/test/manual-ai?job_id=${created.id}`);
    expect(await read('/ai/overview')).toMatchObject({ manual_pending_jobs: 0, needs_job_description: 1 });
    await page.evaluate(() => window.sessionStorage.setItem('job-browser-applied-scope:v1', JSON.stringify({
      version: 1, scope: { layers: [{ client_id: 'old', text_expression: 'must not override Dashboard', structured_filters: { source_site: 'jobsdb' } }] },
    })));
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Dashboard', exact: true }).click();
    const readiness = page.getByRole('region', { name: 'Manual Job readiness' });
    await expect(readiness.getByRole('article', { name: 'Manual Jobs awaiting AI' }).locator('strong')).toHaveText('0');
    await expect(readiness.getByRole('article', { name: 'Needs job description' }).locator('strong')).toHaveText('1');
    await expect(readiness).toContainText('Opens all Manual Entry Jobs.');
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeEnabled();
    const review = readiness.getByRole('button', { name: 'Review Manual Jobs' });
    await review.focus();
    await review.press('Enter');
    await expect(page).toHaveURL(/#jobs\?source_site=manual$/);
    const opener = page.getByRole('button', { name: `View ${title} at ${company}`, exact: true });
    await expect(opener).toBeVisible();
    await expect(page.getByRole('article', { name: /Collected readiness control/ })).toHaveCount(0);
    await page.reload();
    await expect(opener).toBeVisible();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /^Export \d+ results$/ }).click();
    const csv = await readFile(await (await downloadPromise).path(), 'utf8');
    expect(csv).toContain(created.job_id);
    expect(csv).not.toContain(source.title);
    expect(csv).not.toContain(source.id);
    const readOnly = await read(`/test/manual-ai?job_id=${created.id}`);
    expect(readOnly.inputs).toEqual(before.inputs);
    expect(readOnly.event_count).toBe(before.event_count);
    expect(readOnly.enriched_hash).toBeNull();
    expect(submittedRuns).toEqual([]);
    await opener.focus();
    await opener.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Needs job description before AI enrichment');
    await dialog.getByRole('button', { name: 'Edit Manual Job', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(dialog.getByLabel('Job Title')).toBeFocused();
    await dialog.getByLabel('Description', { exact: true }).fill('Build reliable Python platforms');
    const patch = page.waitForResponse(response => response.url().includes(`/api/jobs/manual/${created.id}`) && response.request().method() === 'PATCH');
    await dialog.getByRole('button', { name: 'Save Job', exact: true }).click();
    expect((await patch).ok()).toBeTruthy();
    await expect(dialog.getByRole('button', { name: 'Edit Manual Job', exact: true })).toBeFocused();
    await expect(opener).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(opener).toBeFocused();
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Dashboard', exact: true }).click();
    await expect(readiness.getByRole('article', { name: 'Manual Jobs awaiting AI' }).locator('strong')).toHaveText('1');
    await expect(readiness.getByRole('article', { name: 'Needs job description' }).locator('strong')).toHaveText('0');
    expect((await read(`/jobs/${created.id}`)).ai_enriched_at).toBeNull();
    expect((await read(`/test/manual-ai?job_id=${created.id}`)).inputs).toEqual(before.inputs);
    expect(submittedRuns).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/job-scraper-dashboard-manual-${width}.png`, fullPage: true });
    await readiness.screenshot({ path: `/tmp/job-scraper-dashboard-manual-${width}-readiness.png` });
    expect((await page.request.post(`${target}/api/test/manual-ai/release`)).ok()).toBeTruthy();
    await page.getByRole('button', { name: 'Open AI Enrichment', exact: true }).click();
    await page.getByLabel('Manual Entry', { exact: true }).check();
    const runResponse = page.waitForResponse(response => response.url().endsWith('/api/ai/runs') && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Run 1 filtered jobs', exact: true }).click();
    const runHttp = await runResponse;
    expect(runHttp.ok()).toBeTruthy();
    const run = await runHttp.json();
    await expect.poll(async () => (await read(`/ai/runs/${run.id}`)).status).toBe('completed');
    const current = await read(`/jobs/${created.id}`);
    expect(current.ai_summary).toBe('Current Python platform role.');
    const published = await read(`/test/manual-ai?job_id=${created.id}`);
    expect(published.inputs.length).toBe(before.inputs.length + 1);
    expect(published.inputs.at(-1).description).toBe('Build reliable Python platforms');
    expect(published.enriched_hash).toBe(published.evidence_hash);
    expect(published.snapshot_hash).toBe(published.evidence_hash);
    expect(published.skills.map(skill => skill.code)).toEqual(['backend.python']);
    expect(submittedRuns).toHaveLength(1);
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Dashboard', exact: true }).click();
    await expect(readiness.getByRole('article', { name: 'Manual Jobs awaiting AI' }).locator('strong')).toHaveText('0');
    await expect(readiness.getByRole('article', { name: 'Needs job description' }).locator('strong')).toHaveText('0');
    expect(errors).toEqual([]);
  });
}
