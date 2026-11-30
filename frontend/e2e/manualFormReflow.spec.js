import { expect, test } from '@playwright/test';
import { forwardCanaryApi } from './liveCanaryRoutes';
import { expectFormFits } from './manualFormGeometry';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'wait' }); });


const controlledReads = async route => {
  const path = new URL(route.request().url()).pathname;
  if (path === '/api/jobs/filters') return route.fulfill({ json: { employment_types: [
    { code: 'full_time', label: 'Full time' }, { code: 'permanent', label: 'Permanent' },
  ] } });
  if (path === '/api/companies') return route.fulfill({ json: { items: [
    { id: 'reflow-company', name: `Company 中文 ${'LongCompany'.repeat(10)}`, location: '香港 / Central' },
  ] } });
  return route.fulfill({ status: 503, json: { detail: 'Controlled read unavailable' } });
};

test('Manual create fields, modes and long Company suggestions fit after text and viewport changes', async ({ page }) => {
  const commands = [];
  await page.route(/^https?:\/\/[^/]+\/api\//, route => {
    if (route.request().method() !== 'GET') commands.push(route.request().url());
    return controlledReads(route);
  });
  await page.goto('/#add-job');
  const form = page.locator('.add-job-form');
  await page.getByLabel('Job Title', { exact: false }).fill('Retained 中文 layout draft');
  await page.getByText('Optional job details', { exact: true }).click();
  await page.getByLabel('Salary Min', { exact: true }).fill('0');
  await page.getByLabel('Salary Max', { exact: true }).fill('50000');
  await page.getByLabel('Posted Date', { exact: true }).fill('2026-10-08');
  await page.getByLabel('Exp. Min (years)', { exact: true }).fill('0');
  await page.getByLabel('Employment Types', { exact: true }).selectOption(['full_time', 'permanent']);
  for (const width of [1366, 760, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const fontSize of ['100%', '200%']) {
      await page.evaluate(value => { document.documentElement.style.fontSize = value; }, fontSize);
      expect(await page.getByLabel('Job Title', { exact: false }).evaluate(element => getComputedStyle(element).fontSize)).toBe(fontSize === '100%' ? '14px' : '28px');
      await expectFormFits(page, form, page.getByRole('main'));
      await page.getByLabel('New Company', { exact: true }).check();
      await page.getByLabel('Company Name', { exact: false }).fill(`New 中文 ${'Company'.repeat(20)}`);
      await page.getByLabel('Website', { exact: true }).fill(`https://example.test/${'path'.repeat(30)}`);
      await expectFormFits(page, form, page.getByRole('main'));
      await page.getByLabel('Existing Company', { exact: true }).check();
      await page.getByLabel('Search Company', { exact: true }).fill('Long Company');
      const suggestions = page.getByRole('listbox', { name: 'Company suggestions' });
      await expect(suggestions).toBeVisible();
      await suggestions.getByRole('button').focus();
      const bounds = await suggestions.boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      expect(await suggestions.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
      await page.getByLabel('Search Company', { exact: true }).press('ArrowDown');
      await page.getByLabel('Search Company', { exact: true }).press('Enter');
      await expectFormFits(page, form, page.getByRole('main'));
      await expect(page.getByLabel('Job Title', { exact: false })).toHaveValue('Retained 中文 layout draft');
      await expect(page.getByLabel('Salary Min', { exact: true })).toHaveValue('0');
      await expect(page.getByLabel('Posted Date', { exact: true })).toHaveValue('2026-10-08');
      await page.locator('.add-job-company-mode').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `/tmp/manual-reflow-create-${width}-${fontSize.slice(0, -1)}${process.env.LIVE_BROWSER_CANARY ? '-loaded' : ''}.png` });
    }
  }
  expect(commands).toEqual([]);
});

