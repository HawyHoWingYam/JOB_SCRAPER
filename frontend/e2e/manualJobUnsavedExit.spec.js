import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

for (const width of [1366, 760]) {
  test(`protects unsent Manual input and preserves actual save/read outcomes at ${width}px`, async ({ page }) => {
    test.skip(!process.env.VITE_PROXY_TARGET, 'Requires isolated manual_recovery_smoke_api.py');
    test.setTimeout(180_000);
    const api = process.env.VITE_PROXY_TARGET;
    const health = await page.request.get(`${api}/health`);
    expect((await health.json()).service).toBe('manual-recovery-smoke-api');
    if (process.env.LIVE_BROWSER_CANARY === '1') {
      await page.route(/^https?:\/\/[^/]+\/api\//, (route) => {
        const url = new URL(route.request().url());
        return route.continue({ url: `${api}${url.pathname}${url.search}` });
      });
    }
    await page.setViewportSize({ width, height: 900 });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const dialogs = [];
    let acceptDialog = false;
    page.on('dialog', async (dialog) => {
      dialogs.push({ type: dialog.type(), message: dialog.message() });
      if (acceptDialog) await dialog.accept();
      else await dialog.dismiss();
    });
    const exit = async (action, accept = false, type = 'confirm') => {
      const before = dialogs.length;
      acceptDialog = accept;
      const error = await action().then(() => null, (failure) => failure);
      if (error && type !== 'beforeunload') throw error;
      if (error) expect(error.message).toMatch(/ERR_ABORTED|Navigation.*cancel|Timeout.*exceeded/i);
      await expect.poll(() => dialogs.length).toBe(before + 1);
      expect(dialogs.at(-1).type).toBe(type);
      if (type === 'confirm') expect(dialogs.at(-1).message).toContain('Discard unsaved Job changes');
      acceptDialog = false;
    };
    const state = async (id = '00000000-0000-0000-0000-000000000000') => {
      const result = await page.request.get(`${api}/api/test/manual-recovery?job_id=${id}`);
      expect(result.ok()).toBeTruthy();
      return result.json();
    };
    const baseline = await state();
    const token = `Exit-${width}-${Date.now()}`;
    const title = `${token} 中文与 English Platform Engineer`;
    const company = `${token} Company`;
    const description = `${token} Build Python platforms. 中文说明与 English details. `.repeat(12);
    await page.goto('/#jobs?source_site=manual');
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Add Job' }).click();
    await page.getByLabel('Search Company').fill('未选择的公司');
    await exit(() => page.getByRole('button', { name: 'Dashboard', exact: true }).click());
    await expect(page.getByLabel('Search Company')).toHaveValue('未选择的公司');
    await page.getByLabel('Search Company').fill('');
    const cleanCount = dialogs.length;
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Add Job' }).click();
    expect(dialogs).toHaveLength(cleanCount);
    await page.getByLabel('Job Title').fill(title);
    await page.getByLabel('New Company', { exact: true }).check();
    await page.getByLabel('Company Name').fill(company);
    await page.getByLabel('Description', { exact: true }).fill(description);
    await page.getByText('Optional job details', { exact: true }).click();
    await page.getByLabel('Salary Min').fill('33000');
    await page.getByLabel('Job Location').fill('香港 Central');
    await exit(() => page.evaluate(() => window.history.back()));
    await expect(page).toHaveURL(/#add-job$/);
    await expect(page.getByLabel('Job Title')).toHaveValue(title);
    await exit(() => page.evaluate(() => { window.location.hash = 'jobs?source_site=manual'; }));
    await expect(page).toHaveURL(/#add-job$/);
    await exit(() => page.reload({ timeout: 3000 }), false, 'beforeunload');
    await expect(page.getByLabel('Description', { exact: true })).toHaveValue(description);
    await expect(page.getByLabel('Salary Min')).toHaveValue('33000');
    await expect(page.getByLabel('Job Location')).toHaveValue('香港 Central');
    expect((await state()).manual_jobs).toBe(baseline.manual_jobs);

    const saveCount = dialogs.length;
    const createResponse = page.waitForResponse((r) => r.url().endsWith('/api/jobs/manual') && r.request().method() === 'POST');
    await page.getByRole('main').getByRole('button', { name: 'Add Job', exact: true }).click();
    const created = await (await createResponse).json();
    expect(created.id).toBeTruthy();
    await expect(page.getByRole('status')).toContainText('was added successfully');
    expect(dialogs).toHaveLength(saveCount);
    await expect.poll(async () => (await state(created.id)).embedding_current, { timeout: 30_000 }).toBe(true);
    expect(await state(created.id)).toMatchObject({ manual_jobs: baseline.manual_jobs + 1, companies: baseline.companies + 1, created_events: 1, updated_events: 0 });

    await page.getByRole('link', { name: 'Browse jobs' }).click();
    const searchDraft = 'Unapplied draft survives editor Escape';
    await page.getByPlaceholder('Search Job Description...').fill(searchDraft);
    await page.getByRole('button', { name: `View ${title} at ${company}` }).click();
    const modal = page.getByRole('dialog');
    await modal.getByRole('button', { name: 'Edit Manual Job' }).click();
    const edited = `${title} updated`;
    const editedDescription = `${token} Operate Kubernetes clusters. 中文修改。 ${description}`;
    await modal.getByLabel('Job Title').fill(edited);
    await modal.getByLabel('Description', { exact: true }).fill(editedDescription);
    for (const label of ['Cancel', 'Close edit form', 'Close job details']) {
      await exit(() => modal.getByRole('button', { name: label, exact: true }).click());
      await expect(modal.getByLabel('Job Title')).toHaveValue(edited);
    }
    await modal.getByLabel('Description', { exact: true }).focus();
    await exit(() => page.keyboard.press('Escape'));
    await expect(modal.getByLabel('Description', { exact: true })).toBeFocused();
    await exit(() => page.locator('.modal-overlay').click({ position: { x: 3, y: 3 } }));
    await exit(() => page.evaluate(() => { window.location.hash = 'dashboard'; }));
    await expect(page).toHaveURL(/#jobs$/);
    await expect(modal.getByLabel('Job Title')).toHaveValue(edited);
    expect((await state(created.id)).updated_events).toBe(0);
    await modal.getByRole('button', { name: 'Save Job' }).focus();
    await page.keyboard.press('Tab');
    await expect(modal.getByRole('button', { name: 'Close job details' })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(modal.getByRole('button', { name: 'Save Job' })).toBeFocused();
    await modal.getByRole('button', { name: 'Save Job' }).scrollIntoViewIfNeeded();
    const rect = await modal.boundingBox();
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.width).toBeLessThanOrEqual(width);
    await page.screenshot({ path: `/tmp/manual-exit-${width}${process.env.LIVE_BROWSER_CANARY ? '-loaded' : ''}.png`, fullPage: true });
    const beforeUpdate = dialogs.length;
    await modal.getByRole('button', { name: 'Save Job' }).click();
    await expect(modal.getByRole('heading', { name: edited, exact: true })).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Edit Manual Job' })).toBeFocused();
    expect(dialogs).toHaveLength(beforeUpdate);
    await expect.poll(async () => (await state(created.id)).embedding_current, { timeout: 30_000 }).toBe(true);
    const updatedState = await state(created.id);
    expect(updatedState).toMatchObject({ manual_jobs: baseline.manual_jobs + 1, companies: baseline.companies + 1, created_events: 1, updated_events: 1 });
    expect(updatedState.receipts).toHaveLength(2);
    expect(updatedState.document_text).toContain('Operate Kubernetes clusters');
    await modal.getByRole('button', { name: 'Edit Manual Job' }).click();
    await modal.getByLabel('Job Title').fill('Discard this edit');
    await exit(() => modal.getByRole('button', { name: 'Cancel', exact: true }).click(), true);
    await expect(modal.getByRole('button', { name: 'Edit Manual Job' })).toBeFocused();
    await modal.getByRole('button', { name: 'Edit Manual Job' }).click();
    await expect(modal.getByLabel('Job Title')).toHaveValue(edited);
    await modal.getByLabel('Description', { exact: true }).fill('Discard this description');
    await exit(() => page.keyboard.press('Escape'), true);
    await expect(modal).toHaveCount(0);
    await expect(page.getByPlaceholder('Search Job Description...')).toHaveValue(searchDraft);
    await expect(page.getByRole('button', { name: `View ${edited} at ${company}` })).toBeFocused();
    expect((await state(created.id)).updated_events).toBe(1);

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /^Export \d+ results$/ }).click();
    const csv = await readFile(await (await download).path(), 'utf8');
    expect(csv).toContain(edited);
    expect(csv).toContain('Operate Kubernetes clusters');
    for (const retrieval_mode of ['semantic', 'hybrid']) {
      const result = await page.request.post(`${api}/api/jobs/search`, { data: {
        scope: { layers: [{ client_id: 'manual', text_expression: 'Kubernetes', structured_filters: { source_site: 'manual' } }] },
        retrieval_mode, include_facets: false,
      } });
      expect(result.ok()).toBeTruthy();
      expect((await result.json()).jobs.map((job) => job.id)).toContain(created.id);
    }
    const reloadCount = dialogs.length;
    await page.reload();
    await expect(page.getByRole('button', { name: `View ${edited} at ${company}` })).toBeVisible();
    expect(dialogs).toHaveLength(reloadCount);
    // Real Back moves the history index. Accept it exactly once; Forward mounts
    // a fresh form without resurrecting the deliberately discarded draft.
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Add Job' }).click();
    await page.getByLabel('Job Title').fill('Deliberately discarded on Back');
    await exit(() => page.goBack({ timeout: 5000, waitUntil: 'commit' }), true);
    await expect(page).toHaveURL(/#jobs$/);
    await expect(page.getByRole('button', { name: `View ${edited} at ${company}` })).toBeVisible();
    const forwardCount = dialogs.length;
    await page.goForward({ timeout: 5000, waitUntil: 'commit' });
    await expect(page).toHaveURL(/#add-job$/);
    await expect(page.getByLabel('Job Title')).toHaveValue('');
    expect(dialogs).toHaveLength(forwardCount);
    expect((await state(created.id)).updated_events).toBe(1);
    expect(errors).toEqual([]);
  });
}
