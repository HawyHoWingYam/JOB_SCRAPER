import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const api = process.env.COMPANY_LITERAL_API;
const artifacts = process.env.COMPANY_LITERAL_EVIDENCE_DIR;
const target = 'Literal_Name%\\Company 中文';
const layouts = [[1366, 1], [1366, 2], [760, 1], [760, 2], [320, 1], [320, 2], [320, 2, true]];
const readPosts = new Set(['/api/jobs/search', '/api/jobs/search/facets']);

async function setup(page, request, routes, width, scale, forced = false) {
  if (!api || !artifacts) throw Error('Use the guarded literal Company search runner');
  await mkdir(artifacts, { recursive: true });
  await page.setViewportSize({ width, height: 900 });
  if (forced) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
    document.documentElement.style.fontSize = `${16 * scale}px`;
  }, { once: true }), scale);
  const calls = [], errors = [], posts = [], lookups = [];
  let failLookup = false;
  page.on('pageerror', error => errors.push(error.message));
  await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
    const req = route.request(), url = new URL(req.url()), endpoint = url.pathname + url.search;
    calls.push({ method: req.method(), endpoint });
    if (req.method() !== 'GET' && !(req.method() === 'POST' &&
      (url.pathname === '/api/jobs/manual' || readPosts.has(url.pathname)))) {
      throw Error('Unexpected command during Company name search');
    }
    const response = await route.fetch({ url: api + endpoint, maxRetries: 0 });
    expect(response.status()).toBe(200);
    if (url.pathname === '/api/companies' && url.searchParams.get('projection') === 'lookup') {
      const body = await response.json();
      for (const item of body.items) expect(Object.keys(item).sort()).toEqual(['id', 'location', 'name']);
      lookups.push({ endpoint, body, bytes: (await response.body()).length });
      if (failLookup) {
        await route.fulfill({ status: 503, json: { detail: 'Controlled Company lookup delivery failure' } });
        return;
      }
    }
    if (req.method() === 'POST' && url.pathname === '/api/jobs/manual') {
      posts.push({ payload: req.postDataJSON(), key: req.headers()['idempotency-key'], result: await response.json() });
    }
    await route.fulfill({ response });
  });
  const state = async () => {
    const response = await request.get(api + '/api/test/literal-company-state');
    expect(response.status()).toBe(200); return response.json();
  };
  return { calls, errors, posts, lookups, state, setLookupFailure: value => { failLookup = value; } };
}

for (const owner of ['browsing', 'picker']) {
  test(`Literal Company baseline ${owner}`, async ({ page, request, routes }, info) => {
    const f = await setup(page, request, routes, 1366, 1);
    try {
      if (owner === 'browsing') {
        await page.goto('/#companies'); await page.getByLabel('Status', { exact: true }).selectOption('all');
        await page.getByRole('textbox', { name: 'Search companies', exact: true }).fill(target);
        await page.getByRole('button', { name: 'Search', exact: true }).click();
        await expect(page.getByRole('button', { name: `Open details for ${target}`, exact: true })).toBeVisible();
        await expect(page.locator('.company-card')).toHaveCount(1);
      } else {
        await page.goto('/#add-job');
        await page.getByRole('combobox', { name: 'Search Company', exact: true }).fill(target);
        const options = page.getByRole('listbox', { name: 'Company suggestions' }).getByRole('option');
        await expect(options.filter({ hasText: target })).toBeVisible();
        await expect(options).toHaveCount(1);
      }
      expect(f.errors).toEqual([]); expect(f.posts).toEqual([]);
    } finally {
      await page.screenshot({ path: path.join(artifacts, `${info.project.name}-baseline-${owner}.png`) });
      await writeFile(path.join(artifacts, `${info.project.name}-baseline-${owner}.json`), JSON.stringify({ calls: f.calls, errors: f.errors, posts: f.posts }, null, 2));
    }
  });
}

