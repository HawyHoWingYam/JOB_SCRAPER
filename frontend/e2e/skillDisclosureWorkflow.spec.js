import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { test } from './routeLifecycle';

const fixture = JSON.parse(await readFile(new URL('../src/fixtures/job_intelligence_product_surfaces.json', import.meta.url)));
const actualAPI = process.env.SKILL_DISCLOSURE_READ_API;
const skillCode = 'backend.python.python';
const longSkills = ['C++', 'Java', 'Python', 'Observability/Release Engineering', '人工智能平台', 'Model Context Protocol', 'RAGFlow',
  'ExtremelyLongGovernedSkillIdentifierWithoutAnyWordBoundary'.repeat(3)];

function isReadRequest(request, path) {
  return request.method() === 'GET' || (request.method() === 'POST'
    && ['/api/jobs/search', '/api/jobs/search/facets'].includes(path));
}

async function browserContext(page) {
  return page.evaluate(() => ({ hash: window.location.hash,
    storage: Object.fromEntries(Object.keys(sessionStorage).sort().map(key => [key, sessionStorage.getItem(key)])) }));
}

for (const scale of [1, 2]) test(`native skill actions preserve token typography at ${scale * 100}%`, async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/e2e/fixtures/skillTagsHarness.html');
  await page.evaluate(scale => { document.documentElement.style.fontSize = `${scale * 100}%`; }, scale);
  const python = page.getByRole('button', { name: 'Python', exact: true });
  await expect(python).toBeVisible();
  const style = await python.evaluate(element => ({ fontSize: parseFloat(getComputedStyle(element).fontSize),
    fontWeight: getComputedStyle(element).fontWeight, height: element.getBoundingClientRect().height,
    fontFamily: getComputedStyle(element).fontFamily, parentFontFamily: getComputedStyle(element.parentElement).fontFamily }));
  expect(style.fontSize).toBe(14 * scale);
  expect(style.fontWeight).toBe('700');
  expect(style.fontFamily).toBe(style.parentFontFamily);
  expect(style.height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Tab');
  await expect(python).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'React', exact: true })).toBeFocused();
  await page.keyboard.press('Space');
  expect(await page.evaluate(() => window.skillTagActivations)).toEqual(['Python', 'React']);
  expect(errors).toEqual([]);
});

