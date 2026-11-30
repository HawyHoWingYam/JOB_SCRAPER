import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { test } from './routeLifecycle';

const fixture = JSON.parse(await readFile(new URL('../src/fixtures/job_intelligence_product_surfaces.json', import.meta.url)));
const api = process.env.DEADLINE_API;
const cases = [
  { key: 'calendar', value: '2026-03-08', status: false, text: 'Application closes 8 Mar 2026' },
  { key: 'naive', value: '2026-07-15T23:59:59.123456', status: false, text: 'Application closes 15 Jul 2026, 11:59 pm (timezone not supplied)' },
  { key: 'offset', value: '2026-04-14T23:30:00-04:00', status: true, text: 'Expired on 15 Apr 2026, 11:30 am HKT' },
  { key: 'rollover', value: '2026-02-30', status: true, text: 'Expired · Application deadline unavailable', invalid: true },
  { key: 'malformed', value: 'not-a-date', status: false, text: 'Application deadline unavailable', invalid: true },
  { key: 'nonstring', value: { date: '2026-03-08' }, status: true, text: 'Expired · Application deadline unavailable', invalid: true },
  { key: 'legacy', value: '2026-05-01T00:00:00Z', status: false, text: 'Application closes 01 May 2026, 08:00 am HKT' },
  { key: 'missing-expired', value: null, status: true, text: 'Posting marked expired' },
  { key: 'missing', value: null, status: null, text: null },
  { key: 'unknown-status', value: '2026-03-08', status: null, text: 'Application deadline 8 Mar 2026', controlledOnly: true },
];

async function assertDeadline(role, entry) {
  await expect(role).toBeVisible();
  const meta = role.locator('.modal-meta');
  if (!entry.text) {
    await expect(meta).not.toContainText(/Application|Expired|marked expired/);
    await expect(meta.locator('time')).toHaveCount(0);
    return;
  }
  const label = meta.getByText(entry.text, { exact: true });
  await label.scrollIntoViewIfNeeded();
  await expect(label).toBeVisible();
  const hasTime = !!entry.value && !entry.invalid;
  await expect(meta.locator('time')).toHaveCount(Number(hasTime));
  if (hasTime) {
    await expect(label).toHaveAttribute('datetime', entry.value);
    await expect(label).toHaveAttribute('title', entry.text);
    await expect(label).toHaveAttribute('aria-label', entry.text);
  }
  const contained = await label.evaluate(element => {
    const range = document.createRange(); range.selectNodeContents(element);
    const bounds = range.getBoundingClientRect();
    return bounds.left >= -0.5 && bounds.right <= innerWidth + 0.5;
  });
  expect(contained).toBe(true);
}

