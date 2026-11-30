import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { test } from './routeLifecycle';

const fixture = JSON.parse(await readFile(new URL('../src/fixtures/job_intelligence_product_surfaces.json', import.meta.url)));
const api = process.env.POSTING_DATE_API;
const cases = [
  { label: 'calendar', value: '2026-03-08', date: '8 Mar 2026', full: 'Posted 8 Mar 2026', absolute: '8 Mar 2026' },
  { label: 'naive', value: '2026-07-15T23:59:59.123456', date: '15 Jul 2026', full: 'timezone not supplied', absolute: '15 Jul 2026, 11:59 pm (timezone not supplied)' },
  { label: 'offset', value: '2026-04-14T23:30:00-04:00', date: '15 Apr 2026 HKT', full: 'Posted 1 day ago', absolute: '15 Apr 2026, 11:30 am HKT' },
  { label: 'midnight', value: '2026-04-15T15:55:00Z', date: '15 Apr 2026 HKT', full: 'Posted 1 day ago', absolute: '15 Apr 2026, 11:55 pm HKT' },
  { label: 'future', value: '2026-04-16T01:00:00Z', date: '16 Apr 2026 HKT', full: 'Posted 16 Apr 2026', absolute: '16 Apr 2026, 09:00 am HKT' },
  { label: 'rollover', value: '2026-02-30' }, { label: 'malformed', value: 'not-a-date' },
  { label: 'missing', value: null },
];

