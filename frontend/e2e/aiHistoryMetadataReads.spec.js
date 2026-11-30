import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';

const api = process.env.AI_HISTORY_METADATA_API;
const runId = 'owned-paged-run';

for (const [width, scale] of [[1366, 1], [1366, 2], [760, 1], [760, 2], [320, 1], [320, 2]]) {
  test(`large history metadata avoids membership transport at ${width}px ${scale * 100}%`, async ({ page, request, routes }) => {
    test.skip(!api, 'Requires owned ai_run_metadata_smoke_api.py');
    const state = async () => (await request.get(`${api}/api/test/history-state`)).json();
    const before = await state();
    expect(Object.keys(before)).toHaveLength(19);
    const legacyHistoryResponse = await request.get(`${api}/api/ai/runs?limit=20`);
    const legacyDetailResponse = await request.get(`${api}/api/ai/runs/${runId}`);
    expect(legacyHistoryResponse.ok()).toBeTruthy();
    expect(legacyDetailResponse.ok()).toBeTruthy();
    const legacyHistory = await legacyHistoryResponse.json();
    const legacyDetail = await legacyDetailResponse.json();
    expect(legacyDetail.job_ids).toHaveLength(5004);
    const omitMembership = run => ({
      ...Object.fromEntries(Object.entries(run).filter(([key]) => key !== 'job_ids')),
      excluded_details: run.excluded_details.map(detail =>
        Object.fromEntries(Object.entries(detail).filter(([key]) => key !== 'job_ids'))),
    });
    const calls = [], metadata = [], commands = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async (route, req) => {
      const url = new URL(req.url()), path = url.pathname + url.search;
      if (req.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': 'Content-Type, X-Request-ID' } });
        return;
      }
      calls.push(path);
      if (req.method() !== 'GET') {
        commands.push(path);
        await route.fulfill({ status: 405, json: { detail: 'Read-only verification' } });
        return;
      }
      const response = await route.fetch({ url: `${api}${path}`, maxRetries: 0 });
      if (url.pathname === '/api/ai/runs' && !url.searchParams.has('monitor')
        || url.pathname.startsWith('/api/ai/runs/') && !url.pathname.endsWith('/items')) {
        expect(response.ok()).toBeTruthy();
        expect(url.searchParams.get('include_job_ids')).toBe('false');
        expect(url.searchParams.get('include_excluded_job_ids')).toBe('false');
        const payload = await response.json();
        const values = payload.runs || [payload];
        expect(values.every(value => !Object.hasOwn(value, 'job_ids'))).toBe(true);
        expect(values.every(value => value.excluded_details.every(detail => !Object.hasOwn(detail, 'job_ids')))).toBe(true);
        if (payload.runs) expect(payload).toEqual({ runs: legacyHistory.runs.map(omitMembership) });
        if (url.pathname.endsWith(runId)) expect(payload).toEqual(omitMembership(legacyDetail));
        metadata.push({ path, bytes: (await response.body()).length });
      }
      if (url.pathname.endsWith('/items')) {
        const payload = await response.json();
        expect(payload.items.length).toBeLessThanOrEqual(50);
        expect(payload.page_size).toBe(50);
      }
      await route.fulfill({ response });
    });
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(value => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${value * 100}%`;
    }, { once: true }), scale);
    await page.goto(`/#ai?run=${runId}`);
    const inspection = page.getByRole('region', { name: `Inspect run ${runId}` });
    const history = page.getByRole('region', { name: 'Run history and inspection' });
    const rows = inspection.locator('.ai-history-items li');
    const retry = inspection.getByRole('button', { name: 'Retry this run’s failed jobs (5000)' });
    await expect(rows).toHaveCount(50);
    await expect(retry).toBeEnabled();
    await expect(inspection.getByText('Page 1 of 100', { exact: true })).toBeVisible();
    const metadataCount = metadata.length;
    await inspection.getByRole('button', { name: 'Next items' }).click();
    await expect(inspection.getByText('Page 2 of 100', { exact: true })).toBeVisible();
    expect(metadata).toHaveLength(metadataCount);
    await history.getByRole('button', { name: 'Refresh history', exact: true }).click();
    await expect(history.getByRole('button', { name: 'Refresh history', exact: true })).toBeEnabled();
    await expect(retry).toBeEnabled();
    await expect(inspection.getByText('Page 2 of 100', { exact: true })).toBeVisible();
    await history.getByRole('link', { name: 'owned-empty-run', exact: true }).click();
    const empty = page.getByRole('region', { name: 'Inspect run owned-empty-run' });
    await expect(empty.getByText('No items match this outcome.')).toBeVisible();
    await expect(empty.getByRole('button', { name: /Retry this run/ })).toHaveCount(0);
    await history.getByRole('link', { name: runId, exact: true }).click();
    await expect(rows).toHaveCount(50);
    await expect(inspection.getByRole('heading', { name: `Run details: ${runId}` })).toBeFocused();
    await page.reload();
    await expect(rows).toHaveCount(50);
    await expect(retry).toBeEnabled();
    const geometry = await inspection.evaluate(panel => ({
      mainWidth: document.querySelector('main').clientWidth, mainScroll: document.querySelector('main').scrollWidth,
      panelWidth: panel.clientWidth, panelScroll: panel.scrollWidth,
      textSize: getComputedStyle(document.documentElement).fontSize,
    }));
    expect(geometry.textSize).toBe(`${16 * scale}px`);
    expect(geometry.mainScroll).toBeLessThanOrEqual(geometry.mainWidth + 1);
    expect(geometry.panelScroll).toBeLessThanOrEqual(geometry.panelWidth + 1);
    expect(commands).toEqual([]);
    expect(errors).toEqual([]);
    const historyBytes = (await legacyHistoryResponse.body()).length;
    const detailBytes = (await legacyDetailResponse.body()).length;
    for (const read of metadata.filter(read => !read.path.includes('owned-empty-run'))) {
      expect(read.bytes).toBeLessThan((read.path.startsWith('/api/ai/runs?') ? historyBytes : detailBytes) / 50);
    }
    expect(await state()).toEqual(before);
    expect(await (await request.get(`${api}/api/ai/runs/${runId}`)).json()).toEqual(legacyDetail);
    console.log(JSON.stringify({ width, scale, membership: 5004, historyBytes, detailBytes, metadata, geometry,
      commands, totalReads: calls.length }));
  });
}
