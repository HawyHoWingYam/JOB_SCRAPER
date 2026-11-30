import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const api = process.env.WIZARD_CONFLICT_API;
const evidence = process.env.WIZARD_CONFLICT_EVIDENCE_DIR;
const layouts = [[1366, 1], [1366, 2], [760, 1], [760, 2], [320, 1], [320, 2], [320, 2, true]];

for (const [width, scale, forced = false] of layouts) {
  test(`Wizard conflict workflow ${width}px ${scale * 100}%${forced ? ' forced' : ''}`, async ({ page, request, routes }, info) => {
    if (!api || !evidence) throw Error('Use the guarded Wizard conflict runner');
    await mkdir(evidence, { recursive: true });
    const seedResponse = await request.post(api + '/api/test/wizard-conflict-seed');
    expect(seedResponse.status()).toBe(200); const seed = await seedResponse.json();
    const draftId = `conflict-${info.project.name}-${width}-${scale}${forced ? '-forced' : ''}`;
    const taskPath = '/api/crawl-jobs/' + seed.task_id;
    const draft = { updated_at: '2026-10-11T00:00:00Z', flow: 'one_off', mode: 'create',
      automation_id: null, source_site: 'jobsdb', step: 'review', intent: 'detail',
      scope: { mode: 'all', classification_ids: [] }, execution: { backlog_kind: 'source_backlog',
        limit_kind: 'stop_after', detail_run_cap: 10, crawl_mode: 'headless' },
      schedule: { name: '', description: '', cron_expression: '0 4 * * *', timezone: 'Asia/Hong_Kong', initial_state: 'paused' } };
    await page.setViewportSize({ width, height: 900 });
    if (forced) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(({ draftId, draft, scale }) => {
      if (!sessionStorage.getItem('taskControl.draft.' + draftId))
        sessionStorage.setItem('taskControl.draft.' + draftId, JSON.stringify(draft));
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = `${16 * scale}px`;
      }, { once: true });
      const schedule = window.setInterval.bind(window);
      window.__wizardPoll = { ticks: 0 };
      window.setInterval = (callback, delay, ...args) => schedule(
        delay === 1000 && callback.constructor.name === 'AsyncFunction'
          ? (...values) => { window.__wizardPoll.ticks += 1; return callback(...values); }
          : callback, delay, ...args,
      );
    }, { draftId, draft, scale });
    let releaseRead, held = false, failRead = true;
    const gate = new Promise(resolve => { releaseRead = resolve; });
    const calls = [], records = [], errors = [], geometries = [];
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const req = route.request(), pathname = new URL(req.url()).pathname;
      const endpoint = pathname + new URL(req.url()).search;
      calls.push({ method: req.method(), endpoint });
      expect(req.method() === 'GET' || (req.method() === 'POST' &&
        ['/api/dispatch-plans', taskPath + '/cancel'].includes(pathname))).toBe(true);
      const response = await route.fetch({ url: api + endpoint, maxRetries: 0 });
      expect(response.status()).toBe(pathname === '/api/dispatch-plans' ? 201 : 200);
      const result = await response.json();
      records.push({ method: req.method(), endpoint, payload: req.postDataJSON(), result });
      if (pathname === taskPath && !held) { held = true; await gate; }
      if (pathname === taskPath && failRead) await route.fulfill({ status: 503,
        headers: { 'X-Request-ID': 'wizard-conflict-read-diagnostic-id' },
        json: { detail: 'Conflict status delivery unavailable.' } });
      else await route.fulfill({ response });
    });
    const state = async () => {
      const response = await request.get(api + '/api/test/wizard-conflict-state');
      expect(response.status()).toBe(200); return response.json();
    };
    const changed = (before, after) => Object.keys(before.tables).filter(name =>
      JSON.stringify(before.tables[name]) !== JSON.stringify(after.tables[name])).sort();
    const geometry = async phase => {
      geometries.push({ phase, ...await page.locator('.task-control-wizard').evaluate(wizard => {
        const main = document.querySelector('main');
        return { main: [main.clientWidth, main.scrollWidth], local: [wizard.clientWidth, wizard.scrollWidth] };
      }) });
      const value = geometries.at(-1);
      if (value.main[1] > value.main[0] + 1 || value.local[1] > value.local[0] + 1) {
        const overflow = await page.locator('.task-control-wizard').evaluate(wizard =>
          [...wizard.querySelectorAll('*')].map(node => ({ tag: node.tagName,
            className: node.className, text: node.textContent, width: node.clientWidth,
            scroll: node.scrollWidth, right: node.getBoundingClientRect().right,
            font: getComputedStyle(node).fontSize })).filter(node =>
            node.scroll > node.width + 1 || node.right > document.documentElement.clientWidth + 1));
        await writeFile(path.join(evidence, draftId + '-overflow.json'), JSON.stringify({ value, overflow }, null, 2));
        await page.screenshot({ path: path.join(evidence, draftId + '-overflow.png'), fullPage: true });
      }
      expect(value.main[1]).toBeLessThanOrEqual(value.main[0] + 1);
      expect(value.local[1]).toBeLessThanOrEqual(value.local[0] + 1);
    };
    const before = await state(); expect(Object.keys(before.tables)).toHaveLength(44);
    const url = '/#scheduler/one-off/new?draft=' + draftId + '&source=jobsdb&step=review';
    try {
      await page.goto(url);
      const cancel = page.getByRole('button', { name: 'Cancel conflicting run', exact: true });
      await expect(cancel).toBeEnabled();
      await expect(page.locator('.control-error-code')).toHaveText('DETAIL_RUN_CONFLICT');
      await expect(page.locator('.control-conflict a')).toHaveText(seed.task_id);
      await expect(page.locator('.control-conflict a')).toHaveAttribute('href', '#crawl-tasks?task=' + seed.task_id);
      await geometry('conflict');
      const beforeCancel = await state();
      expect(changed(before, beforeCancel)).toEqual(['crawl_dispatch_plan_target_rows', 'crawl_dispatch_plan_targets', 'crawl_dispatch_plans']);
      expect(records.filter(row => row.endpoint === '/api/dispatch-plans')).toHaveLength(1);
      await cancel.click(); await page.getByRole('button', { name: 'Request cancellation', exact: true }).click();
      await expect(page.getByText(/is cancelling/)).toBeVisible();
      await expect.poll(() => held).toBe(true);
      const firstTick = await page.evaluate(() => window.__wizardPoll.ticks);
      const afterCancel = await state();
      expect(changed(beforeCancel, afterCancel)).toEqual(['crawl_job_events', 'crawl_jobs']);
      expect(afterCancel.tasks.find(row => row.id === seed.task_id).status).toBe('cancelled');
      await expect.poll(() => page.evaluate(() => window.__wizardPoll.ticks)).toBeGreaterThanOrEqual(firstTick + 3);
      const lastHeldTick = await page.evaluate(() => window.__wizardPoll.ticks);
      const heldGets = calls.filter(call => call.endpoint === taskPath && call.method === 'GET');
      expect(heldGets).toHaveLength(1);
      expect(records.filter(row => row.endpoint === '/api/dispatch-plans')).toHaveLength(1);
      const duringHold = await state();
      expect(duringHold.tables).toEqual(afterCancel.tables); await geometry('pending');
      releaseRead();
      const alert = page.getByRole('alert', { name: 'Conflicting run status read', exact: true });
      await expect(alert).toContainText('wizard-conflict-read-diagnostic-id'); await geometry('failure');
      await page.screenshot({ path: path.join(evidence, draftId + '-failure.png'), fullPage: true });
      failRead = false;
      await expect(page.getByRole('button', { name: 'Confirm and start', exact: true })).toBeEnabled();
      await expect(alert).toHaveCount(0);
      const prepared = records.filter(row => row.endpoint === '/api/dispatch-plans');
      expect(prepared).toHaveLength(2);
      expect(prepared[0].result.plan.plan_id).not.toBe(prepared[1].result.plan.plan_id);
      expect(prepared[1].result.plan.readiness.status).toBe('ready');
      const recovered = await state();
      expect(changed(afterCancel, recovered)).toEqual(['crawl_dispatch_plan_target_rows', 'crawl_dispatch_plan_targets', 'crawl_dispatch_plans']);
      await page.getByRole('button', { name: 'Edit configuration', exact: true }).click();
      const cap = page.getByRole('spinbutton', { name: 'Detail Run Cap', exact: true });
      await cap.fill('17');
      const capFont = await cap.evaluate(input => getComputedStyle(input).fontSize);
      expect(capFont).toBe(`${14 * scale}px`);
      await geometry('edited'); await page.reload(); await expect(cap).toHaveValue('17');
      expect(records.filter(row => row.endpoint === '/api/dispatch-plans')).toHaveLength(2);
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Confirm and start', exact: true })).toBeEnabled();
      const plans = records.filter(row => row.endpoint === '/api/dispatch-plans');
      expect(plans).toHaveLength(3); expect(plans[2].payload.detail_settings.limit.detail_run_cap).toBe(17);
      const after = await state();
      expect(after.tasks.find(row => row.id === seed.task_id).status).toBe('cancelled');
      expect(after.scheduler_uninitialized).toBe(true);
      expect(changed(before, after)).toEqual(['crawl_dispatch_plan_target_rows', 'crawl_dispatch_plan_targets', 'crawl_dispatch_plans', 'crawl_job_events', 'crawl_jobs']);
      expect(calls.filter(call => call.endpoint.endsWith('/cancel'))).toEqual([{ method: 'POST', endpoint: taskPath + '/cancel' }]);
      expect(calls.filter(call => call.endpoint.endsWith('/dispatch'))).toEqual([]); expect(errors).toEqual([]);
      await geometry('reviewed');
      await page.screenshot({ path: path.join(evidence, draftId + '-recovered.png'), fullPage: true });
      await writeFile(path.join(evidence, draftId + '-result.json'), JSON.stringify({ seed, before, beforeCancel,
        afterCancel, duringHold, recovered, after, calls, records, errors, geometries, firstTick, lastHeldTick,
        heldReads: heldGets.length, capFont, width, scale, forced }, null, 2));
    } finally { releaseRead(); }
  });
}
