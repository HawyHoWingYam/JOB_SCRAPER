import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { JOB_BROWSER_SESSION_KEY } from '../src/components/jobBrowserSessionStorage';
import { mkdir, writeFile } from 'node:fs/promises';

const api = process.env.BROWSER_DRAFT_READ_API;
const evidenceDir = process.env.BROWSER_DRAFT_EVIDENCE_DIR;
const layouts = [1366, 760, 320].flatMap(width => [1, 2].map(scale => ({ width, scale, forced: false })));
layouts.push({ width: 320, scale: 2, forced: true });

async function harness(page, routes, { width, scale, forced = false }) {
  test.skip(!api, 'Requires explicit actual read-only API.');
  expect(new URL(api).origin).toBe('http://127.0.0.1:8000');
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
    document.documentElement.style.fontSize = `${scale * 100}%`;
  }, { once: true }), scale);
  if (forced) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  const reads = [], commands = [], gates = [], errors = [];
  let selected;
  page.on('pageerror', error => errors.push(error.message));
  await routes.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (request.method() !== 'GET' && !(request.method() === 'POST' && ['/api/jobs/search', '/api/jobs/search/facets'].includes(path))) {
      commands.push(path); await route.abort(); return;
    }
    const plan = path === '/api/jobs/search' ? selected : null;
    if (plan) selected = null;
    const response = await route.fetch({ maxRetries: 0 });
    expect([200, 422]).toContain(response.status());
    const payload = await response.json();
    const item = { path, method: request.method(), request: request.postData() ? request.postDataJSON() : null,
      status: response.status(), payload, delivery: plan?.failure ? 'controlled503' : 'actual' };
    reads.push(item);
    if (plan) { plan.item = item; await plan.gate; }
    if (plan?.failure) await route.fulfill({ status: 503, json: { detail: 'Controlled draft delivery unavailable' } });
    else await route.fulfill({ response });
  });
  const input = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
  const searches = () => reads.filter(item => item.path === '/api/jobs/search');
  const ready = () => expect(input).not.toHaveAttribute('readonly', '');
  const arm = (failure = false) => {
    const plan = { failure }; plan.gate = new Promise(resolve => { plan.release = resolve; });
    selected = plan; gates.push(plan); return plan;
  };
  return { reads, commands, errors, input, searches, ready, arm,
    cleanup: () => gates.forEach(plan => plan.release()) };
}

async function record(page, label, config) {
  const data = await page.locator('.query-console').evaluate(region => {
    const main = document.querySelector('#main-content'), bounds = [], split = [];
    const controls = [...region.querySelectorAll('.query-action-row button,.clear-search-btn')].filter(e => e.getClientRects().length).map(element => {
      const rect = element.getBoundingClientRect(), css = getComputedStyle(element), walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode, range = document.createRange(); if (!node.textContent.trim()) continue;
        range.selectNodeContents(node);
        for (const line of range.getClientRects()) if (line.width && (line.left < rect.left - 1 || line.right > rect.right + 1)) bounds.push(node.textContent);
        for (const word of node.textContent.matchAll(/[A-Za-z]{4,}/g)) {
          range.setStart(node, word.index); range.setEnd(node, word.index + word[0].length);
          if ([...range.getClientRects()].filter(r => r.width && r.height).length > 1) split.push(word[0]);
        }
      }
      return { text: element.getAttribute('aria-label') || element.textContent.trim(), width: rect.width, height: rect.height,
        font: parseFloat(css.fontSize), busy: element.getAttribute('aria-busy'), background: css.backgroundColor, color: css.color,
        focused: element === document.activeElement, outline: css.outlineStyle, outlineWidth: parseFloat(css.outlineWidth) };
    });
    return { mainWidth: main.clientWidth, mainScroll: main.scrollWidth, documentScroll: document.documentElement.scrollWidth,
      activeTag: document.activeElement.tagName, activeLabel: document.activeElement.getAttribute('aria-label') || document.activeElement.textContent.trim(),
      controls, bounds, split };
  });
  expect(data.mainScroll).toBeLessThanOrEqual(data.mainWidth + 1); expect(data.documentScroll).toBeLessThanOrEqual(config.width);
  expect(data.bounds).toEqual([]); expect(data.split).toEqual([]);
  for (const control of data.controls) {
    expect(control.width).toBeGreaterThanOrEqual(44); expect(control.height).toBeGreaterThanOrEqual(44);
    if (control.text !== 'Clear draft text') expect(control.font).toBe(14 * config.scale);
    if (control.focused) { expect(control.outline).toBe('solid'); expect(control.outlineWidth).toBeGreaterThanOrEqual(2); }
  }
  if (evidenceDir) {
    await mkdir(evidenceDir, { recursive: true }); const suffix = `${config.width}-${config.scale}${config.forced ? '-forced' : ''}`;
    await writeFile(`${evidenceDir}/${label}-${suffix}.json`, JSON.stringify(data, null, 2) + '\n');
    await page.screenshot({ path: `${evidenceDir}/${label}-${suffix}.png` });
  }
}

