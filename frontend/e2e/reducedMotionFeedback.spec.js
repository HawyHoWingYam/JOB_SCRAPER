import { expect, test } from '@playwright/test';

// All API traffic in these motion cases is controlled. Actual command, worker
// and retrieval consumers run separately against guarded owned canaries.
const apiPattern = /^https?:\/\/[^/]+\/api\//;
const reduced = page => page.emulateMedia({ reducedMotion: 'reduce' });
const normal = page => page.emulateMedia({ reducedMotion: 'no-preference' });
const runningAnimations = locator => locator.evaluate(element =>
  element.getAnimations().filter(animation => animation.playState === 'running').length);

async function expectStill(locator) {
  await expect.poll(() => locator.evaluate(element => getComputedStyle(element).transitionDuration)).toBe('0s');
  await expect.poll(() => runningAnimations(locator)).toBe(0);
  const first = await locator.evaluate(element => getComputedStyle(element).transform);
  await locator.page().waitForTimeout(120);
  expect(await locator.evaluate(element => getComputedStyle(element).transform)).toBe(first);
}

test('live motion preference stops a pending Dashboard spinner without restarting its read', async ({ page }) => {
  let release;
  const requests = [];
  await page.route(apiPattern, async route => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    if (path === '/api/stats/overview') await new Promise(resolve => { release = resolve; });
    await route.fulfill({ status: 503, json: { detail: 'Controlled unavailable overview' } }).catch(() => {});
  });
  await normal(page);
  try {
    await page.goto('/#dashboard');
    const pending = page.getByText('Loading operational overview…', { exact: true });
    const spinner = page.locator('.dashboard-section-status .spinner');
    await expect(pending).toBeVisible();
    await expect.poll(() => runningAnimations(spinner)).toBe(1);
    const main = page.getByRole('main');
    await page.getByRole('link', { name: 'Skip to main content' }).focus();
    await page.keyboard.press('Enter');
    const before = [...requests];
    await reduced(page);
    await expectStill(spinner);
    await expect(pending).toBeVisible();
    await expect(main).toBeFocused();
    expect(requests).toEqual(before);
    expect(new URL(page.url()).hash).toBe('#dashboard');
    await normal(page);
    await expect.poll(() => runningAnimations(spinner)).toBe(1);
    await expect(pending).toBeVisible();
    release();
    await expect(page.getByText('Controlled unavailable overview', { exact: false }).first()).toBeVisible();
    await expect(pending).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Retry overview', exact: true })).toBeEnabled();
  } finally { release?.(); }
});

test('lazy Manual lookup remains readable while static, superseded, selected or failed at enlarged 320px', async ({ page }) => {
  const releases = [];
  let obsoleteSettled = 0;
  const commands = [];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route(apiPattern, async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET') commands.push(url.pathname);
    if (url.pathname === '/api/jobs/filters') return route.fulfill({ json: { employment_types: [] } });
    if (url.pathname === '/api/companies') {
      const query = url.searchParams.get('q');
      if (query === 'Pending company') await new Promise(resolve => releases.push(resolve));
      if (query === 'Failed company') return route.fulfill({ status: 503, json: { detail: 'Controlled lookup unavailable' } });
      await route.fulfill({ json: { items: [{ id: 'motion-company', name: query === 'Current company' ? 'Current Company' : 'Obsolete Company', location: '香港' }] } }).catch(() => {});
      if (query === 'Pending company') obsoleteSettled += 1;
      return;
    }
    return route.fulfill({ status: 503, json: { detail: 'Controlled page read unavailable' } });
  });
  await reduced(page);
  await page.setViewportSize({ width: 320, height: 780 });
  try {
    await page.goto('/#dashboard');
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
    // Load this view's stylesheet after the global policy is already mounted.
    await page.locator('.sidebar').getByRole('button', { name: 'Add Job', exact: true }).click();
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await page.getByLabel('Job Title', { exact: false }).fill('Retained motion draft 中文');
    const input = page.getByLabel('Search Company');
    await input.fill('Pending company');
    const status = page.getByRole('status').filter({ hasText: 'Searching companies…' });
    await expect(status).toBeVisible();
    const spinner = page.locator('.add-job-company-input-wrapper .add-job-spinner');
    await expectStill(spinner);
    await expect(input).toBeFocused();
    await status.scrollIntoViewIfNeeded();
    const bounds = await status.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
    await page.screenshot({ path: `/tmp/reduced-motion-lookup${process.env.LIVE_BROWSER_CANARY ? '-loaded' : ''}.png` });
    await normal(page);
    await expect.poll(() => runningAnimations(spinner)).toBe(1);
    await reduced(page);
    await expectStill(spinner);
    await input.fill('Current company');
    const suggestions = page.getByRole('listbox', { name: 'Company suggestions' });
    await expect(suggestions).toContainText('Current Company');
    releases.splice(0).forEach(resolve => resolve());
    await expect.poll(() => obsoleteSettled).toBe(1);
    await expect(status).toHaveCount(0);
    await expect(suggestions).not.toContainText('Obsolete Company');
    await input.press('ArrowDown');
    await input.press('Enter');
    await expect(page.getByText('Selected: Current Company', { exact: true })).toBeVisible();
    await input.fill('Failed company');
    await expect(page.getByRole('alert')).toContainText('Controlled lookup unavailable');
    await expect(status).toHaveCount(0);
    await expect(page.getByLabel('Job Title', { exact: false })).toHaveValue('Retained motion draft 中文');
    expect(new URL(page.url()).hash).toBe('#add-job');
    expect(commands).toEqual([]);
    expect(errors).toEqual([]);
  } finally { releases.forEach(resolve => resolve()); }
});