async function layout(page, width, scale) {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(size => {
    // The relative-date reference clock is controlled; timers/network stay live.
    Date.now = () => Date.parse('2026-04-16T00:00:00Z');
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${size * 100}%`;
    }, { once: true });
  }, scale);
  await page.goto('/#jobs');
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe(`${16 * scale}px`);
}

async function assertTime(locator, value, text) {
  await locator.scrollIntoViewIfNeeded();
  await expect(locator).toHaveAttribute('datetime', value);
  await expect(locator).toContainText(text);
  await expect(locator).toHaveAttribute('title', /^Posted /);
  await expect(locator).toHaveAttribute('aria-label', /^Posted /);
  const geometry = await locator.evaluate(element => {
    const box = element.getBoundingClientRect(), range = document.createRange();
    range.selectNodeContents(element);
    return { contained: [...range.getClientRects()].every(rect => !rect.width || (
      rect.left >= box.left - 1 && rect.right <= box.right + 1
      && rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1)),
    mainOverflow: document.querySelector('main').scrollWidth - document.querySelector('main').clientWidth };
  });
  expect(geometry.contained).toBe(true);
  expect(geometry.mainOverflow).toBeLessThanOrEqual(1);
}

async function assertContext(locator, absolute, relative = null) {
  await expect(locator).toHaveAttribute('title', `Posted ${absolute}`);
  await expect(locator).toHaveAttribute('aria-label', relative ? `${relative}; Posted ${absolute}` : `Posted ${absolute}`);
}

const appliedSession = page => page.evaluate(() => sessionStorage.getItem('job-browser-applied-scope:v1'));

for (const [width, scale] of [[1366, 1], [320, 2]]) {
  test(`supplied posting date forms retain native inspect/return at ${width}px ${scale * 100}%`, async ({ page, routes }, testInfo) => {
    const records = new Map(), calls = [], commands = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const roots = cases.map((entry, index) => {
      const detail = { ...fixture.job_detail, id: `posting-${index}`, title: `Posting ${entry.label}`,
        company_name: 'Date evidence company', posted_date: entry.value };
      const peer = { ...detail, id: `peer-${index}`, title: `Posting peer ${entry.label}` };
      records.set(detail.id, detail); records.set(peer.id, peer);
      return { ...entry, detail, peer };
    });
    await routes.route(/https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      calls.push({ path, method: request.method() });
      const readPost = ['/api/jobs/search', '/api/jobs/search/facets'].includes(path);
      if (request.method() !== 'GET' && !(request.method() === 'POST' && readPost)) {
        commands.push(path); await route.fulfill({ status: 405, json: { detail: 'Read-only date check' } }); return;
      }
      let payload;
      if (path === '/api/capabilities') payload = { search: { lexical: { available: true } }, recommendations: { similar_jobs: { available: true } } };
      else if (path === '/api/jobs/filters') payload = fixture.job_filters;
      else if (path === '/api/jobs/search/facets') payload = { sources: [], employment_types: [], source_classifications: [] };
      else if (path === '/api/jobs/search') payload = { ...fixture.job_search, jobs: roots.map(value => value.detail),
        total: roots.length, total_pages: 1, applied_scope: request.postDataJSON().scope, facets: null };
      else if (path.endsWith('/similar')) {
        const id = path.split('/')[3], index = id.split('-')[1];
        payload = { result_source: 'similarity', recommendations: id.startsWith('posting-') ? [records.get(`peer-${index}`)] : [] };
      } else payload = records.get(path.split('/')[3]);
      expect(payload).toBeTruthy();
      await route.fulfill({ json: payload });
    });
    await layout(page, width, scale);
    expect(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe(testInfo.project.use.timezoneId);
    await expect(page.locator('.job-card')).toHaveCount(roots.length);
    const draft = page.getByPlaceholder('Search Job Description...');
    await draft.fill('Posting');
    await page.getByRole('button', { name: 'New search', exact: true }).click();
    await expect(page.getByText('1 applied layers', { exact: true })).toBeVisible();
    const session = await appliedSession(page);
    expect(JSON.parse(session).scope.layers[0].text_expression).toBe('Posting');
    await draft.fill('unapplied date draft');
    const hash = await page.evaluate(() => location.hash);
    const searchCount = calls.filter(value => value.path === '/api/jobs/search').length;
    for (const entry of roots) {
      const card = page.getByRole('article', { name: `${entry.detail.title} at Date evidence company`, exact: true });
      if (entry.date) {
        await assertTime(card.locator('.meta-item-date time'), entry.value, `Posted ${entry.date}`);
        await assertContext(card.locator('time'), entry.absolute);
      }
      else if (entry.value) await expect(card.locator('.meta-item-date')).toHaveText('Posted date unavailable');
      else await expect(card.locator('.meta-item-date')).toHaveCount(0);
      const opener = card.getByRole('button', { name: `View ${entry.detail.title} at Date evidence company`, exact: true });
      await opener.focus(); await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog');
      const role = dialog.getByRole('region', { name: 'Role Evidence', exact: true });
      const related = dialog.getByRole('article');
      await expect(dialog.getByRole('heading', { name: entry.detail.title, exact: true })).toBeVisible();
      await expect(related).toHaveCount(1);
      if (entry.date) {
        await assertTime(role.locator('time'), entry.value, entry.full);
        await assertTime(related.locator('time'), entry.value, entry.full);
        const relative = entry.full === 'Posted 1 day ago' ? entry.full : null;
        await assertContext(role.locator('time'), entry.absolute, relative);
        await assertContext(related.locator('time'), entry.absolute, relative);
        if (!/[Z]|[+-]\d\d:\d\d$/.test(entry.value)) {
          await expect(role.locator('time')).not.toContainText('HKT');
          await expect(role.locator('time')).not.toContainText('days ago');
        }
        if (entry.label === 'calendar') await expect(role.locator('time')).not.toContainText('00:00');
        if (entry.label === 'future') await expect(role.locator('time')).not.toContainText('Posted today');
      } else {
        await expect(role).toContainText('Posted date unavailable');
        await expect(related).toContainText('Posted date unavailable');
        await expect(dialog.locator('time')).toHaveCount(0);
      }
      await related.getByRole('button', { name: `View details for ${entry.peer.title} at Date evidence company` }).click();
      await expect(dialog.getByRole('heading', { name: entry.peer.title, exact: true })).toBeVisible();
      if (entry.date) await assertTime(role.locator('time'), entry.value, entry.full);
      await dialog.getByRole('button', { name: `Back to ${entry.detail.title}` }).click();
      await expect(dialog.getByRole('heading', { name: entry.detail.title, exact: true })).toBeVisible();
      await expect(related.getByRole('button')).toBeFocused();
      await dialog.getByRole('button', { name: 'Refresh job details', exact: true }).click();
      await expect(dialog.getByRole('heading', { name: entry.detail.title, exact: true })).toBeVisible();
      if (entry.date) await assertTime(role.locator('time'), entry.value, entry.full);
      if (entry.label === 'naive') {
        await role.locator('time').scrollIntoViewIfNeeded();
        await page.screenshot({ path: `/tmp/posting-date-oct9m-${testInfo.project.name}-${width}.png` });
      }
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0); await expect(opener).toBeFocused();
      await expect(draft).toHaveValue('unapplied date draft');
      expect(await page.evaluate(() => location.hash)).toBe(hash);
      expect(await appliedSession(page)).toBe(session);
    }
    expect(calls.filter(value => value.path === '/api/jobs/search')).toHaveLength(searchCount);
    expect(commands).toEqual([]); expect(errors).toEqual([]);
  });

  test(`actual PostgreSQL posting calendars retain native inspect/return at ${width}px ${scale * 100}%`, async ({ page, request, routes }, testInfo) => {
    test.skip(!api, 'Requires explicitly prepared posting_date_smoke_api.py');
    const get = async path => {
      const response = await request.get(`${api}${path}`); expect(response.ok()).toBeTruthy(); return response.json();
    };
    expect((await get('/health')).service).toBe('job-detail-evidence-smoke-api');
    const before = await get('/api/test/posting-state');
    expect(Object.keys(before.identities)).toHaveLength(5);
    expect(before.submitted_postings).toEqual({ 'calendar-midnight': '2026-03-08',
      'late-clock': '2026-07-15T23:59:59.123456', 'leap-day': '2024-02-29T00:00:00',
      'first-year': '0001-01-01T00:00:00', undated: null });
    const expected = {
      'calendar-midnight': ['2026-03-08T00:00:00', '8 Mar 2026', '8 Mar 2026, 12:00 am (timezone not supplied)'],
      'late-clock': ['2026-07-15T23:59:59.123456', '15 Jul 2026', '15 Jul 2026, 11:59 pm (timezone not supplied)'],
      'leap-day': ['2024-02-29T00:00:00', '29 Feb 2024', '29 Feb 2024, 12:00 am (timezone not supplied)'],
      'first-year': ['0001-01-01T00:00:00', '1 Jan 1', '1 Jan 1, 12:00 am (timezone not supplied)'],
      'undated': [null, null],
    };
    const calls = [], commands = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/https?:\/\/[^/]+\/api\//, async route => {
      const req = route.request(), path = new URL(req.url()).pathname;
      calls.push({ path, method: req.method() });
      if (req.method() !== 'GET' && !(req.method() === 'POST' && ['/api/jobs/search', '/api/jobs/search/facets'].includes(path))) {
        commands.push(path); await route.fulfill({ status: 405, json: { detail: 'Read-only PostgreSQL date check' } }); return;
      }
      const response = await route.fetch({ url: `${api}${path}${new URL(req.url()).search}`, maxRetries: 0 });
      await route.fulfill({ response });
    });
    await layout(page, width, scale);
    expect(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe(testInfo.project.use.timezoneId);
    await page.getByPlaceholder('Search Job Description...').fill('Posting timezone calendar');
    await page.getByRole('button', { name: 'New search', exact: true }).click();
    await expect(page.locator('.job-card')).toHaveCount(5);
    await expect(page.getByText('1 applied layers', { exact: true })).toBeVisible();
    const session = await appliedSession(page);
    expect(JSON.parse(session).scope.layers[0].text_expression).toBe('Posting timezone calendar');
    const draft = page.getByPlaceholder('Search Job Description...');
    await draft.fill('unapplied PostgreSQL date draft');
    const hash = await page.evaluate(() => location.hash);
    const searchCount = calls.filter(value => value.path === '/api/jobs/search').length;
    for (const [label, [value, date, absolute]] of Object.entries(expected)) {
      const detail = await get(`/api/jobs/${before.identities[label]}`);
      expect(detail.posted_date).toBe(value);
      const title = `Evidence posting ${label}`;
      const card = page.getByRole('article', { name: `${title} at Manual Evidence Company`, exact: true });
      if (date) {
        await assertTime(card.locator('.meta-item-date time'), value, `Posted ${date}`);
        await assertContext(card.locator('time'), absolute);
      } else await expect(card.locator('.meta-item-date')).toHaveCount(0);
      const opener = card.getByRole('button', { name: `View ${title} at Manual Evidence Company`, exact: true });
      await opener.focus(); await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog'), role = dialog.getByRole('region', { name: 'Role Evidence', exact: true });
      await expect(dialog.getByRole('heading', { name: title, exact: true })).toBeVisible();
      if (date) {
        await assertTime(role.locator('time'), value, `Posted ${date}`);
        await assertContext(role.locator('time'), absolute);
        await expect(role.locator('time')).toContainText('timezone not supplied');
        await expect(role.locator('time')).not.toContainText('HKT');
      } else await expect(role).toContainText('Posted date unavailable');
      const similar = await get(`/api/jobs/${before.identities[label]}/similar`);
      expect(similar.result_source).toBe('ai_ranked');
      expect(similar.recommendations).toHaveLength(1);
      const peer = similar.recommendations[0];
      const peerLabel = Object.keys(before.identities).find(key => before.identities[key] === peer.id);
      const [peerValue, peerDate, peerAbsolute] = expected[peerLabel];
      expect(peer.posted_date).toBe(peerValue);
      const related = dialog.getByRole('article');
      await expect(related).toHaveCount(1);
      if (peerDate) {
        await assertTime(related.locator('time'), peerValue, `Posted ${peerDate}`);
        await assertContext(related.locator('time'), peerAbsolute);
      } else await expect(related).toContainText('Posted date unavailable');
      await related.getByRole('button', { name: `View details for ${peer.title} at Manual Evidence Company` }).click();
      await expect(dialog.getByRole('heading', { name: peer.title, exact: true })).toBeVisible();
      if (peerDate) await assertTime(role.locator('time'), peerValue, `Posted ${peerDate}`);
      await dialog.getByRole('button', { name: `Back to ${title}` }).click();
      await expect(dialog.getByRole('heading', { name: title, exact: true })).toBeVisible();
      await expect(related.getByRole('button')).toBeFocused();
      await dialog.getByRole('button', { name: 'Refresh job details', exact: true }).click();
      await expect(dialog.getByRole('heading', { name: title, exact: true })).toBeVisible();
      if (date) await assertTime(role.locator('time'), value, `Posted ${date}`);
      if (label === 'late-clock') {
        await role.locator('time').scrollIntoViewIfNeeded();
        await page.screenshot({ path: `/tmp/posting-date-oct9m-pg-${testInfo.project.name}-${width}.png` });
      }
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0); await expect(opener).toBeFocused();
      await expect(draft).toHaveValue('unapplied PostgreSQL date draft');
      expect(await page.evaluate(() => location.hash)).toBe(hash);
      expect(await appliedSession(page)).toBe(session);
    }
    expect(calls.filter(value => value.path === '/api/jobs/search')).toHaveLength(searchCount);
    expect(commands).toEqual([]); expect(errors).toEqual([]);
    expect(await get('/api/test/posting-state')).toEqual(before);
  });
}
