import { expect, test } from '@playwright/test';
import { normalizedTaskDetail } from './scheduler/crawlFixtures';
import { interceptScheduler } from './scheduler/fixtures';
import { backgroundCandidates, compositeColor, contrastRatio } from './contrastColors';
import { DRAFT_PREFIX } from '../src/features/taskControl/wizard/wizardDraft';

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'wait' }); });

async function recoveryRoutes(page, variant) {
  const state = { online: false, connected: false, pending: false, failResume: true, calls: [] };
  state.schedulerRequests = await interceptScheduler(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async value => { window.copiedRecoveryCommand = value; },
    } });
  });
  await page.route(url => url.port === '47652' || url.pathname.startsWith('/api/crawl-jobs/'), async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    state.calls.push({ path, method: request.method(), body: request.postDataJSON() });
    if (url.port === '47652') {
      if (path === '/health') return route.fulfill({ status: state.online ? 200 : 503, json: state.online ? { status: 'ok' } : { detail: 'Controlled helper offline' } });
      if (path === '/manual-actions/reuse-status') return route.fulfill({ json: { available: state.connected, reason: state.connected ? null : 'no_live_browser' } });
      if (path === '/manual-actions/open-browser') {
        state.connected = true;
        return route.fulfill({ json: { requested: true } });
      }
      throw new Error(`Unexpected helper command: ${path}`);
    }
    if (path === '/api/crawl-jobs/tasks') return route.fulfill({ json: { items: [], total: 0, page: 1, page_size: 10, refreshed_at: '2026-10-08T05:00:00Z' } });
    if (path === '/api/crawl-jobs/tasks/contrast-task') {
      const detail = normalizedTaskDetail({ id: 'contrast-task', status: variant === 'manual' ? 'manual_action_required' : 'completed' });
      if (variant === 'manual') {
        detail.manual_action_guidance = { source_site: 'jobsdb', stage: 'listing', resume_supported: true,
          resume_strategies: ['fresh_profile', 'reuse_open_browser'], reset_supported: false };
        if (state.pending) detail.recovery_attempt = { outcome: 'pending', request_event_sequence: 2,
          requested_at: '2026-10-08T05:00:00Z', outcome_at: null, strategy: 'reuse_open_browser' };
      } else detail.listing_recovery = { listing_partial: true, query_target_count: 10, capped_query_target_count: 2,
        page_depth: 5, pages_requested: 50, capped_classification_ids: ['jobsdb:1'], continuation_supported: true };
      return route.fulfill({ json: detail });
    }
    if (path === '/api/crawl-jobs/contrast-task/resume') {
      if (state.failResume) return route.fulfill({ status: 503, json: { detail: 'Controlled resume unavailable' } });
      state.pending = true;
      return route.fulfill({ status: 202, json: { status: 'accepted' } });
    }
    throw new Error(`Unexpected Crawl API: ${path}`);
  });
  return state;
}

async function readableButton(page, button) {
  await expect(button).toBeEnabled();
  await button.scrollIntoViewIfNeeded();
  for (const mode of ['default', 'hover', 'focus']) {
    await page.mouse.move(0, 0);
    if (mode === 'hover') await button.hover();
    if (mode === 'focus') {
      await button.focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      await expect(button).toBeFocused();
    }
    const style = await button.evaluate(element => {
      const computed = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      const label = element.querySelector('span') || element;
      const text = getComputedStyle(label);
      const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
      const clipped = [];
      const brokenWords = [];
      while (walker.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(walker.currentNode);
        for (const line of range.getClientRects()) if (line.width && (line.x < rect.x || line.right > rect.right + 1)) clipped.push(walker.currentNode.textContent);
        for (const word of walker.currentNode.textContent.matchAll(/\S+/g)) {
          range.setStart(walker.currentNode, word.index);
          range.setEnd(walker.currentNode, word.index + word[0].length);
          if (range.getClientRects().length > 1) brokenWords.push(word[0]);
        }
      }
      const layers = [];
      for (let node = element.parentElement; node; node = node.parentElement) {
        const css = getComputedStyle(node);
        layers.unshift({ color: css.backgroundColor, image: css.backgroundImage, opacity: css.opacity, filter: css.filter });
      }
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return { color: text.color, background: computed.backgroundColor, outlineColor: computed.outlineColor,
        outlineStyle: computed.outlineStyle, outlineWidth: computed.outlineWidth, outlineOffset: computed.outlineOffset,
        focusVisible: element.matches(':focus-visible'), layers, clipped, brokenWords, x: rect.x, right: rect.right,
        y: rect.y, bottom: rect.bottom, hit: hit === element || element.contains(hit) };
    });
    expect(contrastRatio(style.color, style.background), mode).toBeGreaterThanOrEqual(4.5);
    expect(style.clipped).toEqual([]);
    expect(style.brokenWords).toEqual([]);
    expect(style.x).toBeGreaterThanOrEqual(0);
    expect(style.right).toBeLessThanOrEqual(page.viewportSize().width + 1);
    expect(style.y).toBeGreaterThanOrEqual(-1);
    expect(style.bottom).toBeLessThanOrEqual(page.viewportSize().height + 1);
    expect(style.hit).toBe(true);
    if (mode === 'focus') {
      expect(style).toMatchObject({ focusVisible: true, outlineStyle: 'solid', outlineWidth: '2px' });
      for (const background of backgroundCandidates(style.layers)) expect(contrastRatio(compositeColor(style.outlineColor, background), background)).toBeGreaterThanOrEqual(3);
      const inset = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
      expect(style.x - inset).toBeGreaterThanOrEqual(0);
      expect(style.right + inset).toBeLessThanOrEqual(page.viewportSize().width + 1);
      expect(style.y - inset).toBeGreaterThanOrEqual(-1);
      expect(style.bottom + inset).toBeLessThanOrEqual(page.viewportSize().height + 1);
      if (page.viewportSize().width === 320) {
        const name = await button.getAttribute('data-testid') || 'continue-targets';
        await page.screenshot({ path: `/tmp/crawl-contrast-focus-${name}-${await page.evaluate(() => document.documentElement.style.fontSize || '100%')}.png` });
      }
    }
  }
}

