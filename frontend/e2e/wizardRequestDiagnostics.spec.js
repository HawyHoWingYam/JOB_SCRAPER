import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const api = process.env.WIZARD_DIAGNOSTIC_API;
const evidence = process.env.WIZARD_DIAGNOSTIC_EVIDENCE_DIR;
const automationId = '00000000-0000-0000-0000-000000002711';
const savedName = 'Wizard saved schedule 中文';
const draftName = 'Unsaved Wizard 中文';
const reviewPath = '/api/automations/reviews';
const planPath = '/api/dispatch-plans';
const automationPath = '/api/automations/' + automationId;
const categoryPath = '/api/source-classifications/jobsdb';

for (const kind of ['reads', 'review', 'plan', 'save']) for (const width of [1366, 760, 320]) for (const scale of [100, 200]) {
  test('Wizard diagnostics ' + kind + ' ' + width + 'px ' + scale + '%', async ({ page, context, routes }, info) => {
    test.skip(!api, 'Requires owned PostgreSQL Wizard diagnostics API.');
    const stem = info.project.name + '-' + kind + '-' + width + '-' + scale;
    const draftId = 'diagnostic-' + kind + '-' + width + '-' + scale;
    const flow = kind === 'plan' ? 'one_off' : 'automation';
    const mode = ['reads', 'save'].includes(kind) ? 'edit' : 'create';
    const draft = {
      updated_at: '2026-10-10T00:00:00Z', flow, mode,
      automation_id: mode === 'edit' ? automationId : null, source_site: 'jobsdb',
      step: ['reads', 'save'].includes(kind) ? 'execution' : 'review',
      intent: 'listing', scope: { mode: 'selected', classification_ids: ['jobsdb:6281'] },
      execution: { page_depth: 2, run_page_cap: 20, crawl_mode: 'headless' },
      schedule: { name: draftName, description: 'Retained local draft', cron_expression: '0 4 * * *',
        timezone: 'Asia/Hong_Kong', initial_state: 'paused' },
    };
    const ids = Object.fromEntries(['category', 'automation', 'initial', 'replacement', 'operation'].map(key =>
      [key, 'wizard-' + key + '-' + 'diagnostic-segment-'.repeat(8)]));
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 200) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(({ draftId, draft, scale }) => {
      const marker = 'wizard-diagnostics-seeded-' + draftId;
      if (!sessionStorage.getItem(marker)) {
        sessionStorage.setItem('taskControl.draft.' + draftId, JSON.stringify(draft));
        sessionStorage.setItem(marker, 'yes');
      }
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = 16 * scale / 100 + 'px';
      }, { once: true });
    }, { draftId, draft, scale });
    let categoryFailure = kind === 'reads', automationFailure = kind === 'reads';
    let authorityFailure = ['review', 'plan'].includes(kind) ? 'initial' : null;
    const requests = [], records = [], copies = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (new URL(request.url()).pathname.startsWith('/api/'))
        requests.push({ pathname: new URL(request.url()).pathname, method: request.method() });
    });
    await routes.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), pathname = new URL(request.url()).pathname;
      expect(request.method() === 'GET' ||
        (request.method() === 'POST' && [reviewPath, planPath].includes(pathname)) ||
        (kind === 'save' && request.method() === 'PUT' && pathname === automationPath)).toBe(true);
      const failure = pathname === categoryPath && categoryFailure ? 'category' :
        pathname === automationPath && request.method() === 'GET' && automationFailure ? 'automation' :
          [reviewPath, planPath].includes(pathname) ? authorityFailure : null;
      const response = await route.fetch({ maxRetries: 0 });
      const result = await response.json();
      const diagnosticId = failure ? ids[failure] : response.status() === 409 ? ids.operation : null;
      const delivered = failure ? 503 : response.status();
      if (response.status() === 409) {
        expect(kind).toBe('save'); expect(request.method()).toBe('PUT');
        expect(result.detail.code).toBe('AUTOMATION_REVIEW_STALE');
      } else expect(response.status()).toBe(pathname === planPath ? 201 : 200);
      records.push({ pathname, method: request.method(), body: request.postDataJSON(),
        status: response.status(), delivered, diagnosticId, result });
      if (failure) await route.fulfill({ status: 503, headers: { 'X-Request-ID': diagnosticId },
        json: { detail: 'Wizard delivery temporarily unavailable.' } });
      else if (diagnosticId) await route.fulfill({ response, headers: { ...response.headers(), 'X-Request-ID': diagnosticId } });
      else await route.fulfill({ response });
    });
    const setup = async action => {
      const response = await page.request.post(api + '/api/test/wizard-diagnostics-' + action);
      expect(response.ok()).toBe(true); return response.json();
    };
    const state = async () => {
      const response = await page.request.get(api + '/api/test/wizard-diagnostics-state');
      expect(response.ok()).toBe(true); return response.json();
    };
    const picture = async suffix => {
      if (!evidence) return;
      await mkdir(evidence, { recursive: true });
      await page.screenshot({ path: path.join(evidence, stem + '-' + suffix + '.png'), fullPage: true });
    };
    const copy = async (scope, id) => {
      await expect(scope.getByText(id, { exact: true })).toBeVisible();
      const button = scope.getByRole('button', { name: 'Copy diagnostic ID', exact: true });
      await button.scrollIntoViewIfNeeded();
      const rectangle = await button.boundingBox();
      expect(rectangle.width).toBeGreaterThanOrEqual(44); expect(rectangle.height).toBeGreaterThanOrEqual(44);
      expect(rectangle.x).toBeGreaterThanOrEqual(0); expect(rectangle.x + rectangle.width).toBeLessThanOrEqual(width);
      expect(await scope.locator('code').evaluate(node => getComputedStyle(node).userSelect)).toBe('all');
      const count = requests.length;
      await button.focus(); await page.keyboard.press('Enter');
      await expect(scope.getByText('Copied', { exact: true })).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(id);
      expect(requests).toHaveLength(count);
      const hit = await button.evaluate(node => {
        const r = node.getBoundingClientRect();
        return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('button') === node;
      });
      expect(hit).toBe(true); await button.click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(id);
      expect(requests).toHaveLength(count);
      copies.push({ id, rectangle, hit, requestsBefore: count, requestsAfter: requests.length });
    };
    await setup('reset');
    let before = await state(), setupBefore = null;
    const initialPath = flow === 'one_off' ? 'scheduler/one-off/new' : mode === 'edit' ?
      'scheduler/automation/' + automationId + '/edit' : 'scheduler/automation/new';
    await page.goto('/#' + initialPath + '?source=jobsdb&draft=' + draftId + '&step=' + draft.step);
    const wizard = page.locator('.task-control-wizard');
    const alert = label => wizard.getByRole('alert', { name: label, exact: true });
    if (kind === 'reads') {
      await copy(alert('Source category read'), ids.category);
      await copy(alert('Saved Automation read'), ids.automation);
      automationFailure = false;
      await wizard.getByRole('button', { name: 'Retry loading Automation', exact: true }).click();
      await expect(wizard.getByRole('textbox', { name: 'Name', exact: true })).toBeEnabled();
      await expect(alert('Saved Automation read')).toHaveCount(0);
      await expect(alert('Source category read').getByText('Copied', { exact: true })).toBeVisible();
      await expect(wizard.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(draftName);
      await picture('read-failure');
      await wizard.getByRole('button', { name: /Choose scope/ }).click();
      categoryFailure = false;
      await wizard.getByRole('button', { name: 'Retry loading categories', exact: true }).click();
      await expect(alert('Source category read')).toHaveCount(0);
      await wizard.getByRole('button', { name: /Configure run/ }).click();
      await page.reload();
      await expect(wizard.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(draftName);
      expect(records.filter(row => row.method !== 'GET')).toEqual([]);
    } else if (kind === 'review' || kind === 'plan') {
      const authorityAlert = alert(kind === 'review' ? 'Automation review' : 'Dispatch Plan preparation');
      await copy(authorityAlert, ids.initial); await picture('authority-failure');
      const refresh = wizard.getByRole('button', { name: 'Refresh review', exact: true });
      if (kind === 'review') {
        authorityFailure = 'replacement'; await refresh.click();
        await expect(authorityAlert.getByText(ids.replacement, { exact: true })).toBeVisible();
        await expect(authorityAlert.getByText('Copied', { exact: true })).toHaveCount(0);
        await copy(authorityAlert, ids.replacement);
      }
      authorityFailure = null; await refresh.click();
      const submit = wizard.getByRole('button', { name: kind === 'review' ? 'Save reviewed Automation' : 'Confirm and start', exact: true });
      await expect(submit).toBeEnabled(); await expect(authorityAlert).toHaveCount(0);
      await page.reload(); await expect(submit).toBeEnabled();
      const stored = await page.evaluate(id => JSON.parse(sessionStorage.getItem('taskControl.draft.' + id)), draftId);
      expect(stored.execution).toEqual(draft.execution); expect(stored.schedule).toEqual(draft.schedule);
      for (const key of ['review_fingerprint', 'planId', 'confirmationToken', 'readiness']) expect(stored).not.toHaveProperty(key);
      expect(records.filter(row => row.method !== 'GET')).toHaveLength(kind === 'review' ? 4 : 3);
    } else {
      await expect(wizard.getByRole('textbox', { name: 'Name', exact: true })).toBeEnabled();
      await wizard.getByRole('textbox', { name: 'Name', exact: true }).fill(draftName);
      await wizard.getByRole('spinbutton', { name: 'Run Page Cap', exact: true }).fill('37');
      await wizard.getByRole('button', { name: 'Continue', exact: true }).click();
      const submit = wizard.getByRole('button', { name: 'Save reviewed Automation', exact: true });
      await expect(submit).toBeEnabled();
      setupBefore = await state(); await setup('taxonomy-change'); before = await state();
      expect(Object.keys(before.snapshot).filter(table => before.snapshot[table].sha256 !== setupBefore.snapshot[table].sha256)).toEqual(['source_classifications']);
      await submit.click();
      await copy(alert('Task setup operation'), ids.operation);
      await expect(alert('Task setup operation')).toContainText('Refresh the server review before retrying.');
      await expect(wizard.getByLabel('Live draft summary')).toContainText('37');
      await picture('save-stale');
      await wizard.getByRole('button', { name: 'Refresh review', exact: true }).click();
      await expect(submit).toBeEnabled(); await expect(alert('Task setup operation')).toHaveCount(0);
      await submit.click(); await expect(wizard.getByRole('heading', { name: 'Automation saved.', exact: true })).toBeFocused();
      await expect(wizard.getByRole('status')).toContainText(draftName);
      await wizard.getByRole('button', { name: 'Back to board', exact: true }).click();
      await expect(page.getByRole('heading', { name: draftName, exact: true })).toBeVisible();
      await page.reload(); await expect(page.getByRole('heading', { name: draftName, exact: true })).toBeVisible();
      const saves = records.filter(row => row.method === 'PUT');
      expect(saves.map(row => row.status)).toEqual([409, 200]);
      expect(saves[0].body.configuration).toEqual(saves[1].body.configuration);
      expect(saves[0].body.review_fingerprint).not.toBe(saves[1].body.review_fingerprint);
      expect(saves[1].body.configuration.name).toBe(draftName);
      expect(saves[1].body.configuration.listing_settings.run_page_cap).toBe(37);
      const reviews = records.filter(row => row.pathname === reviewPath);
      expect(reviews).toHaveLength(2);
      expect(saves.map(row => row.body.review_fingerprint)).toEqual(reviews.map(row => row.result.input_fingerprint));
    }
    await expect(page.getByRole('button', { name: 'Copy diagnostic ID', exact: true })).toHaveCount(0);
    const after = await state();
    expect(Object.keys(before.snapshot)).toHaveLength(44); expect(after.scheduler_uninitialized).toBe(true);
    const changed = Object.keys(before.snapshot).filter(table => before.snapshot[table].sha256 !== after.snapshot[table].sha256);
    if (kind === 'plan') {
      expect(changed).toContain('crawl_dispatch_plans');
      expect(changed.every(table => ['crawl_dispatch_plans', 'crawl_dispatch_plan_targets', 'crawl_dispatch_plan_target_rows'].includes(table))).toBe(true);
      const oldIds = new Set(before.plans.map(row => row.id));
      const prepared = after.plans.filter(row => !oldIds.has(row.id)); expect(prepared).toHaveLength(3);
      for (const row of prepared) {
        expect(row.state).toBe('prepared'); expect(row.consumed_at).toBeNull(); expect(row.crawl_job_id).toBeNull();
      }
    } else if (kind === 'save') {
      expect(changed).toEqual(['scrape_schedules']);
      expect(after.automation).toEqual({ id: automationId, name: draftName, lifecycle: 'paused', page_cap: 37 });
    } else {
      expect(changed).toEqual([]); expect(after).toEqual(before); expect(after.automation.name).toBe(savedName);
    }
    const geometry = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth,
      font: getComputedStyle(document.documentElement).fontSize }));
    expect(geometry.scroll).toBeLessThanOrEqual(width); expect(geometry.font).toBe(16 * scale / 100 + 'px');
    expect(errors).toEqual([]); await picture('recovered');
    if (evidence) await writeFile(path.join(evidence, stem + '.json'), JSON.stringify({ before, after, setupBefore,
      ids, requests, records, copies, changed, geometry, errors }, null, 2));
  });
}
