import { expect } from '@playwright/test';
import { test } from './routeLifecycle';

const api = process.env.OFFERTODAY_ZERO_NEW_API;
const ids = { empty: '65', published: '66', partial: '67', new: '68', repair: '69', failed: '6a', source_failed: '6b' };
const id = scenario => `00000000-0000-0000-0000-0000000000${ids[scenario]}`;
const notice = 'No new detail targets were discovered for this listing run.';

for (const [width, scale] of [[1366, 1], [1366, 2], [760, 1], [760, 2], [320, 1], [320, 2]]) {
  test(`owned OfferToday zero-new completion at ${width}px ${scale * 100}%`, async ({ page, request, routes }) => {
    test.skip(!api, 'Requires owned OfferToday zero-new API.');
    expect(new URL(api).origin).toBe('http://127.0.0.1:8077');
    expect(await (await request.get(`${api}/health`)).json()).toEqual({ service: 'offertoday-zero-new-smoke-api' });
    const before = await (await request.get(`${api}/api/test/zero-new-state`)).json();
    const commands = [], errors = [], releases = [];
    let fail = false, gate = Promise.resolve(), release;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const url = new URL(route.request().url());
      if (route.request().method() !== 'GET') {
        commands.push(url.pathname); await route.abort(); return;
      }
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      if (url.pathname === '/api/crawl-jobs/tasks') {
        const failedDelivery = fail, currentGate = gate;
        await currentGate;
        if (failedDelivery) {
          await route.fulfill({ status: 503, json: { detail: 'Controlled zero-new list delivery unavailable.' } }); return;
        }
      }
      await route.fulfill({ response });
    });
    try {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = `${16 * scale}px`;
      }, { once: true }), scale);
      await page.goto(`/#crawl-tasks?task=${id('empty')}&source=offertoday`);
      const panel = page.locator('.crawl-tasks-detail');
      const rows = page.locator('.crawl-task-row');
      const refresh = page.locator('.crawl-tasks-refresh');
      await expect(rows).toHaveCount(8);
      await expect(panel.locator('.crawl-task-id')).toHaveText(id('empty'));
      await expect(panel.getByRole('heading', { name: 'Issue', exact: true })).toHaveCount(0);
      const savedIds = await rows.locator('.crawl-task-id').allTextContents();
      for (const scenario of ['empty', 'published', 'repair', 'partial']) {
        await page.getByTestId(`crawl-task-row-${id(scenario)}`).click();
        await expect(panel.locator('.crawl-task-id')).toHaveText(id(scenario));
        await expect(panel.getByRole('heading', { name: 'Issue', exact: true })).toHaveCount(0);
        const raw = await (await request.get(`${api}/api/crawl-jobs/${id(scenario)}`)).json();
        expect(raw.status).toBe('completed'); expect(raw.error_message).toBeNull();
        expect(raw.metrics.new_detail_targets).toBe(0);
        expect(raw.metrics.repair_detail_targets).toBe(scenario === 'repair' ? 1 : 0);
        expect(raw.metrics.listing_partial).toBe(scenario === 'partial');
        if (scenario === 'partial') {
          await expect(panel.getByRole('heading', { name: 'Completed with partial listing', exact: true })).toBeVisible();
          await expect(panel).toContainText('1 of 1 query targets');
          await expect(panel).toContainText('reached the page-depth limit');
        }
        await panel.getByRole('button', { name: 'Audit events', exact: true }).click();
        const events = page.locator('.crawl-task-events li');
        await expect(events.last().locator('strong')).toHaveText('crawl.completed');
        await events.last().getByText('Event details', { exact: true }).click();
        await expect(events.last().locator('pre')).toContainText(notice);
        await page.reload();
        await expect(events.last().locator('strong')).toHaveText('crawl.completed');
        await page.getByRole('button', { name: 'Back to task details', exact: true }).click();
        await expect(panel.locator('.crawl-task-id')).toHaveText(id(scenario));
        await expect(panel.getByRole('heading', { name: 'Issue', exact: true })).toHaveCount(0);
      }
      const issue = panel.locator('.crawl-tasks-detail-block > p').filter({ hasText: 'unresolved_gap' });
      for (const scenario of ['source_failed', 'failed']) {
        const apiCode = scenario === 'failed' ? 0 : 4321;
        const issueText = `${apiCode || 'Execution issue'} · OfferToday listing phase incomplete: unresolved_gap`;
        await page.getByTestId(`crawl-task-row-${id(scenario)}`).click();
        await expect(panel.locator('.crawl-task-id')).toHaveText(id(scenario));
        await expect(panel.getByRole('heading', { name: 'Issue', exact: true })).toBeVisible();
        await expect(issue).toHaveText(issueText);
        const detail = await (await request.get(`${api}/api/crawl-jobs/tasks/${id(scenario)}`)).json();
        expect(detail.issue.code).toBe(apiCode ? String(apiCode) : null);
        await panel.getByRole('button', { name: 'Audit events', exact: true }).click();
        const events = page.locator('.crawl-task-events li');
        await expect(events.last().locator('strong')).toHaveText('crawl.failed');
        await events.last().getByText('Event details', { exact: true }).click();
        const evidence = JSON.parse(await events.last().locator('pre').textContent());
        expect(evidence.api_code).toBe(apiCode);
        expect(evidence.code).toBe(apiCode || undefined);
        expect(evidence.error).toBe('OfferToday listing phase incomplete: unresolved_gap');
        await page.reload();
        await expect(events.last().locator('strong')).toHaveText('crawl.failed');
        await events.last().getByText('Event details', { exact: true }).click();
        await expect(events.last().locator('pre')).toBeVisible();
        expect(JSON.parse(await events.last().locator('pre').textContent())).toEqual(evidence);
        await page.getByRole('button', { name: 'Back to task details', exact: true }).click();
        await expect(issue).toHaveText(issueText);
      }
      await issue.scrollIntoViewIfNeeded();
      await expect(issue).toBeInViewport({ ratio: 1 });
      const geometry = await page.locator('.app-main').evaluate(main => ({ width: main.clientWidth, scroll: main.scrollWidth }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
      await page.screenshot({ path: `/tmp/job-scraper-issue-label-${test.info().project.name}-${width}-${scale}.png`, fullPage: true });

      fail = true;
      gate = new Promise(resolve => { release = resolve; releases.push(resolve); });
      await refresh.focus(); await page.keyboard.press('Enter');
      await expect(refresh).toHaveAttribute('aria-busy', 'true');
      expect(await rows.locator('.crawl-task-id').allTextContents()).toEqual(savedIds);
      await expect(refresh).toBeFocused();
      release();
      await expect(page.getByRole('alert').filter({ hasText: 'Controlled zero-new list delivery unavailable.' })).toBeVisible();
      await expect(refresh).toHaveAttribute('aria-busy', 'false');
      fail = false;
      await refresh.focus(); await page.keyboard.press('Enter');
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(refresh).toHaveAttribute('aria-busy', 'false');
      await expect(panel).toContainText('unresolved_gap');
      await expect(issue).toHaveText('Execution issue · OfferToday listing phase incomplete: unresolved_gap');
      await page.getByTestId(`crawl-task-row-${id('published')}`).click();
      await page.reload();
      await expect(panel.locator('.crawl-task-id')).toHaveText(id('published'));
      await expect(panel.getByRole('heading', { name: 'Issue', exact: true })).toHaveCount(0);
      await expect(page.getByRole('combobox', { name: 'Source Site', exact: true })).toHaveValue('offertoday');
      expect(commands).toEqual([]); expect(errors).toEqual([]);
      await routes.remove();
      expect(await (await request.get(`${api}/api/test/zero-new-state`)).json()).toEqual(before);
      console.log(JSON.stringify({ width, scale, geometry, commands, errors, rows: savedIds.length, failureCodes: [4321, null], rawApiCodes: [4321, 0] }));
    } finally {
      releases.forEach(resolve => resolve());
    }
  });
}
