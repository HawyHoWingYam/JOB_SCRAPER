import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { test } from './routeLifecycle.js';
import { expectFormFits } from './manualFormGeometry.js';

const fixture = JSON.parse(await readFile(new URL('../src/fixtures/job_intelligence_product_surfaces.json', import.meta.url), 'utf8'));

for (const mode of ['create', 'edit']) {
  test(`Manual ${mode} accepts empty employment catalog without losing facts or selected codes`, async ({ page, routes }, testInfo) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = '200%';
    }, { once: true }));
    const commands = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let job = { ...fixture.job_detail, title: 'Manual empty catalog role', origin: 'manual_entry', manual_editable: true,
      employment_types: [{ code: 'full_time', label: 'Full-time' }],
      source_classification_paths: [], source_employment_labels: [] };
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url()), path = url.pathname;
      if (path.startsWith('/api/jobs/manual') && ['POST', 'PATCH'].includes(request.method())) {
        const body = request.postDataJSON();
        commands.push({ method: request.method(), body, key: request.headers()['idempotency-key'] });
        job = { ...job, ...body, company_name: mode === 'create' ? 'Empty catalog Company' : job.company_name };
        await route.fulfill({ json: job });
      } else if (path === '/api/jobs/filters' && url.searchParams.get('include_source_classifications') === 'false') {
        await route.fulfill({ json: { ...fixture.job_filters, employment_types: [] } });
      } else if (path === '/api/jobs/search') {
        await route.fulfill({ json: { ...fixture.job_search, jobs: [job], total: 1 } });
      } else if (path === '/api/jobs/search/facets' || path === '/api/jobs/filters') {
        await route.fulfill({ json: fixture.job_filters });
      } else if (path === `/api/jobs/${job.id}`) {
        await route.fulfill({ json: job });
      } else if (path.endsWith('/similar')) {
        await route.fulfill({ json: { result_source: 'similarity', recommendations: [] } });
      } else if (path === '/api/capabilities') {
        await route.fulfill({ json: { retrieval: { lexical: { available: true } } } });
      } else throw new Error(`Unexpected controlled API request: ${request.method()} ${path}`);
    });
    const owner = mode === 'edit' ? page.getByRole('dialog') : page.getByRole('main');
    const form = owner.locator('.add-job-form');
    const title = `Retained empty ${mode} 中文`;
    await page.goto(mode === 'edit' ? '/#jobs' : '/#add-job');
    if (mode === 'edit') {
      await page.getByPlaceholder('Search Job Description...').fill('Unapplied empty catalog context');
      await page.getByRole('button', { name: 'View Manual empty catalog role at Fixture Company', exact: true }).click();
      await owner.getByRole('button', { name: 'Edit Manual Job', exact: true }).click();
    } else {
      await form.getByLabel('New Company', { exact: true }).check();
      await form.getByLabel('Company Name', { exact: false }).fill('Empty catalog Company');
    }
    await form.getByLabel('Job Title', { exact: false }).fill(title);
    await form.getByLabel('Description', { exact: true }).fill('Retained description 中文');
    await form.getByText('Optional job details', { exact: true }).click();
    const select = form.getByLabel('Employment Types', { exact: true });
    const empty = form.getByRole('status', { name: 'Employment types options', exact: true });
    await expect(empty).toHaveText('No employment type options are currently available. Existing selections are retained.');
    await expect(select).toHaveAttribute('aria-describedby', await empty.getAttribute('id'));
    await expect(select).toHaveAttribute('aria-busy', 'false');
    await expect(select.locator('option')).toHaveCount(0);
    await expect(form.getByRole('alert')).toHaveCount(0);
    expect(commands).toEqual([]);
    await expectFormFits(page, form, mode === 'edit' ? owner.locator('.modal-content') : owner);
    await empty.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.screenshot({ path: testInfo.outputPath('accepted-empty-employment-catalog.png') });
    const save = form.getByRole('button', { name: mode === 'edit' ? 'Save Job' : 'Add Job', exact: true });
    await save.focus(); await page.keyboard.press('Enter');
    if (mode === 'edit') {
      await expect(owner.getByRole('heading', { name: title, exact: true })).toBeVisible();
      await owner.getByRole('button', { name: 'Close job details', exact: true }).click();
      await expect(page.getByRole('button', { name: `View ${title} at Fixture Company`, exact: true })).toBeFocused();
      await expect(page.getByPlaceholder('Search Job Description...')).toHaveValue('Unapplied empty catalog context');
    } else await expect(page.getByRole('status').filter({ hasText: 'was added successfully' })).toContainText(title);
    expect(commands).toHaveLength(1);
    expect(commands[0]).toMatchObject({ method: mode === 'edit' ? 'PATCH' : 'POST',
      body: { title, description: 'Retained description 中文', employment_type_codes: mode === 'edit' ? ['full_time'] : [] } });
    expect(commands[0].key).toBeTruthy(); expect(errors).toEqual([]);
  });
}
