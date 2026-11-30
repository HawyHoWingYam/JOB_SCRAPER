import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';

const api = process.env.API_LIST_READ_VALIDATION_URL;

for (const [width, scale] of [[1366, 1], [1366, 2], [760, 1], [760, 2], [320, 1], [320, 2]]) {
  test(`actual list errors normalize and preserve inspection at ${width}px ${scale * 100}%`, async ({ page, request, routes }) => {
    test.skip(!api, 'Requires owned api_list_limit_smoke_api.py');
    const before = await (await request.get(`${api}/api/test/list-read-state`)).json();
    expect(Object.keys(before)).toHaveLength(21);
    const commands = [], calls = [], errors = [];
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
        commands.push(path); await route.fulfill({ status: 405, json: { detail: 'Read-only verification' } }); return;
      }
      await route.fulfill({ response: await route.fetch({ url: `${api}${path}`, maxRetries: 0 }) });
    });
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(value => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${value * 100}%`;
    }, { once: true }), scale);
    await page.goto('/#ai?run=owned-paged-run');
    const inspection = page.getByRole('region', { name: 'Inspect run owned-paged-run' });
    const rows = inspection.locator('.ai-history-items li');
    await expect(rows).toHaveCount(50);
    await inspection.getByRole('button', { name: 'Next items' }).click();
    await expect(inspection.getByText('Page 2 of 3', { exact: true })).toBeVisible();
    const savedRows = await rows.locator('strong').allTextContents();
    const result = await page.evaluate(async () => {
      const { apiFetchJson } = await import('/src/api/client.js');
      const failures = [];
      for (const path of ['/api/ai/runs?limit=-1', '/api/skills/search?q=Limit&limit=-1',
        '/api/ai/runs?limit=9223372036854775808', '/api/skills/search?q=Limit&limit=9223372036854775808']) {
        try { await apiFetchJson(path); }
        catch (error) { failures.push({ path, name: error.name, status: error.status,
          message: error.message, detail: error.detail, requestId: error.requestId }); }
      }
      return { failures, zeroRuns: await apiFetchJson('/api/ai/runs?limit=0'),
        zeroSkills: await apiFetchJson('/api/skills/search?q=Limit&limit=0'),
        skills: await apiFetchJson('/api/skills/search?q=Limit'),
        categories: await apiFetchJson('/api/skills/categories'),
        alias: await apiFetchJson('/api/skills/search?q=Python%E5%88%A5%E5%90%8D&limit=10'),
        run: await apiFetchJson('/api/ai/runs?limit=1&include_job_ids=false') };
    });
    expect(result.failures).toHaveLength(4);
    for (const error of result.failures) {
      expect(error.name).toBe('ApiRequestError'); expect(error.status).toBe(422);
      expect(error.detail[0].loc).toEqual(['query', 'limit']);
      expect(error.message).toMatch(/greater than or equal to 0|less than or equal to 9223372036854775807/);
      expect(error.requestId).toBeTruthy();
      expect(calls.filter(path => path === error.path)).toHaveLength(1); // 422 never retries as transient500.
    }
    expect(result.zeroRuns).toEqual({ runs: [] }); expect(result.zeroSkills).toEqual({ skills: [] });
    expect(result.skills.skills).toHaveLength(10);
    expect(new Set(result.skills.skills.map(skill => skill.id)).size).toBe(10);
    expect(result.skills.skills[0]).toEqual({ id: 'skill-00', name: 'Limit skill-00', category: 'Limit category' });
    expect(result.alias).toEqual({ skills: [result.skills.skills[0]] });
    expect(result.categories).toEqual({ categories: ['Limit category'] });
    expect(result.run.runs).toHaveLength(1); expect(result.run.runs[0]).not.toHaveProperty('job_ids');
    expect(await rows.locator('strong').allTextContents()).toEqual(savedRows);
    await expect(inspection.getByText('Page 2 of 3', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Refresh history', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Refresh history', exact: true })).toBeEnabled();
    await expect(inspection.getByRole('button', { name: 'Retry this run’s failed jobs (120)' })).toBeEnabled();
    expect(await rows.locator('strong').allTextContents()).toEqual(savedRows);
    await page.reload();
    await expect(rows).toHaveCount(50);
    expect(commands).toEqual([]); expect(errors).toEqual([]);
    const geometry = await inspection.evaluate(panel => ({
      mainWidth: document.querySelector('main').clientWidth, mainScroll: document.querySelector('main').scrollWidth,
      panelWidth: panel.clientWidth, panelScroll: panel.scrollWidth,
      font: getComputedStyle(document.documentElement).fontSize,
    }));
    expect(geometry.font).toBe(`${16 * scale}px`);
    expect(geometry.mainScroll).toBeLessThanOrEqual(geometry.mainWidth + 1);
    expect(geometry.panelScroll).toBeLessThanOrEqual(geometry.panelWidth + 1);
    expect(await (await request.get(`${api}/api/test/list-read-state`)).json()).toEqual(before);
    console.log(JSON.stringify({ width, scale, validationErrors: result.failures.length, skillRows: 10,
      aliasRows: 1, categoryRows: result.categories.categories.length, commands, geometry }));
  });
}