async function inspectSkills({ page, names, opener, width, scale, reads, testInfo }) {
  const draft = 'Unapplied skill review';
  await page.getByPlaceholder('Search Job Description...').fill(draft);
  const context = await browserContext(page);
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  const skills = dialog.getByRole('region', { name: 'Skills', exact: true });
  const jump = dialog.getByRole('navigation', { name: 'Job detail sections' }).getByRole('button', { name: 'Skills', exact: true });
  await jump.click();
  await expect(skills).toBeFocused();
  const more = skills.getByRole('button', { name: `+${names.length - 5} more`, exact: true });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await expect(skills.locator('.skill-tag')).toHaveText(names.slice(0, 5));
  // Wait until both existing detail reads finish before measuring no-read actions.
  await expect(dialog.getByRole('status').filter({ hasText: 'Loading related jobs' })).toHaveCount(0);
  const before = reads.length;
  await page.keyboard.press('Tab');
  await expect(more).toBeFocused();
  const geometry = await more.evaluate(element => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const content = element.closest('.modal-content');
    return { height: rect.height, width: rect.width, fontSize: parseFloat(style.fontSize),
      fontWeight: style.fontWeight, outlineStyle: style.outlineStyle, outlineWidth: style.outlineWidth,
      fontFamily: style.fontFamily, parentFontFamily: getComputedStyle(element.parentElement).fontFamily,
      contentClient: content.clientWidth, contentScroll: content.scrollWidth };
  });
  await testInfo.attach('skill-disclosure-geometry', { body: JSON.stringify({ width, scale, ...geometry }), contentType: 'application/json' });
  expect(geometry.height).toBeGreaterThanOrEqual(44);
  expect(geometry.width).toBeGreaterThanOrEqual(44);
  expect(geometry.fontSize).toBe(14 * scale);
  expect(geometry.fontWeight).toBe('700');
  expect(geometry.fontFamily).toBe(geometry.parentFontFamily);
  expect(geometry.outlineStyle).not.toBe('none');
  expect(parseFloat(geometry.outlineWidth)).toBeGreaterThan(0);
  expect(geometry.contentScroll).toBeLessThanOrEqual(geometry.contentClient + 1);
  await page.keyboard.press('Enter');
  await expect(skills.locator('.skill-tag')).toHaveText(names);
  const less = skills.getByRole('button', { name: 'Show less', exact: true });
  await expect(less).toBeFocused();
  await expect(less).toHaveAttribute('aria-expanded', 'true');
  expect(await skills.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await page.keyboard.press('Space');
  await expect(more).toBeFocused();
  await expect(skills.locator('.skill-tag')).toHaveText(names.slice(0, 5));
  expect(reads).toHaveLength(before);
  expect(await browserContext(page)).toEqual(context);
  await dialog.getByRole('button', { name: 'Close job details' }).click();
  await expect(opener).toBeFocused();
  await expect(page.getByPlaceholder('Search Job Description...')).toHaveValue(draft);
  expect(reads).toHaveLength(before);
  expect(await browserContext(page)).toEqual(context);
}

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`controlled skill disclosure preserves keyboard return at ${width}px ${scale * 100}%`, async ({ page, routes }, testInfo) => {
    const reads = [], blocked = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true }), scale);
    await routes.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      reads.push({ path, method: request.method(), body: request.postDataJSON() });
      if (!isReadRequest(request, path)) {
        blocked.push({ method: request.method(), path }); await route.abort(); return;
      }
      let payload;
      if (path === '/api/jobs/search') payload = { ...fixture.job_search, facets: null, applied_scope: request.postDataJSON().scope };
      else if (path === '/api/jobs/search/facets') payload = { sources: [], employment_types: [], source_classifications: [] };
      else if (path === '/api/capabilities') payload = { search: { semantic: { available: false }, hybrid: { available: false } } };
      else if (path.endsWith('/similar')) payload = { recommendations: [], result_source: 'similarity' };
      else if (path === `/api/jobs/${fixture.job_detail.id}`) payload = { ...fixture.job_detail,
        skill_state: { ...fixture.job_detail.skill_state, skills: longSkills.map((name, index) => ({ code: `skill-${index}`, name })) } };
      else { blocked.push({ method: request.method(), path }); await route.abort(); return; }
      await route.fulfill({ json: payload });
    });
    await page.goto('/#jobs');
    const opener = page.getByRole('button', { name: 'View Platform Engineer at Fixture Company', exact: true });
    await expect(opener).toBeVisible();
    const submitted = reads.find(item => item.path === '/api/jobs/search').body;
    expect(submitted.scope).toEqual({ layers: [] });
    await inspectSkills({ page, names: longSkills, opener, width, scale, reads, testInfo });
    expect(blocked).toEqual([]);
    expect(errors).toEqual([]);
  });

  test(`actual governed skills preserve inspect return at ${width}px ${scale * 100}%`, async ({ page, routes, request }, testInfo) => {
    test.skip(!actualAPI, 'Requires explicit read-only API corpus containing a Job with more than five governed skills');
    const search = await request.post(`${actualAPI}/api/jobs/search`, { data: {
      scope: { layers: [{ client_id: 'root', text_expression: '', structured_filters: { skill_ids: [skillCode] } }] },
      retrieval_mode: 'lexical', page: 1, page_size: 24, include_facets: false,
    } });
    expect(search.ok()).toBe(true);
    let chosen;
    for (const job of (await search.json()).jobs) {
      const response = await request.get(`${actualAPI}/api/jobs/${job.id}`);
      expect(response.ok()).toBe(true);
      const detail = await response.json();
      if (detail.job_intelligence_availability?.skills?.available && detail.skill_state.skills.length > 5) {
        chosen = { job, detail }; break;
      }
    }
    expect(chosen, 'Actual governed Job with a disclosure control').toBeDefined();
    const reads = [], blocked = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true }), scale);
    await routes.route(url => url.pathname.startsWith('/api/'), async route => {
      const req = route.request(), url = new URL(req.url());
      reads.push({ path: url.pathname, method: req.method(), body: req.postDataJSON() });
      if (!isReadRequest(req, url.pathname)) {
        blocked.push({ method: req.method(), path: url.pathname }); await route.abort(); return;
      }
      if (url.pathname.endsWith('/similar')) {
        await route.fulfill({ json: { recommendations: [], result_source: 'similarity' } }); return;
      }
      const response = await route.fetch({ url: `${actualAPI}${url.pathname}${url.search}`, maxRetries: 0 });
      await route.fulfill({ response });
    });
    await page.goto(`/#jobs?skill_ids=${encodeURIComponent(skillCode)}`);
    const opener = page.getByRole('button', { name: `View ${chosen.job.title} at ${chosen.job.company_name}`, exact: true });
    await expect(opener).toBeVisible();
    const submitted = reads.find(item => item.path === '/api/jobs/search').body;
    expect(submitted.scope.layers).toHaveLength(1);
    expect(submitted.scope.layers[0].text_expression).toBe('');
    expect(submitted.scope.layers[0].structured_filters.skill_ids).toEqual([skillCode]);
    await inspectSkills({ page, names: chosen.detail.skill_state.skills.map(skill => skill.name), opener, width, scale, reads, testInfo });
    const after = await request.get(`${actualAPI}/api/jobs/${chosen.job.id}`);
    expect(after.ok()).toBe(true);
    expect(await after.json()).toEqual(chosen.detail);
    expect(blocked).toEqual([]);
    expect(errors).toEqual([]);
  });
}