for (const [width, scale, forced = false] of layouts) {
  test(`Literal Company workflow ${width}px ${scale * 100}%${forced ? ' forced' : ''}`, async ({ page, request, routes }, info) => {
    const f = await setup(page, request, routes, width, scale, forced);
    const before = await f.state(); expect(Object.keys(before.tables)).toHaveLength(44);
    await page.goto('/#companies'); await page.getByLabel('Status', { exact: true }).selectOption('all');
    const search = page.getByRole('textbox', { name: 'Search companies', exact: true });
    await search.fill(target); await search.press('Enter');
    const opener = page.getByRole('button', { name: `Open details for ${target}`, exact: true });
    await expect(opener).toBeVisible(); await expect(page.locator('.company-card')).toHaveCount(1);
    const geometry = await search.evaluate(input => ({ font: getComputedStyle(input).fontSize,
      main: [document.querySelector('main').clientWidth, document.querySelector('main').scrollWidth] }));
    expect(geometry.font).toBe(`${14 * scale}px`); expect(geometry.main[1]).toBeLessThanOrEqual(geometry.main[0] + 1);
    await opener.click(); const companyDialog = page.getByRole('dialog');
    await expect(companyDialog).toContainText(target); await expect(companyDialog).toContainText('Saved literal Company description');
    await page.keyboard.press('Escape'); await expect(opener).toBeFocused();
    expect((await f.state()).tables).toEqual(before.tables);
    await page.getByRole('button', { name: 'Add Job', exact: true }).click();
    const title = `Literal Company role ${info.project.name} ${width} ${scale}${forced ? ' forced' : ''}`;
    await page.getByLabel('Job Title *', { exact: true }).fill(title);
    const picker = page.getByRole('combobox', { name: 'Search Company', exact: true });
    await picker.fill('absent%_');
    await expect(page.getByRole('status', { name: 'Company search results' })).toContainText('No company suggestions found');
    const options = page.getByRole('listbox', { name: 'Company suggestions' }).getByRole('option');
    f.setLookupFailure(true); await picker.fill(target);
    await expect(page.getByRole('alert', { name: 'Company search read error' })).toContainText('Controlled Company lookup delivery failure');
    await expect(page.getByLabel('Job Title *', { exact: true })).toHaveValue(title);
    expect(f.posts).toEqual([]);
    const failedLookup = f.lookups.at(-1);
    f.setLookupFailure(false);
    const retry = page.getByRole('button', { name: 'Retry company search', exact: true });
    await retry.focus(); await page.keyboard.press('Enter'); await expect(options).toHaveCount(1);
    await expect(picker).toBeFocused();
    expect(f.lookups.at(-1).endpoint).toBe(failedLookup.endpoint);
    const query = new URL(f.lookups.at(-1).endpoint, api).searchParams;
    expect(query.get('q')).toBe(target); expect(query.get('projection')).toBe('lookup');
    expect(query.get('status')).toBe('all'); expect(query.get('page')).toBe('1'); expect(query.get('page_size')).toBe('10');
    await expect(options).toContainText(target);
    await picker.press('ArrowDown'); await picker.press('Enter'); await expect(picker).toBeFocused();
    await expect(page.locator('.add-job-selected-company')).toHaveText(`Selected: ${target}`);
    const pickerGeometry = await picker.evaluate(input => ({ font: getComputedStyle(input).fontSize,
      main: [document.querySelector('main').clientWidth, document.querySelector('main').scrollWidth] }));
    expect(pickerGeometry.font).toBe(`${14 * scale}px`); expect(pickerGeometry.main[1]).toBeLessThanOrEqual(pickerGeometry.main[0] + 1);
    expect((await f.state()).tables).toEqual(before.tables);
    await page.getByRole('button', { name: 'Add Job', exact: true }).last().click();
    await expect(page.getByRole('status').filter({ hasText: `Job “${title}” was added successfully.` })).toBeVisible();
    expect(f.posts).toHaveLength(1); const post = f.posts[0];
    expect(post.key).toBeTruthy(); expect(post.payload.company).toEqual({ mode: 'existing', company_id: before.target.id });
    expect(post.result.company_id).toBe(before.target.id); expect(post.result.title).toBe(title);
    const saved = await request.get(api + `/api/jobs/${post.result.id}`); expect(saved.status()).toBe(200);
    expect((await saved.json()).company_name).toBe(target);
    await page.getByRole('link', { name: 'Browse jobs', exact: true }).click();
    const card = page.getByRole('article', { name: `${title} at ${target}`, exact: true });
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: `View ${title} at ${target}`, exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText(title); await expect(page.getByRole('dialog')).toContainText(target);
    await page.keyboard.press('Escape'); await page.reload(); await expect(card).toBeVisible();
    const after = await f.state(); const changed = Object.keys(before.tables).filter(name => JSON.stringify(before.tables[name]) !== JSON.stringify(after.tables[name]));
    expect(changed.sort()).toEqual(['jobs', 'manual_job_evidence', 'manual_job_mutation_receipts']);
    for (const name of changed) expect(after.tables[name].rows).toBe(before.tables[name].rows + 1);
    expect(after.jobs.find(job => job.id === post.result.id)).toEqual({ id: post.result.id, title, company_id: before.target.id });
    expect(f.errors).toEqual([]);
    expect(f.calls.filter(call => call.method !== 'GET' && !readPosts.has(call.endpoint)))
      .toEqual([{ method: 'POST', endpoint: '/api/jobs/manual' }]);
    const stem = `${info.project.name}-${width}-${scale}${forced ? '-forced' : ''}`;
    await page.screenshot({ path: path.join(artifacts, `${stem}.png`) });
    await writeFile(path.join(artifacts, `${stem}-result.json`), JSON.stringify({ before, after, calls: f.calls, errors: f.errors,
      post, lookups: f.lookups, width, scale, forced, geometry, pickerGeometry }, null, 2));
  });
}
