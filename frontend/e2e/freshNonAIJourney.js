import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

const parseCsv = text => JSON.parse(execFileSync('python3', ['-c',
  'import csv,io,json,sys; print(json.dumps(list(csv.DictReader(io.StringIO(sys.stdin.read())))))'],
{ input: text, encoding: 'utf8' }));

export async function runFreshNonAIJourney({ page, testInfo, width = 1280, scale = 100,
  viewportSetup = true, afterOpen = async () => {}, observe = async () => {}, captureFinal }) {
    const api = process.env.FRESH_NON_AI_API;
    const state = async () => {
      const response = await page.request.get(`${api}/api/test/fresh-state`);
      expect(response.ok()).toBeTruthy();
      return response.json();
    };
    const initial = await state();
    expect(initial.database).toMatch(/^jobs_fresh_non_ai_.*_test$/);
    expect(initial.jobs).toEqual([]);
    expect(initial.tables.employment_types.rows).toBe(7);
    expect(Object.entries(initial.tables).filter(([name]) => name !== 'employment_types')
      .every(([, table]) => table.rows === 0)).toBe(true);
    const response = await page.request.get(`${api}/api/capabilities`);
    expect(response.ok()).toBeTruthy();
    const capabilities = await response.json();
    expect(capabilities.search.lexical.available).toBe(true);
    expect(capabilities.search.semantic.available).toBe(false);
    expect(capabilities.search.hybrid.available).toBe(false);
    expect(capabilities.recommendations.similar_jobs.available).toBe(false);
    expect(capabilities.ai.jobs.is_ready).toBe(false);
    expect(capabilities.ai.companies.is_ready).toBe(false);

    const errors = [], failed = [], commands = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', http => {
      if (http.url().includes('/api/') && http.status() >= 400) failed.push({ url: http.url(), status: http.status() });
    });
    page.on('request', request => {
      if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method())
        && /\/api\/(ai|jobs\/manual)(\/|$)/.test(new URL(request.url()).pathname)) {
        commands.push({ method: request.method(), path: new URL(request.url()).pathname,
          key: request.headers()['idempotency-key'] });
      }
    });
    if (viewportSetup) {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(percent => document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = `${14 * percent / 100}px`;
      }, { once: true }), scale);
    }
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    const main = page.getByRole('main');
    const ready = async title => {
      await expect(page.getByRole('region', { name: 'Job results', exact: true })).toHaveAttribute('aria-busy', 'false');
      await expect(page.locator('.job-card')).toHaveCount(1);
      await expect(page.locator('.job-card')).toContainText(title);
      await expect(page.getByRole('status', { name: 'Refreshing filter counts' })).toHaveCount(0);
    };
    await page.goto('/#jobs');
    await afterOpen();
    const empty = page.getByRole('status', { name: 'Empty job results' });
    await expect(empty).toContainText('AI setup is optional.');
    const mode = page.getByRole('combobox', { name: 'Search mode', exact: true });
    await expect(mode.getByRole('option', { name: 'Keyword', exact: true })).toBeEnabled();
    await expect(mode.getByRole('option', { name: 'Meaning', exact: true })).toBeDisabled();
    await expect(mode.getByRole('option', { name: 'Combined', exact: true })).toBeDisabled();

    await empty.getByRole('link', { name: 'Open Scheduler' }).click();
    await expect(page).toHaveTitle('Scheduler | JobsDB Ops');
    await expect(main.getByRole('heading').first()).toBeVisible();
    for (const [button, heading] of [['Dashboard', 'Dashboard'], ['Companies', 'Companies'],
      ['AI Enrichment', 'AI Enrichment'], ['Settings', 'AI Runtime']]) {
      await observe(`navigation-${button}`, nav.getByRole('button', { name: button, exact: true }));
      await nav.getByRole('button', { name: button, exact: true }).click();
      await expect(main.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    }
    await nav.getByRole('button', { name: 'Job Browser', exact: true }).click();
    await expect(empty).toContainText('No saved jobs are available to browse yet.');
    await empty.getByRole('link', { name: 'Add a Manual Job' }).focus();
    await page.keyboard.press('Enter');
    await expect(main.getByRole('heading', { name: 'Add Job', exact: true })).toBeVisible();
    const token = `fresh-${Date.now()}`;
    const company = 'First use 中文 Company';
    const title = `First use 中文 "Engineer", ${token}`;
    const editedTitle = `Updated 中文 "Engineer", ${token}`;
    const description = `${token} Build Python, "reliable" services.\n中文第二行`;
    const editedDescription = `${token} Operate current services.\n中文 "current", review`;
    await page.getByLabel('Job Title').fill(title);
    await page.getByLabel('New Company', { exact: true }).check();
    await page.getByLabel('Company Name').fill(company);
    await page.getByLabel('Description', { exact: true }).fill(description);
    await page.getByText('Optional job details', { exact: true }).click();
    await expect(page.getByLabel('Employment Types').locator('option')).toHaveCount(7);
    await page.getByLabel('Employment Types').selectOption(['full_time', 'permanent']);
    const createdPromise = page.waitForResponse(http => http.url().endsWith('/api/jobs/manual')
      && http.request().method() === 'POST');
    await observe('create-job', main.getByRole('button', { name: 'Add Job', exact: true }));
    await main.getByRole('button', { name: 'Add Job', exact: true }).click();
    const createdHttp = await createdPromise;
    expect(createdHttp.ok()).toBeTruthy();
    const created = await createdHttp.json();
    expect(created.ai_enriched_at).toBeNull();
    expect(created.original_job_url).toBeNull();
    await expect(page.getByRole('status')).toContainText('was added successfully');
    const afterCreate = await state();
    expect(afterCreate.jobs).toHaveLength(1);
    expect(afterCreate.tables.companies.rows).toBe(1);
    expect(afterCreate.tables.manual_job_mutation_receipts.rows).toBe(1);
    expect(afterCreate.tables.event_outbox.rows).toBe(1);
    await page.getByRole('link', { name: 'Browse jobs', exact: true }).click();
    await ready(title);
    if (await page.getByRole('button', { name: 'Filters', exact: true }).getAttribute('aria-expanded') === 'false') {
      await page.getByRole('button', { name: 'Filters', exact: true }).click();
    }
    await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('manual');
    const draft = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
    await draft.fill(token);
    await observe('description-search', page.getByRole('button', { name: 'New search', exact: true }));
    await page.getByRole('button', { name: 'New search', exact: true }).click();
    await ready(title);
    const exportCurrent = async (expectedTitle, expectedDescription) => {
      await observe('export', page.getByRole('button', { name: 'Export 1 results', exact: true }));
      const downloadPromise = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export 1 results', exact: true }).click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toBe('job-search-export.csv');
      const rows = parseCsv(await readFile(await download.path(), 'utf8'));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ job_id: created.job_id, title: expectedTitle,
        company_name: company, original_job_url: '', ai_summary: '', skills: '',
        company_ai_description: '', description_text: expectedDescription.replace(/\s+/g, ' ').trim() });
    };
    await exportCurrent(title, description);
    expect((await state()).tables).toEqual(afterCreate.tables);
    await draft.fill('Later unapplied draft');
    await page.getByRole('button', { name: `View ${title} at ${company}`, exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Origin: Manual Entry');
    await expect(dialog).toContainText('AI enrichment not run yet');
    await expect(dialog).toContainText('Related jobs are unavailable in the current runtime profile.');
    await expect(dialog.getByRole('link', { name: 'Original job post' })).toHaveCount(0);
    await observe('detail-edit', dialog.getByRole('button', { name: 'Edit Manual Job', exact: true }));
    await dialog.getByRole('button', { name: 'Edit Manual Job', exact: true }).click();
    await dialog.getByLabel('Job Title').fill(editedTitle);
    await dialog.getByLabel('Description', { exact: true }).fill(editedDescription);
    const patchedPromise = page.waitForResponse(http => http.url().endsWith(`/api/jobs/manual/${created.id}`)
      && http.request().method() === 'PATCH');
    await observe('save-job', dialog.getByRole('button', { name: 'Save Job', exact: true }));
    await dialog.getByRole('button', { name: 'Save Job', exact: true }).click();
    expect((await patchedPromise).ok()).toBeTruthy();
    await expect(dialog.getByRole('heading', { name: editedTitle, exact: true })).toBeVisible();
    await observe('detail-close', dialog.getByRole('button', { name: 'Close job details' }));
    await dialog.getByRole('button', { name: 'Close job details' }).click();
    await ready(editedTitle);
    await expect(page.getByRole('button', { name: `View ${editedTitle} at ${company}`, exact: true })).toBeFocused();
    await expect(draft).toHaveValue('Later unapplied draft');
    const afterEdit = await state();
    expect(afterEdit.jobs).toEqual([{ id: created.id, title: editedTitle, description: editedDescription,
      source_site: 'manual', ai_enriched_at: null }]);
    expect(afterEdit.tables.manual_job_mutation_receipts.rows).toBe(2);
    expect(afterEdit.tables.event_outbox.rows).toBe(2);
    await exportCurrent(editedTitle, editedDescription);
    await page.reload();
    await ready(editedTitle);
    await observe('reload-export', page.getByRole('button', { name: 'Export 1 results', exact: true }));
    await expect(draft).toHaveValue('');
    const saved = await page.evaluate(() => JSON.parse(sessionStorage.getItem('job-browser-applied-scope:v1')));
    expect(saved.retrieval_mode).toBe('lexical');
    expect(saved.scope.layers[0].text_expression).toBe(token);
    expect(saved.scope.layers[0].structured_filters.source_site).toBe('manual');
    await nav.getByRole('button', { name: 'Companies', exact: true }).click();
    await expect(main.getByRole('heading', { name: 'Companies', exact: true })).toBeVisible();
    await expect(main).toContainText(company);
    await nav.getByRole('button', { name: 'Job Browser', exact: true }).click();
    await ready(editedTitle);
    await exportCurrent(editedTitle, editedDescription);
    expect((await state()).tables).toEqual(afterEdit.tables);
    expect(commands.map(command => ({ method: command.method, path: command.path }))).toEqual([
      { method: 'POST', path: '/api/jobs/manual' }, { method: 'PATCH', path: `/api/jobs/manual/${created.id}` },
    ]);
    expect(commands.every(command => Boolean(command.key))).toBe(true);
    expect(commands[0].key).not.toBe(commands[1].key);
    expect(errors).toEqual([]); expect(failed).toEqual([]);
    expect(await main.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    if (captureFinal) await captureFinal();
    else await page.screenshot({ path: testInfo.outputPath('fresh-non-ai.png'), fullPage: true });
}