for (const width of [1366, 760, 320]) {
  test(`controlled helper recovery stays readable and preserves explicit commands at ${width}px`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const state = await recoveryRoutes(page, 'manual');
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const size of ['100%', '200%']) {
      Object.assign(state, { online: false, connected: false, pending: false, failResume: true });
      const before = state.calls.length;
      await page.goto(`/?contrast=${encodeURIComponent(size)}#crawl-tasks?task=contrast-task`);
      await page.evaluate(value => { document.documentElement.style.fontSize = value; }, size);
      await expect(page.getByText('Host helper is offline', { exact: true })).toBeVisible();
      const copy = page.getByTestId('crawl-task-copy-helper-command');
      await readableButton(page, copy);
      await copy.click();
      await expect(page.getByText('Helper command copied.', { exact: false })).toBeVisible();
      expect(await page.evaluate(() => window.copiedRecoveryCommand)).toContain('python3 scripts/prepare_headed_crawl_worker_host.py');
      expect(state.calls.slice(before).filter(call => call.method === 'POST')).toEqual([]);
      state.online = true;
      const open = page.getByRole('button', { name: 'Open Verification Browser', exact: true });
      await expect(open).toBeEnabled();
      await readableButton(page, open);
      expect(state.calls.slice(before).filter(call => call.path === '/manual-actions/open-browser')).toEqual([]);
      await open.click();
      const resume = page.getByRole('button', { name: 'Resume Task with Open Browser', exact: true });
      await expect(resume).toBeEnabled();
      await readableButton(page, resume);
      expect(state.calls.slice(before).filter(call => call.path.endsWith('/resume'))).toEqual([]);
      await resume.click();
      await expect(page.getByText('Controlled resume unavailable', { exact: false })).toBeVisible();
      await readableButton(page, resume);
      state.failResume = false;
      await resume.click();
      await expect(resume).toBeDisabled();
      expect(state.calls.slice(before).filter(call => call.path.endsWith('/resume'))).toEqual([
        { path: '/api/crawl-jobs/contrast-task/resume', method: 'POST', body: { strategy: 'reuse_open_browser' } },
        { path: '/api/crawl-jobs/contrast-task/resume', method: 'POST', body: { strategy: 'reuse_open_browser' } },
      ]);
      expect(state.calls.slice(before).filter(call => call.path === '/manual-actions/open-browser')).toEqual([
        { path: '/manual-actions/open-browser', method: 'POST', body: { crawl_job_id: 'contrast-task' } },
      ]);
      await page.screenshot({ path: `/tmp/crawl-contrast-manual-${width}-${size.slice(0, -1)}.png` });
    }
    expect(errors).toEqual([]);
  });

  test(`controlled partial continuation remains readable and opens exact reviewed draft at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const state = await recoveryRoutes(page, 'partial');
    for (const size of ['100%', '200%']) {
      const before = state.schedulerRequests.length;
      await page.goto(`/?contrast=${encodeURIComponent(size)}#crawl-tasks?task=contrast-task`);
      await page.evaluate(value => { document.documentElement.style.fontSize = value; }, size);
      const continuation = page.getByRole('button', { name: 'Continue capped query targets', exact: true });
      await readableButton(page, continuation);
      await continuation.click();
      await expect(page).toHaveURL(/#scheduler\/one-off\/new\?/);
      const draftId = new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('draft');
      const draft = await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)), `${DRAFT_PREFIX}${draftId}`);
      expect(draft).toMatchObject({ source_site: 'jobsdb', scope: { mode: 'selected', classification_ids: ['jobsdb:1'] } });
      expect(state.calls.filter(call => call.method !== 'GET')).toEqual([]);
      const confirm = page.getByRole('button', { name: 'Confirm and start', exact: true });
      await expect(confirm).toBeEnabled();
      expect(state.schedulerRequests.slice(before).filter(call => call.path.endsWith('/dispatch'))).toEqual([]);
      expect(state.schedulerRequests.slice(before).find(call => call.path === '/api/dispatch-plans').body.scope).toEqual({ source_site: 'jobsdb', mode: 'selected', classification_ids: ['jobsdb:1'] });
      await confirm.click();
      await expect(page.getByRole('heading', { name: 'Run request accepted.', exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: 'View task', exact: true })).toHaveAttribute('href', '#crawl-tasks?task=created-task');
      expect(state.schedulerRequests.slice(before).filter(call => call.path.endsWith('/dispatch'))).toHaveLength(1);
    }
  });
}

test('recovery labels and native keyboard focus retain forced-color adjustment', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await recoveryRoutes(page, 'manual');
  await page.goto('/#crawl-tasks?task=contrast-task');
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await expect(page.getByText('Host helper is offline', { exact: true })).toBeVisible();
  await readableButton(page, page.getByTestId('crawl-task-copy-helper-command'));
  await page.screenshot({ path: '/tmp/crawl-contrast-forced-colors-320.png' });
});