for (const kind of ['Company', 'AI']) {
  test(`${kind} progress keeps updating and completes without decorative transitions`, async ({ page }) => {
    let phase = 'queued';
    let completed = 0;
    const commands = [];
    const run = () => {
      const queued = phase === 'queued';
      const processed = queued ? 0 : completed;
      return {
        id: 'motion-run', source_type: 'manual_pending', mode: 'generate_missing',
        status: queued ? 'pending' : completed === 4 ? 'completed' : 'running', total_items: 4,
        completed_items: processed, failed_items: 0, cancelled_items: 0, excluded_items: 0,
        pending_items: 4 - processed, in_progress_items: 0,
        created_at: '2026-10-08T00:00:00Z', started_at: queued ? null : '2026-10-08T00:00:00Z',
      };
    };
    await page.route(apiPattern, route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (request.method() !== 'GET' && path !== '/api/ai/pending/preview') commands.push(path);
      if (path.startsWith('/api/companies/enrichment-runs/')) {
        return route.fulfill({ json: path.endsWith('/items') ? { items: [] } : run() });
      }
      if (path === '/api/companies') return route.fulfill({ json: { items: [], total: 0, page: 1, page_size: 20 } });
      if (path === '/api/ai/overview') return route.fulfill({ json: { pending_jobs: 3, active_runs: 1, failed_jobs: 0 } });
      if (path === '/api/ai/runs') return route.fulfill({ json: { runs: [run()] } });
      if (path === '/api/ai/pending/filter-options') return route.fulfill({ json: { sources: [] } });
      if (path === '/api/ai/pending/preview') return route.fulfill({ json: { effective_item_count: 0, total_count: 0 } });
      return route.fulfill({ json: {} });
    });
    await reduced(page);
    await page.setViewportSize({ width: 760, height: 900 });
    await page.goto(kind === 'Company' ? '/#companies' : '/#ai');
    const progress = page.getByRole('progressbar', { name: kind === 'Company' ? 'Company description progress' : 'Current Run progress', exact: true });
    const fill = progress.locator('div');
    await expect(progress).not.toHaveAttribute('aria-valuenow');
    await expect(progress).toHaveAttribute('aria-valuetext', 'Queued for execution');
    phase = 'running';
    completed = 1;
    await expect(progress).toHaveAttribute('aria-valuenow', '25');
    await expectStill(fill);
    const ratio = () => fill.evaluate(element => element.getBoundingClientRect().width / element.parentElement.getBoundingClientRect().width);
    expect(await ratio()).toBeCloseTo(0.25, 2);
    completed = 2;
    await expect(progress).toHaveAttribute('aria-valuenow', '50');
    await expectStill(fill);
    expect(await ratio()).toBeCloseTo(0.5, 2);
    const copy = kind === 'Company' ? page.locator('.companies-progress') : page.getByRole('article', { name: 'Current Run motion-run', exact: true });
    await expect(copy).toContainText(kind === 'Company' ? 'Generating descriptions: 2 / 4' : 'Processed 2');
    await normal(page);
    expect(await fill.evaluate(element => getComputedStyle(element).transitionDuration)).not.toBe('0s');
    await reduced(page);
    await expectStill(fill);
    completed = 4;
    if (kind === 'Company') {
      await expect(page.getByRole('status', { name: 'Latest Company run' })).toContainText('4 succeeded, 0 failed');
      await expect(progress).toHaveCount(0);
    } else {
      const finished = page.getByRole('progressbar', { name: 'Latest Run progress', exact: true });
      await expect(finished).toHaveAttribute('aria-valuenow', '100');
      await expect(page.getByRole('article', { name: 'Latest Run motion-run', exact: true })).toContainText('Succeeded 4');
      await expectStill(finished.locator('div'));
    }
    expect(commands).toEqual([]);
  });
}