for (const config of layouts) test(`actual draft clear and search actions retain focus at ${config.width}px ${config.scale * 100}%${config.forced ? ' system colors' : ''}`, async ({ page, routes }) => {
  const h = await harness(page, routes, config), input = h.input;
  try {
    await page.goto('/#jobs'); await h.ready(); await expect(page.locator('.job-card')).toHaveCount(24);
    await input.fill('Python'); const clear = page.getByRole('button', { name: 'Clear draft text', exact: true });
    await clear.focus(); await record(page, 'clear-ready', config);
    const initial = h.searches().length; await page.keyboard.press('Enter');
    await expect(input).toBeFocused(); await expect(input).toHaveValue(''); expect(h.searches()).toHaveLength(initial);
    await input.fill('Python'); let plan = h.arm(); const start = page.getByRole('button', { name: 'New search', exact: true });
    await start.click(); await expect.poll(() => Boolean(plan.item)).toBe(true);
    await expect(start).toBeFocused(); await expect(start).toHaveAttribute('aria-busy', 'true'); await expect(input).toHaveAttribute('readonly', '');
    const pendingCalls = h.searches().length; await start.click(); await page.keyboard.press('Enter'); await page.keyboard.press('Space');
    expect(h.searches()).toHaveLength(pendingCalls); await record(page, 'new-pending', config);
    plan.release(); await h.ready(); await expect(start).toBeFocused(); await expect(page.getByRole('group', { name: 'Layer 1', exact: true })).toContainText('Python');
    await expect(page.locator('.query-console-results strong').first()).toHaveText(plan.item.payload.total.toLocaleString());
    const applied = await page.evaluate(key => sessionStorage.getItem(key), JOB_BROWSER_SESSION_KEY);
    await input.fill('Later draft'); const beforeDiscard = h.searches().length;
    await page.getByRole('button', { name: 'Discard draft', exact: true }).click(); await expect(input).toBeFocused();
    expect(h.searches()).toHaveLength(beforeDiscard); expect(await page.evaluate(key => sessionStorage.getItem(key), JOB_BROWSER_SESSION_KEY)).toBe(applied);
    await input.fill('Python'); plan = h.arm(); const narrow = page.getByRole('button', { name: 'Narrow current results', exact: true });
    await narrow.click(); await expect.poll(() => Boolean(plan.item)).toBe(true); await expect(narrow).toBeFocused();
    await record(page, 'narrow-pending', config); const rootId = plan.item.request.scope.layers[0].client_id;
    plan.release(); await h.ready(); await expect(input).toBeFocused(); await expect(page.getByRole('group', { name: 'Layer 2', exact: true })).toBeVisible();
    expect(plan.item.payload.applied_scope.layers).toHaveLength(2);
    await page.getByRole('group', { name: 'Layer 2', exact: true }).getByRole('button', { name: 'Edit layer', exact: true }).click();
    await input.fill('Java'); plan = h.arm(); const save = page.getByRole('button', { name: 'Apply layer changes', exact: true });
    await save.click(); await expect.poll(() => Boolean(plan.item)).toBe(true); await expect(save).toBeFocused(); await record(page, 'edit-pending', config);
    expect(plan.item.request.scope.layers).toHaveLength(2); expect(plan.item.request.scope.layers[0].client_id).toBe(rootId);
    const editedId = plan.item.request.scope.layers[1].client_id;
    plan.release(); await h.ready(); await expect(input).toBeFocused();
    expect(plan.item.payload.applied_scope.layers[1].client_id).toBe(editedId);
    await expect(page.getByRole('group', { name: 'Layer 2', exact: true })).toContainText('Java');
    await input.fill('Python'); plan = h.arm(); await input.press('Enter'); await expect.poll(() => Boolean(plan.item)).toBe(true);
    await expect(input).toBeFocused(); const enterCalls = h.searches().length; await page.keyboard.type('blocked'); await page.keyboard.press('Enter');
    await expect(input).toHaveValue('Python'); expect(h.searches()).toHaveLength(enterCalls); await record(page, 'enter-pending', config);
    plan.release(); await h.ready(); await expect(input).toBeFocused(); expect(plan.item.request.scope.layers).toHaveLength(1);
    const rows = await page.locator('.job-card').allTextContents(); await input.fill('Java'); plan = h.arm(true); await start.click();
    await expect.poll(() => Boolean(plan.item)).toBe(true); await expect(start).toBeFocused(); plan.release(); await h.ready();
    await expect(page.getByRole('alert', { name: 'Job results read', exact: true })).toBeVisible(); await expect(start).toBeFocused();
    expect(await page.locator('.job-card').allTextContents()).toEqual(rows); await expect(input).toHaveValue('Java'); await record(page, 'failed-current', config);
    await page.getByRole('button', { name: 'Retry job results', exact: true }).click(); await h.ready();
    await expect(page.getByRole('group', { name: 'Layer 1', exact: true })).toContainText('Java');
    await input.fill('"Python'); await start.click(); await h.ready(); await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(input).toHaveValue('"Python'); await expect(start).toBeFocused();
    expect(h.searches().at(-1).status).toBe(422); await record(page, 'invalid-expression', config);
    expect(h.commands).toEqual([]); expect(h.errors).toEqual([]);
    if (evidenceDir) await writeFile(`${evidenceDir}/actual-${config.width}-${config.scale}${config.forced ? '-forced' : ''}.json`, JSON.stringify({ reads: h.reads, commands: h.commands, errors: h.errors }, null, 2) + '\n');
  } finally { h.cleanup(); }
});

