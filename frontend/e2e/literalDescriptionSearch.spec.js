import { expect } from '@playwright/test';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { test } from './routeLifecycle';
import { expectWholeWords } from './textGeometryAssertions';

const api = process.env.LITERAL_SEARCH_API;
const evidenceDir = process.env.LITERAL_SEARCH_EVIDENCE_DIR;
const sessionKey = 'job-browser-applied-scope:v1';
const scope = { layers: [
  { client_id: 'literal-root', text_expression: 'snake_case', structured_filters: { source_site: 'jobsdb' } },
  { client_id: 'meaning-refine', text_expression: 'Python', structured_filters: {} },
] };

async function measureLayerControls(page, applied, scale, info, phase) {
  const controls = applied.locator('.scope-remove-btn');
  const measurements = [];
  for (const button of await controls.all()) {
    await button.evaluate(element => element.scrollIntoView({ block: 'center' }));
    measurements.push(await button.evaluate(element => {
      const rect = element.getBoundingClientRect();
      const range = document.createRange(); range.selectNodeContents(element);
      const owner = element.closest('.scope-trail-header, .scope-trail-actions').getBoundingClientRect();
      const region = element.closest('.scope-trail').getBoundingClientRect();
      const main = document.querySelector('main').getBoundingClientRect();
      const style = getComputedStyle(element);
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return { name: element.textContent.trim(), width: rect.width, height: rect.height,
        font: parseFloat(style.fontSize), disabled: element.disabled,
        pending: element.getAttribute('aria-disabled') === 'true',
        textContained: [...range.getClientRects()].every(text => text.left >= rect.left - 1 && text.right <= rect.right + 1 && text.top >= rect.top - 1 && text.bottom <= rect.bottom + 1),
        ownerContained: rect.left >= owner.left - 1 && rect.right <= owner.right + 1,
        regionContained: owner.left >= region.left - 1 && owner.right <= region.right + 1 && region.left >= main.left - 1 && region.right <= main.right + 1,
        centerHit: hit === element || element.contains(hit) };
    }));
    if (await button.isEnabled()) {
      await button.focus(); await expect(button).toBeFocused();
      const outline = await button.evaluate(element => ({ width: parseFloat(getComputedStyle(element).outlineWidth), style: getComputedStyle(element).outlineStyle }));
      expect(outline.width).toBeGreaterThanOrEqual(2); expect(outline.style).not.toBe('none');
    }
  }
  const heading = applied.getByRole('heading', { name: 'Applied layers', exact: true });
  const headingContained = await heading.evaluate(element => {
    const rect = element.getBoundingClientRect(), owner = element.parentElement.getBoundingClientRect();
    const range = document.createRange(); range.selectNodeContents(element);
    return rect.left >= owner.left - 1 && rect.right <= owner.right + 1 && [...range.getClientRects()].every(text => text.left >= rect.left - 1 && text.right <= rect.right + 1);
  });
  const layout = await page.locator('main').evaluate(element => ({ width: element.clientWidth,
    scroll: element.scrollWidth, documentWidth: document.documentElement.scrollWidth,
    viewport: innerWidth, rootFont: getComputedStyle(document.documentElement).fontSize }));
  if (evidenceDir) {
    await mkdir(evidenceDir, { recursive: true });
    await writeFile(`${evidenceDir}/${info.project.name}-${info.title.replaceAll(/[^a-zA-Z0-9]+/g, '-')}-${phase}-geometry.json`, JSON.stringify({ measurements, headingContained, layout }, null, 2) + '\n');
    if (phase === 'restored' || (info.title.includes('320px 200') && phase === 'pending-remove')) {
      await heading.evaluate(element => element.scrollIntoView({ block: 'center' }));
      await page.screenshot({ path: `${evidenceDir}/${info.project.name}-${info.title.replaceAll(/[^a-zA-Z0-9]+/g, '-')}-${phase}.png` });
    }
  }
  expect(measurements.length).toBeGreaterThan(0);
  for (const button of measurements) {
    expect(button.height, `${phase}: ${button.name}`).toBeGreaterThanOrEqual(44);
    expect(button.font).toBe(14 * scale);
    expect(button.textContained, `${phase}: ${button.name} text`).toBe(true);
    expect(button.ownerContained, `${phase}: ${button.name} owner`).toBe(true);
    expect(button.regionContained, `${phase}: ${button.name} region`).toBe(true);
    expect(button.centerHit, `${phase}: ${button.name} center`).toBe(true);
  }
  expect(headingContained).toBe(true);
  expect(layout.scroll).toBeLessThanOrEqual(layout.width + 1);
  expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewport);
  expect(layout.rootFont).toBe(`${16 * scale}px`);
  await expectWholeWords(heading, 4); await expectWholeWords(controls, 4);
  return { measurements, headingContained, layout };
}

