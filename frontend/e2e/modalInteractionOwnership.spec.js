import { expect, test } from '@playwright/test';
import { forwardCanaryApi } from './liveCanaryRoutes';
import { interceptScheduler } from './scheduler/fixtures';

const focusRemainsInside = dialog => dialog.evaluate(element => element.contains(document.activeElement));
// Playwright role selectors inspect DOM semantics, including native-inert nodes.
// Inspect Chromium's actual accessibility tree for native modal exclusion.
const expectBackgroundExcluded = async page => {
  const session = await page.context().newCDPSession(page);
  try {
    const { root } = await session.send('DOM.getDocument');
    const { nodeId } = await session.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'nav' });
    const { nodes } = await session.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
    expect(nodes).toHaveLength(1);
    expect(nodes[0].ignored).toBe(true);
    expect(nodes[0].ignoredReasons.map(reason => reason.name)).toContain('activeModalDialog');
    const tree = await session.send('Accessibility.getFullAXTree');
    expect(tree.nodes.filter(node => !node.ignored && node.role?.value === 'navigation' && node.name?.value === 'Main navigation')).toHaveLength(0);
    expect(tree.nodes.filter(node => !node.ignored && node.role?.value === 'dialog')).toHaveLength(1);
  } finally { await session.detach(); }
};
const expectBackgroundRestored = async page => {
  const session = await page.context().newCDPSession(page);
  try {
    const { nodes } = await session.send('Accessibility.getFullAXTree');
    expect(nodes.filter(node => !node.ignored && node.role?.value === 'navigation' && node.name?.value === 'Main navigation')).toHaveLength(1);
    expect(nodes.filter(node => !node.ignored && node.role?.value === 'dialog')).toHaveLength(0);
  } finally { await session.detach(); }
};
const checkContentBounds = async (page, dialog, selector) => {
  const bounds = await dialog.locator(selector).boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize().width);
  expect(await dialog.locator(selector).evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
};

