import { expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { test } from './routeLifecycle.js';

const api = process.env.AI_EXCLUSION_SUMMARY_API;
const research = process.env.AI_EXCLUSION_SUMMARY_RESEARCH;
const runId = 'owned-exclusion-run';
const omitNested = run => ({ ...run, excluded_details: run.excluded_details.map(({ job_ids, ...facts }) => facts) });
const omitMembership = ({ job_ids, ...run }) => omitNested(run);

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`large excluded summaries preserve monitor and paged inspection at ${width}px ${scale * 100}%`, async ({ page, request, routes }, info) => {
    test.skip(!api, 'Requires owned summary_smoke_api');
    const get = async path => {
      const response = await request.get(`${api}${path}`);
      expect(response.status()).toBe(200);
      return { data: await response.json(), bytes: (await response.body()).length };
    };
    const before = (await get('/api/test/exclusion-state')).data;
    expect(Object.keys(before)).toHaveLength(44);
    const legacy = (await get(`/api/ai/runs/${runId}`)).data;
    const history = (await get('/api/ai/runs?limit=20')).data;
    const monitor = (await get('/api/ai/runs?monitor=true')).data;
    const overview = (await get('/api/ai/overview')).data;
    expect(legacy.job_ids).toHaveLength(5001);
    expect(legacy.excluded_details.reduce((count, group) => count + group.job_ids.length, 0)).toBe(5001);
    const oldCompact = (await get(`/api/ai/runs/${runId}?include_job_ids=false`)).data;
    expect(oldCompact.excluded_details).toEqual(legacy.excluded_details);
    const nestedOnly = (await get(`/api/ai/runs/${runId}?include_excluded_job_ids=false`)).data;
    expect(nestedOnly).toEqual(omitNested(legacy));
    const calls = [], commands = [], errors = [], metadata = [];
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async (route, req) => {
      const url = new URL(req.url()), path = url.pathname + url.search;
      calls.push(path);
      if (req.method() !== 'GET') {
        commands.push(path); await route.fulfill({ status: 405, json: { detail: 'Read-only verification' } }); return;
      }
      const response = await route.fetch({ url: `${api}${path}`, maxRetries: 0 });
      const isMetadata = url.pathname === '/api/ai/overview' || url.pathname === '/api/ai/runs'
        || url.pathname.startsWith('/api/ai/runs/') && !url.pathname.endsWith('/items');
      if (isMetadata) {
        expect(response.ok()).toBeTruthy();
        expect(url.searchParams.get('include_excluded_job_ids')).toBe('false');
        const payload = await response.json();
        if (url.pathname === '/api/ai/overview') {
          expect(payload).toEqual({ ...overview, last_completed_run: omitNested(overview.last_completed_run) });
        } else if (url.searchParams.has('monitor')) {
          expect(payload).toEqual({ runs: monitor.runs.map(omitNested) });
        } else {
          expect(url.searchParams.get('include_job_ids')).toBe('false');
          if (payload.runs) expect(payload).toEqual({ runs: history.runs.map(omitMembership) });
          else if (payload.id === runId) expect(payload).toEqual(omitMembership(legacy));
        }
        const values = payload.runs || (payload.last_completed_run ? [payload.last_completed_run] : [payload]);
        expect(values.every(run => !Object.hasOwn(run, 'job_ids')
          && run.excluded_details.every(group => !Object.hasOwn(group, 'job_ids')))).toBe(true);
        metadata.push({ path, bytes: (await response.body()).length });
      }
      await route.fulfill({ response });
    });
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(value => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${value * 100}%`;
    }, { once: true }), scale);
    await page.goto(`/#ai?run=${runId}`);
    const inspection = page.getByRole('region', { name: `Inspect run ${runId}` });
    const historyRegion = page.getByRole('region', { name: 'Run history and inspection' });
    const rows = inspection.locator('.ai-history-items li');
    const retry = inspection.getByRole('button', { name: 'Retry this run’s failed jobs (1)' });
    await expect(rows).toHaveCount(1); await expect(retry).toBeEnabled();
    const groups = page.getByTestId('run-exclusion-details').locator('li');
    await expect(groups).toHaveCount(3);
    for (const [index, group] of legacy.excluded_details.entries()) {
      await expect(groups.nth(index)).toContainText(`${group.source_classification_name || 'Unnamed source category'}${group.source_classification_id ? ` (${group.source_classification_id})` : ''} · ${group.count.toLocaleString('en-US')} jobs`);
      await expect(groups.nth(index)).toContainText(group.reason);
    }
    await inspection.getByRole('combobox', { name: 'Item outcome' }).selectOption('excluded');
    await expect(rows).toHaveCount(50);
    await expect(inspection.getByText('Page 1 of 101', { exact: true })).toBeVisible();
    const metadataCount = metadata.length;
    await inspection.getByRole('button', { name: 'Next items' }).click();
    await expect(inspection.getByText('Page 2 of 101', { exact: true })).toBeVisible();
    expect(metadata).toHaveLength(metadataCount);
    await historyRegion.getByRole('button', { name: 'Refresh history', exact: true }).click();
    await expect(historyRegion.getByRole('button', { name: 'Refresh history', exact: true })).toBeEnabled();
    await expect(retry).toBeEnabled();
    await expect(inspection.getByText('Page 2 of 101', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Refresh AI console', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Refresh AI console', exact: true })).toHaveAttribute('aria-disabled', 'false');
    await historyRegion.getByRole('link', { name: 'owned-empty-exclusion-run', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Inspect run owned-empty-exclusion-run' })
      .getByText('No items match this outcome.')).toBeVisible();
    await historyRegion.getByRole('link', { name: runId, exact: true }).click();
    await expect(rows).toHaveCount(50); await expect(retry).toBeEnabled();
    await expect(inspection.getByRole('combobox', { name: 'Item outcome' })).toHaveValue('excluded');
    await expect(inspection.getByText('Page 1 of 101', { exact: true })).toBeVisible();
    await page.reload(); await expect(rows).toHaveCount(1); await expect(retry).toBeEnabled();
    const geometry = await inspection.evaluate(panel => ({ mainWidth: document.querySelector('main').clientWidth,
      mainScroll: document.querySelector('main').scrollWidth, panelWidth: panel.clientWidth, panelScroll: panel.scrollWidth,
      fontSize: getComputedStyle(document.documentElement).fontSize }));
    expect(geometry.mainScroll).toBeLessThanOrEqual(geometry.mainWidth + 1);
    expect(geometry.panelScroll).toBeLessThanOrEqual(geometry.panelWidth + 1);
    expect(geometry.fontSize).toBe(`${16 * scale}px`);
    expect(metadata.filter(read => read.path.includes(runId)).every(read => read.bytes < 10000)).toBe(true);
    expect(commands).toEqual([]); expect(errors).toEqual([]);
    await routes.remove();
    const after = (await get('/api/test/exclusion-state')).data;
    expect(after).toEqual(before);
    expect((await get(`/api/ai/runs/${runId}`)).data).toEqual(legacy);
    if (research) await writeFile(`${research}/summary-native-${info.project.name}-${width}-${scale}.json`,
      JSON.stringify({ before, after, calls, commands, errors, metadata, geometry }, null, 2) + '\n');
  });
}
