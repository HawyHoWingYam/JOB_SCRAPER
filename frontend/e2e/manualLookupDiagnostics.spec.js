import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { test } from './routeLifecycle.js';
import { expectFormFits } from './manualFormGeometry.js';

const fixture = JSON.parse(await readFile(new URL('../src/fixtures/job_intelligence_product_surfaces.json', import.meta.url), 'utf8'));
const layouts = [[1366, 1], [1366, 2], [760, 1], [760, 2], [320, 1], [320, 2]];

for (const mode of ['create', 'edit']) {
  for (const [width, scale] of layouts) {
    test(`Manual ${mode} lookup diagnostics and recovery at ${width}px ${scale * 100}%`, async ({ page, routes }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(size => {
        window.manualDiagnosticCopies = [];
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
          writeText: async value => { window.manualDiagnosticCopies.push(value); },
        } });
        document.addEventListener('DOMContentLoaded', () => {
          document.documentElement.style.fontSize = `${size * 100}%`;
        }, { once: true });
      }, scale);
      if (width === 320 && scale === 2) await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: 'active' });
      const errors = [], calls = [], commands = [];
      page.on('pageerror', error => errors.push(error.message));
      const id = owner => `req-manual-${owner}-${'correlation'.repeat(12)}-${mode}-${width}-${scale}`;
      let filterCalls = 0, filterRevision = 1, releaseFilter;
      let companyFailure = true, emptyCompanies = false, companyGate = null, releaseCompany;
      let filterGate = new Promise(resolve => { releaseFilter = resolve; });
      let job = { ...fixture.job_detail, title: 'Manual diagnostic role',
        origin: 'manual_entry', manual_editable: true,
        source_classification_paths: [], source_employment_labels: [],
        salary_min: 0, salary_max: 40000, salary_currency: 'HKD' };
      await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
        const request = route.request(), url = new URL(request.url()), path = url.pathname;
        calls.push({ path, query: url.search, method: request.method() });
        if (path.startsWith('/api/jobs/manual') && ['POST', 'PATCH'].includes(request.method())) {
          const body = request.postDataJSON();
          commands.push({ path, method: request.method(), body, key: request.headers()['idempotency-key'] });
          job = { ...job, ...body, company_id: body.company.company_id,
            company_name: 'Recovered Company', employment_types: fixture.job_filters.employment_types };
          await route.fulfill({ json: job });
        } else if (path === '/api/jobs/filters' && url.searchParams.get('include_source_classifications') === 'false') {
          filterCalls += 1;
          if (filterRevision <= 2) {
            await route.fulfill({ status: 503, headers: { 'x-request-id': id(`employment-${filterRevision}`) },
              json: { detail: 'Employment lookup unavailable' } });
          } else {
            await filterGate;
            await route.fulfill({ json: filterRevision === 3 ? { employment_types: [null] } : fixture.job_filters });
          }
        } else if (path === '/api/companies') {
          const fail = companyFailure, empty = emptyCompanies, gate = companyGate;
          expect(url.searchParams.get('status')).toBe('all');
          expect(url.searchParams.get('page')).toBe('1');
          expect(url.searchParams.get('page_size')).toBe('10');
          if (gate) await gate;
          if (fail) await route.fulfill({ status: 503,
            headers: { 'x-request-id': id(`company-${url.searchParams.get('q')}`) },
            json: { detail: 'Company lookup unavailable' } });
          else await route.fulfill({ json: { items: empty ? [] : [{ id: job.company_id, name: 'Recovered Company', location: '香港' }] } });
        } else if (path === '/api/jobs/search') {
          await route.fulfill({ json: { ...fixture.job_search, jobs: [job], total: 1 } });
        } else if (path === '/api/jobs/search/facets' || path === '/api/jobs/filters') {
          await route.fulfill({ json: fixture.job_filters });
        } else if (path.endsWith('/similar')) {
          await route.fulfill({ json: { result_source: 'similarity', recommendations: [] } });
        } else if (path === `/api/jobs/${job.id}`) {
          await route.fulfill({ json: job });
        } else if (path === '/api/capabilities') {
          await route.fulfill({ json: { retrieval: { lexical: { available: true } } } });
        } else {
          throw new Error(`Unexpected controlled API request: ${request.method()} ${path}`);
        }
      });
      const owner = mode === 'edit' ? page.getByRole('dialog') : page.getByRole('main');
      const form = owner.locator('.add-job-form');
      const title = `Retained ${mode} 中文 draft`;
      const browserDraft = 'Unapplied Browser context';
      const copyExact = async (alert, diagnostic) => {
        await expect(alert.locator('code')).toHaveText(diagnostic);
        const copy = alert.getByRole('button', { name: 'Copy diagnostic ID' });
        await copy.scrollIntoViewIfNeeded();
        const geometry = await alert.evaluate(element => {
          const code = element.querySelector('code'), target = element.querySelector('.request-diagnostic-copy');
          const box = element.getBoundingClientRect(), button = target.getBoundingClientRect();
          const range = document.createRange(); range.selectNodeContents(code);
          return { width: button.width, height: button.height, userSelect: getComputedStyle(code).userSelect,
            clipped: [...range.getClientRects(), button].filter(rect => rect.width && (
              rect.left < box.left - 1 || rect.right > box.right + 1)).length };
        });
        expect(geometry.width).toBeGreaterThanOrEqual(44);
        expect(geometry.height).toBeGreaterThanOrEqual(44);
        expect(geometry.userSelect).toBe('all'); expect(geometry.clipped).toBe(0);
        const count = calls.length;
        await copy.focus(); await page.keyboard.press('Enter');
        await expect(alert.getByText('Copied', { exact: true })).toBeVisible();
        expect(await page.evaluate(() => window.manualDiagnosticCopies.at(-1))).toBe(diagnostic);
        expect(calls).toHaveLength(count);
      };
      try {
        await page.goto(mode === 'edit' ? '/#jobs' : '/#add-job');
        if (mode === 'edit') {
          await page.getByPlaceholder('Search Job Description...').fill(browserDraft);
          await page.getByRole('button', { name: 'View Manual diagnostic role at Fixture Company', exact: true }).click();
          await owner.getByRole('button', { name: 'Edit Manual Job', exact: true }).click();
        }
        await form.getByText('Optional job details', { exact: true }).click();
        await form.getByLabel('Job Title', { exact: false }).fill(title);
        await form.getByLabel('Description', { exact: true }).fill('Retained description 中文');
        await form.getByLabel('Salary Min', { exact: true }).fill('0');
        await form.getByLabel('Salary Max', { exact: true }).fill('40000');
        await form.getByLabel('Posted Date', { exact: true }).fill('2026-10-09');
        const employment = form.getByRole('alert', { name: 'Employment types read error' });
        const company = form.getByRole('alert', { name: 'Company search read error' });
        const search = form.getByRole('combobox', { name: 'Search Company' });
        await search.fill('First');
        await expect(company).toContainText(id('company-First'));
        await expect(employment).toContainText(id('employment-1'));
        const initialFilterCalls = filterCalls;
        await expect(search).toHaveAttribute('aria-describedby', await company.getAttribute('id'));
        await copyExact(company, id('company-First'));
        await copyExact(employment, id('employment-1'));
        await expectFormFits(page, form, mode === 'edit' ? owner.locator('.modal-content') : owner);
        await company.scrollIntoViewIfNeeded();
        await page.screenshot({ path: testInfo.outputPath('company-diagnostic.png') });

        filterRevision = 2;
        await employment.getByRole('button', { name: 'Retry employment types' }).click();
        await expect(employment.locator('code')).toHaveText(id('employment-2'));
        expect(filterCalls).toBe(initialFilterCalls + 1);
        await expect(employment.getByText('Copied', { exact: true })).toHaveCount(0);
        await expect(company).toContainText(id('company-First'));
        await copyExact(employment, id('employment-2'));
        await employment.scrollIntoViewIfNeeded();
        await page.screenshot({ path: testInfo.outputPath('employment-diagnostic.png') });
        filterRevision = 3;
        await employment.getByRole('button', { name: 'Retry employment types' }).focus();
        await page.keyboard.press('Enter');
        await expect(employment.getByRole('button', { name: 'Retry employment types' })).toBeDisabled();
        await expect(form.getByLabel('Employment Types', { exact: true })).toHaveAttribute('aria-busy', 'true');
        await expect.poll(() => filterCalls).toBe(initialFilterCalls + 2);
        expect(commands).toEqual([]);
        releaseFilter();
        await expect(employment).toContainText('Employment types response is unavailable. Retry the lookup.');
        await expect(employment.locator('code')).toHaveCount(0);
        await expect(form.getByLabel('Employment Types', { exact: true })).toHaveAttribute('aria-describedby', await employment.getAttribute('id'));
        await expect(form.getByRole('status', { name: 'Employment types options' })).toHaveCount(0);
        await expect(company).toContainText(id('company-First'));
        await form.getByLabel('Job Title', { exact: false }).fill(' ');
        await form.getByRole('button', { name: mode === 'edit' ? 'Save Job' : 'Add Job', exact: true }).focus();
        await page.keyboard.press('Enter');
        const localTitleError = form.getByRole('alert').filter({ hasText: 'Job title is required.' });
        await expect(localTitleError).toBeVisible();
        filterRevision = 4;
        filterGate = new Promise(resolve => { releaseFilter = resolve; });
        await employment.getByRole('button', { name: 'Retry employment types' }).focus();
        await page.keyboard.press('Enter');
        await expect(employment.getByRole('button', { name: 'Retry employment types' })).toBeDisabled();
        await expect.poll(() => filterCalls).toBe(initialFilterCalls + 3);
        await expect(employment).toContainText('Employment types response is unavailable. Retry the lookup.');
        await expect(localTitleError).toBeVisible(); expect(commands).toEqual([]);
        await employment.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await page.screenshot({ path: testInfo.outputPath('malformed-employment-catalog.png') });
        releaseFilter();
        await expect(employment).toHaveCount(0);
        await expect(form.getByLabel('Employment Types', { exact: true })).not.toHaveAttribute('aria-describedby');
        await expect(company).toContainText(id('company-First'));
        await expect(localTitleError).toBeVisible();
        await form.getByLabel('Job Title', { exact: false }).fill(title);
        await expect(localTitleError).toHaveCount(0);
        await form.getByLabel('Employment Types', { exact: true }).selectOption(['full_time']);

        await search.fill('Next');
        await expect(company.locator('code')).toHaveText(id('company-Next'));
        await expect(company.getByText('Copied', { exact: true })).toHaveCount(0);
        await copyExact(company, id('company-Next'));
        companyFailure = false;
        emptyCompanies = true;
        companyGate = new Promise(resolve => { releaseCompany = resolve; });
        const retryCompany = company.getByRole('button', { name: 'Retry company search', exact: true });
        const companyReads = calls.filter(call => call.path === '/api/companies').length;
        await retryCompany.focus(); await page.keyboard.press('Enter');
        await expect(retryCompany).toHaveAttribute('aria-disabled', 'true');
        await expect(retryCompany).toBeFocused();
        await expect(company.locator('code')).toHaveText(id('company-Next'));
        await expect(company.getByText('Copied', { exact: true })).toBeVisible();
        await page.keyboard.press('Enter');
        await expect.poll(() => calls.filter(call => call.path === '/api/companies').length).toBe(companyReads + 1);
        expect(new URLSearchParams(calls.filter(call => call.path === '/api/companies').at(-1).query).get('q')).toBe('Next');
        expect(commands).toEqual([]);
        if (mode === 'edit') {
          await page.keyboard.press('Tab');
          await expect(form.getByLabel('Description', { exact: true })).toBeFocused();
        }
        companyGate = null; releaseCompany();
        const emptyResult = form.getByRole('status', { name: 'Company search results', exact: true });
        await expect(emptyResult).toContainText('No company suggestions found for “Next”');
        await expect(emptyResult).toContainText('Try another name or choose New Company');
        await expect(search).toHaveValue('Next');
        if (mode === 'edit') await expect(form.getByLabel('Description', { exact: true })).toBeFocused();
        else await expect(search).toBeFocused();
        await expect(search).toHaveAttribute('aria-describedby', await emptyResult.getAttribute('id'));
        await emptyResult.scrollIntoViewIfNeeded();
        await page.screenshot({ path: testInfo.outputPath('empty-company-result.png') });
        const save = form.getByRole('button', { name: mode === 'edit' ? 'Save Job' : 'Add Job', exact: true });
        const titleInput = form.getByLabel('Job Title', { exact: false });
        const description = form.getByLabel('Description', { exact: true });
        const optional = form.locator('.add-job-optional-details');
        const submitInvalid = async (field, message, other = null) => {
          await save.focus(); await page.keyboard.press('Enter');
          const error = form.getByRole('alert').filter({ hasText: message });
          await expect(error).toHaveText(message);
          await expect(field).toHaveAttribute('aria-invalid', 'true');
          const errorId = await error.getAttribute('id');
          expect((await field.getAttribute('aria-describedby')).split(' ')).toContain(errorId);
          await expect(field).toBeFocused();
          await expect(field).toBeInViewport({ ratio: 1 });
          if (other) {
            await expect(optional).toHaveAttribute('open', '');
            await expect(other).toHaveAttribute('aria-invalid', 'true');
            await expect(other).toHaveAttribute('aria-describedby', errorId);
          }
          expect(commands).toEqual([]);
          expect(await page.evaluate(() => Object.keys(sessionStorage).filter(key => key.startsWith('manual-job-save')))).toEqual([]);
          return error;
        };
        await titleInput.fill(' ');
        const titleError = await submitInvalid(titleInput, 'Job title is required.');
        await description.fill('Retained description 中文 · validation correction');
        await expect(titleError).toBeVisible(); await expect(description).toBeFocused();
        await submitInvalid(titleInput, 'Job title is required.');
        await titleInput.fill(title);
        await expect(titleError).toHaveCount(0); await expect(titleInput).not.toHaveAttribute('aria-invalid');

        const companyError = await submitInvalid(search, 'Company is required.');
        const descriptions = (await search.getAttribute('aria-describedby')).split(' ');
        expect(descriptions).toContain(await companyError.getAttribute('id'));
        expect(descriptions).toContain(await emptyResult.getAttribute('id'));
        await form.getByLabel('New Company', { exact: true }).check();
        await expect(companyError).toHaveCount(0);
        const companyName = form.getByLabel('Company Name', { exact: false });
        await companyName.fill(' ');
        const newCompanyError = await submitInvalid(companyName, 'Company is required.');
        await companyName.fill('Retained temporary Company');
        await expect(newCompanyError).toHaveCount(0); await expect(companyName).not.toHaveAttribute('aria-invalid');
        await form.getByLabel('Existing Company', { exact: true }).check();

        emptyCompanies = false;
        await search.fill('Recovered');
        await expect(company).toHaveCount(0);
        await expect(emptyResult).toHaveCount(0);
        await expect(search).not.toHaveAttribute('aria-describedby');
        await expect(form.getByRole('option', { name: /Recovered Company/ })).toBeVisible();
        const selectionError = await submitInvalid(search, 'Company is required.');
        await search.press('ArrowDown'); await search.press('Enter');
        await expect(form.getByText('Selected: Recovered Company', { exact: true })).toBeVisible();
        await expect(selectionError).toHaveCount(0); await expect(search).not.toHaveAttribute('aria-invalid');

        const salaryMin = form.getByLabel('Salary Min', { exact: true });
        const salaryMax = form.getByLabel('Salary Max', { exact: true });
        const experienceMin = form.getByLabel('Exp. Min (years)', { exact: true });
        const experienceMax = form.getByLabel('Exp. Max (years)', { exact: true });
        await salaryMin.fill('50000');
        await experienceMin.fill('5'); await experienceMax.fill('3');
        await optional.getByText('Optional job details', { exact: true }).click();
        const salaryError = await submitInvalid(salaryMin, 'Salary minimum cannot exceed salary maximum.', salaryMax);
        await expectFormFits(page, form, mode === 'edit' ? owner.locator('.modal-content') : owner);
        await salaryError.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await page.screenshot({ path: testInfo.outputPath('salary-validation.png') });
        await submitInvalid(salaryMin, 'Salary minimum cannot exceed salary maximum.', salaryMax);
        await salaryMin.fill('0');
        await expect(salaryError).toHaveCount(0); await expect(salaryMax).not.toHaveAttribute('aria-describedby');
        await optional.getByText('Optional job details', { exact: true }).click();
        const experienceError = await submitInvalid(experienceMin, 'Experience minimum cannot exceed experience maximum.', experienceMax);
        await experienceError.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await page.screenshot({ path: testInfo.outputPath('experience-validation.png') });
        await experienceMin.fill('1');
        await expect(experienceError).toHaveCount(0); await expect(experienceMax).not.toHaveAttribute('aria-describedby');
        await expect(form.getByLabel('Job Title', { exact: false })).toHaveValue(title);
        await expect(form.getByLabel('Description', { exact: true })).toHaveValue('Retained description 中文 · validation correction');
        await expect(form.getByLabel('Salary Min', { exact: true })).toHaveValue('0');
        await expect(form.getByLabel('Posted Date', { exact: true })).toHaveValue('2026-10-09');
        expect(commands).toEqual([]);
        expect(filterCalls).toBe(initialFilterCalls + 3);
        await save.focus(); await page.keyboard.press('Enter');
        if (mode === 'edit') {
          await expect(owner.getByRole('heading', { name: title, exact: true })).toBeVisible();
          await owner.getByRole('button', { name: 'Close job details', exact: true }).click();
          await expect(page.getByRole('button', { name: `View ${title} at Recovered Company`, exact: true })).toBeFocused();
          await expect(page.getByPlaceholder('Search Job Description...')).toHaveValue(browserDraft);
        } else await expect(page.getByRole('status').filter({ hasText: 'was added successfully' })).toContainText(title);
        expect(commands).toHaveLength(1);
        expect(commands[0]).toMatchObject({ method: mode === 'edit' ? 'PATCH' : 'POST',
          body: { title, description: 'Retained description 中文 · validation correction', salary_min: 0, salary_max: 40000,
            posted_date: '2026-10-09', company: { mode: 'existing', company_id: job.company_id },
            experience_min_years: 1, experience_max_years: 3,
            employment_type_codes: ['full_time'] } });
        expect(commands[0].key).toBeTruthy();
        expect(errors).toEqual([]);
        console.info(JSON.stringify({ mode, width, scale, filterCalls, saves: commands.length, pageErrors: errors.length }));
      } finally { releaseFilter(); releaseCompany?.(); }
    });
  }
}