for (const width of [1366, 760]) {
  test(`actual Job and Company modals own keyboard, background and saved reads at ${width}px`, async ({ page }) => {
    test.skip(!process.env.VITE_PROXY_TARGET, 'Requires owned evidence API with Company routes');
    const api = process.env.VITE_PROXY_TARGET;
    const state = async () => (await (await page.request.get(`${api}/api/test/evidence-state`)).json());
    expect((await page.request.post(`${api}/api/test/evidence-reset`)).ok()).toBeTruthy();
    await forwardCanaryApi(page, api);
    const errors = [];
    const requests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith('/api/')) requests.push({ method: request.method(), path });
    });
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/#jobs');
    const draft = 'Unapplied search remains unchanged by modal keys';
    const search = page.getByPlaceholder('Search Job Description...');
    await search.fill(draft);
    const opener = page.getByRole('button', { name: 'View Evidence Candidate Role at Evidence Company', exact: true });
    await expect(opener).toBeVisible();
    const before = await state();
    await opener.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    const close = dialog.getByRole('button', { name: 'Close job details' });
    await expect(close).toBeFocused();
    await expect(dialog.getByRole('heading', { name: 'Evidence Candidate Role', exact: true })).toBeVisible();
    await search.evaluate(element => element.focus());
    expect(await focusRemainsInside(dialog)).toBe(true);
    await expectBackgroundExcluded(page);
    const last = dialog.locator('button:enabled, a[href], input:enabled, select:enabled, textarea:enabled').last();
    await close.focus();
    await page.keyboard.press('Shift+Tab');
    await expect(last).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(close).toBeFocused();
    await dialog.getByRole('button', { name: 'Job Description', exact: true }).click();
    await expect(dialog.getByRole('region', { name: 'Job Description', exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    expect(await focusRemainsInside(dialog)).toBe(true);
    await dialog.evaluate(element => element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true })));
    await expect(dialog).toBeVisible();
    await page.setViewportSize({ width: 320, height: 780 });
    await checkContentBounds(page, dialog, '.modal-content');
    await page.screenshot({ path: `/tmp/modal-job-${width}-320.png`, fullPage: true });
    await page.setViewportSize({ width, height: 900 });
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    await expect(search).toHaveValue(draft);
    expect((await state()).snapshot).toEqual(before.snapshot);

    await page.goto('/#companies');
    await page.getByLabel('Status', { exact: true }).selectOption('all');
    const companyOpener = page.getByRole('button', { name: 'Open details for Evidence Company', exact: true });
    await expect(companyOpener).toBeVisible();
    const companySearch = page.getByRole('textbox', { name: 'Search companies' });
    await companySearch.fill('Unapplied Company draft');
    const companyBefore = await state();
    await companyOpener.focus();
    await page.keyboard.press('Enter');
    const companyDialog = page.getByRole('dialog');
    const companyClose = companyDialog.getByRole('button', { name: 'Close company details' });
    await expect(companyClose).toBeFocused();
    await expect(companyDialog).toContainText('Saved generated Company description.');
    await expect(companyDialog).toContainText('中文與 English saved Company details.');
    await companySearch.evaluate(element => element.focus());
    expect(await focusRemainsInside(companyDialog)).toBe(true);
    await expectBackgroundExcluded(page);
    await page.keyboard.press('Tab');
    await expect(companyClose).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(companyClose).toBeFocused();
    await page.setViewportSize({ width: 320, height: 780 });
    await checkContentBounds(page, companyDialog, '.modal-content');
    await companyDialog.locator('.modal-content').evaluate(element => { element.scrollTop = element.scrollHeight; });
    await page.keyboard.press('Tab');
    await expect(companyClose).toBeVisible();
    const closeBounds = await companyClose.boundingBox();
    expect(closeBounds.y).toBeGreaterThanOrEqual(0);
    expect(closeBounds.y + closeBounds.height).toBeLessThanOrEqual(page.viewportSize().height);
    await page.screenshot({ path: `/tmp/modal-company-${width}-320.png`, fullPage: true });
    await page.setViewportSize({ width, height: 900 });
    await page.keyboard.press('Escape');
    await expect(companyDialog).toHaveCount(0);
    await expect(companyOpener).toBeFocused();
    await expect(companySearch).toHaveValue('Unapplied Company draft');
    expect((await state()).snapshot).toEqual(companyBefore.snapshot);
    await companyOpener.click();
    await page.locator('.modal-overlay').click({ position: { x: 3, y: 3 } });
    await expect(companyOpener).toBeFocused();
    await companyOpener.click();
    await page.evaluate(() => { window.location.hash = 'jobs'; });
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Main navigation' })).toHaveCount(1);
    const nextOpener = page.getByRole('button', { name: 'View Evidence Candidate Role at Evidence Company', exact: true });
    await expect(nextOpener).toBeVisible();
    await nextOpener.focus();
    await expect(nextOpener).toBeFocused();
    await expectBackgroundRestored(page);
    expect((await state()).snapshot).toEqual(companyBefore.snapshot);
    expect(requests.filter(request => request.method !== 'GET' && !['/api/jobs/search', '/api/jobs/search/facets'].includes(request.path))).toEqual([]);
    expect(errors).toEqual([]);
  });

  test(`controlled pending confirmation retains focus, error and explicit retry at ${width}px`, async ({ page }) => {
    await interceptScheduler(page);
    let release;
    const commands = [];
    await page.route('**/api/automations/automation-1/archive', async route => {
      commands.push({ method: route.request().method(), path: new URL(route.request().url()).pathname });
      if (commands.length === 1) await new Promise(resolve => { release = resolve; });
      await route.fulfill({ status: 503, json: { detail: 'Controlled archive failure; existing runs remain.' } });
    });
    await page.setViewportSize({ width, height: 900 });
    try {
      await page.goto('/#scheduler');
      const opener = page.getByRole('button', { name: 'Archive', exact: true });
      await opener.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
      await dialog.getByRole('button', { name: 'Archive Automation', exact: true }).click();
      await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled();
      await expect.poll(() => commands.length).toBe(1);
      for (const key of ['Tab', 'Shift+Tab', 'Escape']) {
        await page.keyboard.press(key);
        expect(await focusRemainsInside(dialog)).toBe(true);
        await expect(dialog).toBeVisible();
      }
      await page.locator('.board-source-tabs button').first().evaluate(element => element.focus());
      expect(await focusRemainsInside(dialog)).toBe(true);
      await expectBackgroundExcluded(page);
      await page.setViewportSize({ width: 320, height: 780 });
      await checkContentBounds(page, dialog, '.control-dialog');
      await page.screenshot({ path: `/tmp/modal-confirmation-${width}-320.png`, fullPage: true });
      release();
      await expect(dialog.getByRole('alert')).toContainText('Controlled archive failure');
      await page.setViewportSize({ width, height: 900 });
      await dialog.getByRole('button', { name: 'Archive Automation', exact: true }).click();
      await expect(dialog.getByRole('alert')).toContainText('Controlled archive failure');
      await expect.poll(() => commands.length).toBe(2);
      await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeEnabled();
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(opener).toBeFocused();
      await expect(page.getByRole('heading', { name: 'Morning listings' })).toBeVisible();
      expect(commands).toEqual(Array.from({ length: 2 }, () => ({ method: 'POST', path: '/api/automations/automation-1/archive' })));
    } finally { release?.(); }
  });
}