test('Manual validation, duplicate review and unconfirmed recovery controls reflow without resubmission', async ({ page }) => {
  let attempts = 0;
  const payloads = [];
  const keys = [];
  await page.route(/^https?:\/\/[^/]+\/api\//, route => {
    if (new URL(route.request().url()).pathname !== '/api/jobs/manual') return controlledReads(route);
    attempts += 1;
    payloads.push(route.request().postDataJSON());
    keys.push(route.request().headers()['idempotency-key']);
    if (attempts === 1) return route.fulfill({ status: 409, json: { detail: {
      code: 'duplicate_candidates', message: 'Possible duplicate', confirmation: 'reflow-approved',
      company_candidates: [{ id: 'existing', name: `中文 ${'UnbrokenCompany'.repeat(12)}` }],
    } } });
    return route.fulfill({ status: 503, json: { detail: `Controlled unavailable ${'longRecoveryReason'.repeat(15)}` } });
  });
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto('/#add-job');
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await page.getByLabel('Job Title', { exact: false }).fill('Retain rejected/recovery fields');
  await page.getByLabel('New Company', { exact: true }).check();
  await page.getByLabel('Company Name', { exact: false }).fill('Reflow Company');
  await page.getByText('Optional job details', { exact: true }).click();
  await page.getByLabel('Salary Min', { exact: true }).fill('60000');
  await page.getByLabel('Salary Max', { exact: true }).fill('50000');
  const form = page.locator('.add-job-form');
  const submit = form.getByRole('button', { name: 'Add Job', exact: true });
  await submit.click();
  await expect(page.getByRole('alert')).toContainText('Salary minimum cannot exceed salary maximum');
  expect(attempts).toBe(0);
  await expectFormFits(page, form, page.getByRole('main'));
  await page.getByLabel('Salary Min', { exact: true }).fill('0');
  await submit.click();
  await expect(page.getByRole('alert')).toContainText('Possible duplicate found');
  await expectFormFits(page, form, page.getByRole('main'));
  await form.getByRole('button', { name: 'Add anyway', exact: true }).click();
  await expect(form.getByRole('button', { name: 'Retry previous save', exact: true })).toBeEnabled();
  await expectFormFits(page, form, page.getByRole('main'));
  await page.reload();
  await page.getByLabel('Job Title', { exact: false }).waitFor();
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  expect(attempts).toBe(2);
  await expect(page.getByLabel('Job Title', { exact: false })).toHaveValue('Retain rejected/recovery fields');
  await expectFormFits(page, form, page.getByRole('main'));
  await form.getByRole('button', { name: 'Retry previous save', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Controlled unavailable');
  expect(payloads[2]).toEqual(payloads[1]);
  expect(keys[2]).toBe(keys[1]);
  expect(payloads[2].duplicate_confirmation).toBe('reflow-approved');
  await expectFormFits(page, form, page.getByRole('main'));
});

test('actual saved Manual edit fits enlarged narrow dialog and preserves reads and refused exits', async ({ page }) => {
  test.skip(!process.env.VITE_PROXY_TARGET, 'Requires guarded owned evidence API');
  const api = process.env.VITE_PROXY_TARGET;
  expect((await page.request.post(`${api}/api/test/evidence-reset`)).ok()).toBeTruthy();
  await forwardCanaryApi(page, api);
  const state = async () => (await (await page.request.get(`${api}/api/test/evidence-state`)).json()).snapshot;
  await page.goto('/#jobs?source_site=manual');
  await page.getByRole('button', { name: 'View Evidence Manual Job at Manual Evidence Company', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Edit Manual Job', exact: true }).click();
  await page.setViewportSize({ width: 320, height: 900 });
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await dialog.getByText('Optional job details', { exact: true }).click();
  const before = await state();
  const form = dialog.locator('.add-job-form');
  await expectFormFits(page, form, dialog.locator('.modal-content'));
  await dialog.getByLabel('Job Title', { exact: false }).fill('Retained narrow edit 中文');
  let prompts = 0;
  page.on('dialog', async prompt => { prompts += 1; await prompt.dismiss(); });
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(prompts).toBe(1);
  await expect(dialog.getByLabel('Job Title', { exact: false })).toHaveValue('Retained narrow edit 中文');
  await expectFormFits(page, form, dialog.locator('.modal-content'));
  await dialog.getByRole('button', { name: 'Save Job', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Close job details', exact: true })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Save Job', exact: true })).toBeFocused();
  await page.screenshot({ path: `/tmp/manual-reflow-edit${process.env.LIVE_BROWSER_CANARY ? '-loaded' : ''}.png` });
  expect(await state()).toEqual(before);
});