for (const action of ['narrow', 'edit']) test(`actual ${action} completion preserves deliberate Tab to Filters at320px200%`, async ({ page, routes }) => {
  const config = { width: 320, scale: 2 }, h = await harness(page, routes, config);
  try {
    await page.goto('/#jobs'); await h.ready(); await h.input.fill('Python');
    await page.getByRole('button', { name: 'New search', exact: true }).click(); await h.ready();
    if (action === 'edit') await page.getByRole('button', { name: 'Edit layer', exact: true }).click();
    await h.input.fill('Java'); const plan = h.arm();
    const owner = page.getByRole('button', { name: action === 'edit' ? 'Apply layer changes' : 'Narrow current results', exact: true });
    await owner.click(); await expect.poll(() => Boolean(plan.item)).toBe(true); await expect(owner).toBeFocused();
    await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); const filters = page.getByRole('button', { name: 'Filters', exact: true });
    await expect(filters).toBeFocused(); plan.release(); await h.ready(); await expect(filters).toBeFocused();
    expect(h.commands).toEqual([]); expect(h.errors).toEqual([]);
  } finally { h.cleanup(); }
});

test('actual late edited search cannot move destination focus after departure', async ({ page, routes }) => {
  const h = await harness(page, routes, { width: 320, scale: 2 });
  try {
    await page.goto('/#jobs'); await h.ready(); await h.input.fill('Python');
    await page.getByRole('button', { name: 'New search', exact: true }).click(); await h.ready();
    await page.getByRole('button', { name: 'Edit layer', exact: true }).click(); await h.input.fill('Java'); const plan = h.arm();
    await page.getByRole('button', { name: 'Apply layer changes', exact: true }).click(); await expect.poll(() => Boolean(plan.item)).toBe(true);
    const destination = page.getByRole('navigation', { name: 'Main navigation', exact: true }).getByRole('button', { name: 'Dashboard', exact: true });
    await destination.click(); await expect(page).toHaveURL(/#dashboard$/); await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
    plan.release(); await routes.remove(); await expect(destination).toBeFocused(); await expect(page).toHaveURL(/#dashboard$/);
    expect(h.commands).toEqual([]); expect(h.errors).toEqual([]);
  } finally { h.cleanup(); }
});

for (const [tabs, label] of [[1, 'Narrow current results'], [2, 'Discard draft']]) for (const failure of [false, true]) {
  test(`actual pending Tab to ${label} settles into a usable control on ${failure ? 'failure' : 'success'}`, async ({ page, routes }) => {
    const h = await harness(page, routes, { width: 320, scale: 2 });
    try {
      await page.goto('/#jobs'); await h.ready(); await expect(page.locator('.job-card')).toHaveCount(24);
      await h.input.fill('Python'); const plan = h.arm(failure);
      await page.getByRole('button', { name: 'New search', exact: true }).click(); await expect.poll(() => Boolean(plan.item)).toBe(true);
      for (let i = 0; i < tabs; i++) await page.keyboard.press('Tab');
      const adjacent = page.getByRole('button', { name: label, exact: true }); await expect(adjacent).toBeFocused();
      plan.release(); await h.ready();
      await expect(failure && label === 'Discard draft' ? adjacent : h.input).toBeFocused();
      expect(h.commands).toEqual([]); expect(h.errors).toEqual([]);
      if (evidenceDir) await writeFile(`${evidenceDir}/adjacent-${tabs}-${failure ? 'failure' : 'success'}.json`, JSON.stringify({ reads: h.reads, focus: failure && label === 'Discard draft' ? label : 'Search Job Description', commands: h.commands, errors: h.errors }, null, 2) + '\n');
    } finally { h.cleanup(); }
  });
}

test('actual Source-route narrowing owns its accepted hash change and input handoff', async ({ page, routes }) => {
  const h = await harness(page, routes, { width: 320, scale: 2 });
  try {
    await page.goto('/#jobs?source_site=manual'); await h.ready(); await expect(page.getByRole('group', { name: 'Layer 1', exact: true })).toBeVisible();
    await h.input.fill('Python'); const plan = h.arm(); await page.getByRole('button', { name: 'Narrow current results', exact: true }).click();
    await expect.poll(() => Boolean(plan.item)).toBe(true); plan.release(); await h.ready(); await expect(h.input).toBeFocused();
    await expect(page).toHaveURL(/#jobs$/); await expect(page.getByRole('group', { name: 'Layer 2', exact: true })).toBeVisible();
    expect(plan.item.payload.applied_scope.layers[0].structured_filters.source_site).toBe('manual');
    expect(plan.item.payload.applied_scope.layers[1].text_expression).toBe('Python');
    expect(h.commands).toEqual([]); expect(h.errors).toEqual([]);
    if (evidenceDir) await writeFile(`${evidenceDir}/accepted-source-hash.json`, JSON.stringify({ reads: h.reads, commands: h.commands, errors: h.errors, focus: 'Search Job Description' }, null, 2) + '\n');
  } finally { h.cleanup(); }
});