for (const mode of ['lexical', 'semantic', 'hybrid']) for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Literal Description ${mode} ${width}px ${scale * 100}%`, async ({ page, routes }, info) => {
    test.skip(!api, 'Requires guarded owned PostgreSQL literal-search evidence API');
    const state = async () => {
      const response = await page.request.get(`${api}/api/test/literal-search-state`);
      expect(response.status()).toBe(200); return response.json();
    };
    const before = await state();
    const reads = [], commands = [], errors = [];
    let holdRemove = false, releaseRemove;
    const removeGate = new Promise(resolve => { releaseRemove = resolve; });
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET' && !(request.method() === 'POST' && ['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(url.pathname))) {
        commands.push(url.pathname); await route.abort(); return;
      }
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      reads.push({ path: url.pathname, body: request.postData() ? request.postDataJSON() : null,
        data: url.pathname.endsWith('/search/export') ? await response.text() : await response.json(),
        count: response.headers()['x-export-row-count'] || null });
      if (holdRemove && url.pathname === '/api/jobs/search') await removeGate;
      await route.fulfill({ response });
    });
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(({ sessionKey, scope, mode, scale }) => {
      if (!sessionStorage.getItem('literal-description-seeded')) {
        sessionStorage.setItem('literal-description-seeded', 'true');
        sessionStorage.setItem(sessionKey, JSON.stringify({ version: 1, retrieval_mode: mode, scope }));
      }
      document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${scale * 100}%`; }, { once: true });
    }, { sessionKey, scope, mode, scale });
    const input = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
    const searches = () => reads.filter(read => read.path === '/api/jobs/search');
    const ready = async count => {
      await expect(input).not.toHaveAttribute('readonly', '');
      await expect(page.locator('.job-card')).toHaveCount(count);
      await expect(page.getByRole('status', { name: 'Loading job results', exact: true })).toHaveCount(0);
      await expect(page.getByRole('status', { name: 'Refreshing filter counts', exact: true })).toHaveCount(0);
      await expect(page.getByRole('alert', { name: 'Job results read', exact: true })).toHaveCount(0);
    };
    const stored = () => page.evaluate(key => JSON.parse(sessionStorage.getItem(key)), sessionKey);
    const applied = page.getByRole('region', { name: 'Applied layers', exact: true });
    const exportRows = async count => {
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: `Export ${count} results`, exact: true }).click();
      const csv = await readFile(await (await download).path(), 'utf8');
      const result = reads.filter(read => read.path.endsWith('/search/export')).at(-1);
      expect(result.count).toBe(String(count)); expect(result.data).toBe(csv);
      expect(result.body.scope).toEqual(searches().at(-1).data.applied_scope);
      expect(result.body.retrieval_mode).toBe(mode);
      return csv;
    };
    const editRoot = async (expression, count) => {
      await applied.getByRole('group', { name: 'Layer 1', exact: true }).getByRole('button', { name: 'Edit layer', exact: true }).click();
      await expect(input).toBeFocused(); await input.fill(expression);
      await page.getByRole('button', { name: 'Apply layer changes', exact: true }).focus(); await page.keyboard.press('Enter');
      await ready(count);
      const latest = searches().at(-1);
      expect(latest.body.scope.layers.map(layer => layer.client_id)).toEqual(['literal-root', 'meaning-refine']);
      expect(latest.body.scope.layers[0].text_expression).toBe(expression);
      expect(latest.body.scope.layers[1].text_expression).toBe('Python');
      expect(latest.body.retrieval_mode).toBe(mode); expect(latest.data.total).toBe(count);
      if (mode !== 'lexical') {
        expect(latest.data.result_kind).toBe('ranked'); expect(latest.data.ranked_candidate_count).toBe(count);
      }
      return latest;
    };
    await page.goto('/#jobs');
    await expect.poll(() => searches().length).toBeGreaterThan(0); await ready(1);
    await expect(page.locator('.job-card')).toContainText('Underscore literal');
    await expect(applied.getByRole('group', { name: 'Layer 1', exact: true })).toContainText('Text: snake_case');
    const original = searches().at(-1);
    const controlGeometry = { restored: await measureLayerControls(page, applied, scale, info, 'restored') };
    expect(original.body.retrieval_mode).toBe(mode); expect(original.data.total).toBe(1);
    expect(original.body.scope.layers[0].text_expression).toBe('snake_case');
    if (mode !== 'lexical') {
      expect(original.data.result_kind).toBe('ranked'); expect(original.data.ranked_candidate_count).toBe(1);
    }
    await input.fill('Later unapplied Rust');
    const opener = page.getByRole('button', { name: 'View Underscore literal at Literal Search Company 中文', exact: true });
    await opener.click(); await expect(page.getByRole('dialog')).toContainText('snake_case identifiers');
    await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0); await expect(opener).toBeFocused();
    await expect(input).toHaveValue('Later unapplied Rust');
    const underscoreCsv = await exportRows(1);
    expect(underscoreCsv).toContain('Underscore literal'); expect(underscoreCsv).not.toContain('Underscore space');
    expect(underscoreCsv).not.toContain('Underscore letter'); await expect(input).toHaveValue('Later unapplied Rust');
    const percent = await editRoot('100%', 2);
    await expect(page.locator('.job-card').filter({ hasText: 'Percent decoy' })).toHaveCount(0);
    const percentCsv = await exportRows(2);
    expect(percentCsv).toContain('Percent literal'); expect(percentCsv).toContain('Percent boundary trap');
    expect(percentCsv).not.toContain('Percent decoy');
    expect((await stored()).scope.layers[0].text_expression).toBe('100%');
    const zero = await editRoot('not-present%', 0);
    await expect(page.getByRole('status', { name: 'Empty job results', exact: true })).toContainText('No Jobs Found');
    const zeroCsv = await page.request.post(`${api}/api/jobs/search/export`, { data: zero.body });
    expect(zeroCsv.status()).toBe(200); expect(zeroCsv.headers()['x-export-row-count']).toBe('0');
    await page.reload(); await ready(0);
    expect(searches().at(-1).body.scope).toEqual(zero.body.scope);
    expect(searches().at(-1).body.retrieval_mode).toBe(mode);
    await editRoot('snake_case', 1);
    const facets = reads.filter(read => read.path.endsWith('/search/facets')).at(-1);
    expect(facets.data.sources.find(option => option.id === 'jobsdb').count).toBe(1);
    controlGeometry.edited = await measureLayerControls(page, applied, scale, info, 'edited');
    await input.fill('Later draft after layer editing');
    holdRemove = true;
    try {
      const remove = applied.getByRole('group', { name: 'Layer 1', exact: true }).getByRole('button', { name: 'Remove layer', exact: true });
      await remove.focus(); await page.keyboard.press('Space');
      await expect(input).toHaveAttribute('readonly', '');
      await expect(applied.locator('button[aria-disabled="true"]')).toHaveCount(5);
      controlGeometry.pending = await measureLayerControls(page, applied, scale, info, 'pending-remove');
      expect(controlGeometry.pending.measurements.every(button => button.pending && !button.disabled)).toBe(true);
    } finally { holdRemove = false; releaseRemove(); }
    await ready(12); await expect(input).toHaveValue('Later draft after layer editing');
    const removed = searches().at(-1);
    expect(removed.body.scope.layers.map(layer => layer.client_id)).toEqual(['meaning-refine']);
    expect(removed.body.retrieval_mode).toBe(mode); expect(removed.data.total).toBe(12);
    if (mode !== 'lexical') expect(removed.data.result_kind).toBe('ranked');
    controlGeometry.removed = await measureLayerControls(page, applied, scale, info, 'removed');
    await exportRows(12);
    await applied.getByRole('button', { name: 'Clear all layers', exact: true }).focus(); await page.keyboard.press('Enter');
    await ready(13); await expect(applied).toHaveCount(0); await expect(input).toHaveValue('');
    const cleared = searches().at(-1);
    expect(cleared.body.scope.layers).toEqual([]); expect(cleared.body.retrieval_mode).toBe(mode);
    expect(await stored()).toBeNull(); await exportRows(13);
    await page.reload(); await ready(13);
    expect(searches().at(-1).body.scope.layers).toEqual([]);
    expect(searches().at(-1).body.retrieval_mode).toBe('lexical'); expect(await stored()).toBeNull();
    const geometry = await page.locator('main').evaluate(element => ({ width: element.clientWidth,
      scroll: element.scrollWidth, font: getComputedStyle(document.documentElement).fontSize }));
    expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1); expect(geometry.font).toBe(`${16 * scale}px`);
    await routes.remove();
    const after = await state(); expect(after).toEqual(before); expect(commands).toEqual([]); expect(errors).toEqual([]);
    if (evidenceDir) {
      await mkdir(evidenceDir, { recursive: true });
      await writeFile(`${evidenceDir}/${info.project.name}-${mode}-${width}-${scale}.json`, JSON.stringify({ before, after, reads,
        initialScope: original.body.scope, percentScope: percent.body.scope, zeroScope: zero.body.scope,
        zeroCsv: { count: zeroCsv.headers()['x-export-row-count'], text: await zeroCsv.text() }, geometry, controlGeometry,
        removedScope: removed.body.scope, clearedScope: cleared.body.scope, commands, errors }, null, 2) + '\n');
    }
  });
}