for (const [width, scale] of [[1366, 1], [320, 2]]) {
  for (const actual of [false, true]) {
    test(`deadline ${actual ? 'PostgreSQL' : 'controlled'} inspect and return at ${width}px ${scale * 100}%`, async ({ page, routes }, testInfo) => {
      test.skip(actual && !api, 'Requires owned expiry_date_smoke_api.py');
      test.setTimeout(120_000);
      const errors = [], calls = [], commands = [];
      page.on('pageerror', error => errors.push(error.message));
      let state, before;
      if (actual) {
        state = async () => {
          const response = await page.request.get(`${api}/api/test/deadline-state`);
          expect(response.ok()).toBeTruthy(); return response.json();
        };
        before = await state();
        expect(Object.keys(before.snapshot)).toHaveLength(19);
        expect(before.submitted_deadlines.nonstring).toEqual({ expiry_date: { date: '2026-03-08' }, is_expired: true });
      }
      const entries = cases.filter(entry => !actual || !entry.controlledOnly).map(entry => ({
        ...entry, id: actual ? before.identities[entry.key] : `deadline-${entry.key}`,
        ...(actual && entry.key === 'nonstring' ? { value: null, text: 'Posting marked expired' } : {}),
      }));
      const records = new Map(entries.map(entry => [entry.id, {
        ...fixture.job_detail, id: entry.id, title: `Deadline ${entry.key}`, company_name: 'Evidence Company',
        description: 'Original deadline evidence.', posted_date: null, expiry_date: entry.value, is_expired: entry.status,
      }]));
      await routes.route(/^https?:\/\/[^/]+\/api\//, async (route, request) => {
        const original = new URL(request.url()), path = original.pathname;
        calls.push({ path, method: request.method() });
        const readPost = ['/api/jobs/search', '/api/jobs/search/facets'].includes(path);
        if (request.method() !== 'GET' && !(request.method() === 'POST' && readPost)) {
          commands.push(path); await route.fulfill({ status: 405, json: { detail: 'Read-only deadline workflow' } }); return;
        }
        if (actual) {
          const response = await route.fetch({ url: `${api}${path}${original.search}`, maxRetries: 0 });
          await route.fulfill({ response }); return;
        }
        let payload;
        if (path === '/api/capabilities') payload = { search: { lexical: { available: true } }, recommendations: { similar_jobs: { available: true } } };
        else if (path === '/api/jobs/filters') payload = fixture.job_filters;
        else if (path === '/api/jobs/search/facets') payload = { sources: [], employment_types: [], source_classifications: [] };
        else if (path === '/api/jobs/search') payload = { ...fixture.job_search, jobs: [...records.values()], total: entries.length, total_pages: 1, applied_scope: request.postDataJSON().scope };
        else if (path.endsWith('/similar')) {
          const index = entries.findIndex(entry => entry.id === path.split('/')[3]);
          payload = { result_source: 'ai_ranked', recommendations: [{ ...records.get(entries[(index + 1) % entries.length].id), reason: 'Saved deadline review path' }] };
        } else payload = records.get(path.split('/')[3]);
        expect(payload).toBeTruthy(); await route.fulfill({ json: payload });
      });
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(size => document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = `${size * 100}%`;
      }, { once: true }), scale);
      await page.goto('/#jobs');
      expect(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe(testInfo.project.use.timezoneId);
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe(`${16 * scale}px`);
      const draft = page.getByPlaceholder('Search Job Description...');
      await draft.fill('deadline');
      await page.getByRole('button', { name: 'New search', exact: true }).click();
      await expect(page.locator('.job-card')).toHaveCount(entries.length);
      await expect(page.getByText('1 applied layers', { exact: true })).toBeVisible();
      const savedSession = () => page.evaluate(() => sessionStorage.getItem('job-browser-applied-scope:v1'));
      const session = await savedSession();
      expect(session).toBeTruthy();
      expect(JSON.parse(session).scope.layers[0].text_expression).toBe('deadline');
      await draft.fill('later unapplied deadline draft');
      const hash = new URL(page.url()).hash;
      const searchCount = calls.filter(call => call.path === '/api/jobs/search').length;
      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index], next = entries[(index + 1) % entries.length];
        const opener = page.getByRole('button', { name: `View Deadline ${entry.key} at Evidence Company`, exact: true });
        await opener.focus(); await page.keyboard.press('Enter');
        const dialog = page.getByRole('dialog'), role = dialog.getByRole('region', { name: 'Role Evidence', exact: true });
        await expect(dialog.getByRole('heading', { name: `Deadline ${entry.key}`, exact: true })).toBeVisible();
        await assertDeadline(role, entry);
        const target = dialog.getByRole('button', { name: `View details for Deadline ${next.key} at Evidence Company` });
        await target.click();
        await expect(dialog.getByRole('heading', { name: `Deadline ${next.key}`, exact: true })).toBeVisible();
        await assertDeadline(role, next);
        await dialog.getByRole('button', { name: `Back to Deadline ${entry.key}` }).click();
        await expect(target).toBeFocused();
        await assertDeadline(role, entry);
        if (index === 0) {
          let fail = true;
          await routes.route(`**/api/jobs/${entry.id}`, async route => {
            if (fail) { fail = false; await route.fulfill({ status: 503, json: { detail: 'Controlled deadline transport outage' } }); }
            else await route.fallback();
          });
          await dialog.getByRole('button', { name: 'Refresh job details' }).click();
          await expect(dialog.getByRole('button', { name: 'Retry job details', exact: true })).toBeVisible();
          await dialog.getByRole('button', { name: 'Retry job details', exact: true }).click();
        } else await dialog.getByRole('button', { name: 'Refresh job details' }).click();
        await assertDeadline(role, entry);
        if (entry.key === 'naive' && width === 320) await page.screenshot({ path: `/tmp/deadline-${testInfo.project.name}-320-200.png` });
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0); await expect(opener).toBeFocused();
      }
      await expect(draft).toHaveValue('later unapplied deadline draft');
      expect(new URL(page.url()).hash).toBe(hash);
      expect(await savedSession()).toBe(session);
      expect(calls.filter(call => call.path === '/api/jobs/search')).toHaveLength(searchCount);
      expect(commands).toEqual([]); expect(errors).toEqual([]);
      if (actual) expect((await state()).snapshot).toEqual(before.snapshot);
    });
  }
}
