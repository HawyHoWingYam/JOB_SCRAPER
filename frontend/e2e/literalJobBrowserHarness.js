import { expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { test } from './routeLifecycle';
import { expectWholeWords } from './textGeometryAssertions';

const api = process.env.LAYER_FOCUS_API;
const evidenceDir = process.env.LAYER_FOCUS_EVIDENCE_DIR;
const sessionKey = 'job-browser-applied-scope:v1';
export const initialScope = { layers: [
  { client_id: 'literal-root', text_expression: 'snake_case', structured_filters: { source_site: 'jobsdb' } },
  { client_id: 'meaning-refine', text_expression: 'Python', structured_filters: {} },
] };

export async function harness(page, routes, info, { width = 320, scale = 2, mode = 'lexical', scope = initialScope, initialFailure = false, initialReadFailures = [] } = {}) {
  test.skip(!api, 'Requires guarded owned PostgreSQL layer-focus API');
  await page.setViewportSize({ width, height: 900 });
  if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await page.addInitScript(({ sessionKey, scope, mode, scale }) => {
    if (!sessionStorage.getItem('layer-focus-seeded')) {
      sessionStorage.setItem('layer-focus-seeded', 'true');
      sessionStorage.setItem(sessionKey, JSON.stringify({ version: 1, scope, retrieval_mode: mode }));
    }
    document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${scale * 100}%`; }, { once: true });
  }, { sessionKey, scope, mode, scale });
  const state = async () => {
    const response = await page.request.get(`${api}/api/test/literal-search-state`);
    expect(response.status()).toBe(200); return response.json();
  };
  const before = await state(), reads = [], commands = [], errors = [], gates = [], focus = [];
  let selected, failInitial = initialFailure;
  const failedInitialPaths = new Set(initialReadFailures);
  page.on('pageerror', error => errors.push(error.message));
  await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
    const request = route.request(), url = new URL(request.url());
    if (request.method() !== 'GET' && !(request.method() === 'POST' && ['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(url.pathname))) {
      commands.push(url.pathname); await route.abort(); return;
    }
    const plan = url.pathname === selected?.path ? selected : null;
    const failure = plan?.failure || (url.pathname === '/api/jobs/search' && failInitial) || failedInitialPaths.has(url.pathname);
    if (plan) selected = null;
    const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
    expect(response.status()).toBe(200);
    const item = { path: url.pathname, body: request.postData() ? request.postDataJSON() : null,
      data: url.pathname.endsWith('/search/export') ? await response.text() : await response.json(),
      count: response.headers()['x-export-row-count'] || null, delivery: failure ? 'controlled503' : 'actual200' };
    reads.push(item);
    if (plan) { plan.item = item; await plan.gate; }
    if (failure) await route.fulfill({ status: 503, json: { detail: 'Controlled layer result delivery unavailable' } });
    else await route.fulfill({ response });
  });
  const input = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
  const applied = page.getByRole('region', { name: 'Applied layers', exact: true });
  const layer = number => applied.getByRole('group', { name: `Layer ${number}`, exact: true });
  const remove = number => layer(number).getByRole('button', { name: 'Remove layer', exact: true });
  const clear = applied.getByRole('button', { name: 'Clear all layers', exact: true });
  const searches = () => reads.filter(item => item.path === '/api/jobs/search');
  const arm = (failure = false, path = '/api/jobs/search') => {
    const plan = { failure, path }; plan.gate = new Promise(resolve => { plan.release = resolve; });
    selected = plan; gates.push(plan); return plan;
  };
  const ready = async (count, failure = false) => {
    await expect(input).not.toHaveAttribute('readonly', '');
    await expect(page.locator('.job-card')).toHaveCount(count);
    await expect(page.getByRole('status', { name: 'Loading job results', exact: true })).toHaveCount(0);
    await expect(page.getByRole('status', { name: 'Refreshing filter counts', exact: true })).toHaveCount(0);
    await expect(page.getByRole('alert', { name: 'Job results read', exact: true })).toHaveCount(Number(failure));
  };
  const stored = () => page.evaluate(key => sessionStorage.getItem(key), sessionKey);
  const record = async (label, additional = {}) => {
    const data = await page.evaluate(() => {
      const element = document.activeElement, rect = element.getBoundingClientRect(), css = getComputedStyle(element);
      const main = document.querySelector('main');
      return { tag: element.tagName, name: element.getAttribute('aria-label') || element.textContent.trim().slice(0, 80),
        id: element.id, connected: element.isConnected, nativeDisabled: Boolean(element.disabled),
        disabled: element.getAttribute('aria-disabled'), busy: element.getAttribute('aria-busy'),
        width: rect.width, height: rect.height, font: parseFloat(css.fontSize), outline: css.outlineStyle,
        outlineWidth: parseFloat(css.outlineWidth), mainWidth: main.clientWidth, mainScroll: main.scrollWidth,
        documentWidth: document.documentElement.scrollWidth, viewport: innerWidth };
    });
    Object.assign(data, additional);
    focus.push({ label, ...data });
    if (evidenceDir) {
      await mkdir(evidenceDir, { recursive: true });
      const key = `${info.project.name}-${info.title.replaceAll(/[^a-zA-Z0-9]+/g, '-')}-${label}`;
      await writeFile(`${evidenceDir}/${key}-focus.json`, JSON.stringify(data, null, 2) + '\n');
      if (width === 320 && scale === 2) await page.screenshot({ path: `${evidenceDir}/${key}.png` });
    }
    expect(data.mainScroll).toBeLessThanOrEqual(data.mainWidth + 1); expect(data.documentWidth).toBeLessThanOrEqual(width);
    return data;
  };
  const pending = async (button, plan, label) => {
    await expect.poll(() => Boolean(plan.item)).toBe(true); await expect(input).toHaveAttribute('readonly', '');
    const data = await record(label);
    await expect(button).toBeFocused(); await expect(button).toHaveAttribute('aria-disabled', 'true');
    await expect(button).toHaveAttribute('aria-busy', 'true'); expect(data.nativeDisabled).toBe(false);
    expect(data.height).toBeGreaterThanOrEqual(44); expect(data.font).toBe(14 * scale);
    expect(data.outline).toBe('solid'); expect(data.outlineWidth).toBeGreaterThanOrEqual(2);
    await expectWholeWords(button, 4);
  };
  const exportRows = async count => {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: `Export ${count} results`, exact: true }).click();
    const text = await readFile(await (await download).path(), 'utf8');
    const item = reads.filter(item => item.path.endsWith('/search/export')).at(-1);
    expect(item.count).toBe(String(count)); expect(item.data).toBe(text);
    expect(item.body.scope).toEqual(searches().at(-1).data.applied_scope); expect(item.body.retrieval_mode).toBe(mode);
  };
  const finish = async () => {
    gates.forEach(plan => plan.release()); await routes.remove();
    const after = await state(); expect(after).toEqual(before); expect(commands).toEqual([]); expect(errors).toEqual([]);
    if (evidenceDir) await writeFile(`${evidenceDir}/${info.project.name}-${info.title.replaceAll(/[^a-zA-Z0-9]+/g, '-')}-flow.json`, JSON.stringify({ before, after, reads, focus, commands, errors }) + '\n');
  };
  await page.goto('/#jobs'); await ready(initialFailure ? 0 : scope.layers.length === 1 ? 12 : scope === initialScope ? 1 : 12, initialFailure);
  failInitial = false;
  for (const path of initialReadFailures) await expect(page.getByRole('button', { name: path === '/api/capabilities' ? 'Retry search availability' : 'Retry filter counts', exact: true })).toBeVisible();
  failedInitialPaths.clear();
  return { input, applied, layer, remove, clear, searches, reads, arm, ready, stored, record, pending, exportRows, finish,
    release: () => gates.forEach(plan => plan.release()) };
}
