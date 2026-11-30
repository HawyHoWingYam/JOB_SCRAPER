import { expect } from '@playwright/test';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { test } from './routeLifecycle';

const api = process.env.LEGACY_SKILL_API;
const evidenceDir = process.env.LEGACY_SKILL_EVIDENCE_DIR;
const sessionKey = 'job-browser-applied-scope:v1';
const scope = { layers: [
  { client_id: 'retained-root', text_expression: 'Python', structured_filters: { source_site: 'jobsdb', skills: ['Python'] } },
  { client_id: 'obsolete-refine', text_expression: 'Python', structured_filters: { skills: ['Retired Skill 中文'] } },
] };

for (const mode of ['lexical', 'semantic', 'hybrid']) for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Legacy Skill scope ${mode} ${width}px ${scale * 100}%`, async ({ page, routes }, info) => {
    test.skip(!api, 'Requires the guarded owned PostgreSQL evidence API');
    const state = async () => {
      const response = await page.request.get(`${api}/api/test/legacy-skill-state`);
      expect(response.status()).toBe(200); return response.json();
    };
    const before = await state();
    const reads = [], commands = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== 'GET' && !['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(url.pathname)) {
        commands.push(url.pathname); await route.abort(); return;
      }
      const response = await route.fetch({ url: `${api}${url.pathname}${url.search}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      const exported = url.pathname.endsWith('/search/export');
      reads.push({ path: url.pathname, body: request.postData() ? request.postDataJSON() : null,
        data: exported ? await response.text() : await response.json(),
        count: response.headers()['x-export-row-count'] || null });
      await route.fulfill({ response });
    });
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(({ sessionKey, scope, mode, scale }) => {
      if (!sessionStorage.getItem('legacy-skill-fixture-seeded')) {
        sessionStorage.setItem('legacy-skill-fixture-seeded', 'true');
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
    await page.goto('/#jobs');
    await expect.poll(() => searches().length).toBeGreaterThan(0);
    await ready(0);
    const empty = page.getByRole('status', { name: 'Empty job results', exact: true });
    await expect(empty).toContainText('No Jobs Found');
    await expect(empty).not.toContainText('No saved jobs are available');
    const applied = page.getByRole('region', { name: 'Applied layers', exact: true });
    await expect(applied.getByRole('group', { name: 'Layer 2', exact: true })).toContainText('Skill names: Retired Skill 中文');
    const original = searches().at(-1);
    expect(original.data.total).toBe(0); expect(original.body.retrieval_mode).toBe(mode);
    if (mode !== 'lexical') {
      expect(original.data.result_kind).toBe('ranked'); expect(original.data.ranked_candidate_count).toBe(0);
    }
    expect(original.body.scope.layers.map(layer => layer.client_id)).toEqual(['retained-root', 'obsolete-refine']);
    expect(original.body.scope.layers[1].structured_filters.skills).toEqual(['Retired Skill 中文']);
    expect((await stored()).scope.layers).toHaveLength(2);
    const facets = reads.filter(read => read.path.endsWith('/search/facets')).at(-1);
    expect(facets.body.scope).toEqual(original.data.applied_scope);
    expect(Object.values(facets.data).flat().every(option => option.count === 0)).toBe(true);

    // Zero-count UI export is disabled; verify the same public API returns header-only CSV.
    const zeroCsv = await page.request.post(`${api}/api/jobs/search/export`, { data: original.body });
    expect(zeroCsv.status()).toBe(200); expect(zeroCsv.headers()['x-export-row-count']).toBe('0');
    expect(await zeroCsv.text()).toContain('title,'); expect(await zeroCsv.text()).not.toContain('Python primary');
    await input.fill('Later unapplied Rust');
    await applied.getByRole('group', { name: 'Layer 2', exact: true }).getByRole('button', { name: 'Remove layer', exact: true }).focus();
    await page.keyboard.press('Enter');
    await ready(1); await expect(input).toHaveValue('Later unapplied Rust');
    await expect(page.locator('.job-card')).toContainText('Python primary');
    const accepted = searches().at(-1);
    expect(accepted.body.retrieval_mode).toBe(mode);
    if (mode !== 'lexical') {
      expect(accepted.data.result_kind).toBe('ranked'); expect(accepted.data.ranked_candidate_count).toBe(1);
    }
    expect(accepted.body.scope.layers.map(layer => layer.client_id)).toEqual(['retained-root']);
    expect(accepted.body.scope.layers[0]).toEqual(original.body.scope.layers[0]);
    expect((await stored()).scope).toEqual(accepted.body.scope);
    const opener = page.getByRole('button', { name: 'View Python primary at Skill Scope Company 中文', exact: true });
    await opener.click(); await expect(page.getByRole('dialog')).toContainText('Python primary');
    await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0); await expect(opener).toBeFocused();
    await expect(input).toHaveValue('Later unapplied Rust');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export 1 results', exact: true }).click();
    const csv = await readFile(await (await download).path(), 'utf8');
    const exported = reads.filter(read => read.path.endsWith('/search/export')).at(-1);
    expect(exported.body.scope).toEqual(accepted.data.applied_scope); expect(exported.body.retrieval_mode).toBe(mode);
    expect(exported.count).toBe('1'); expect(csv).toBe(exported.data); expect(csv).toContain('Python primary');
    expect(csv).not.toContain('Rust unrelated'); expect(csv).not.toContain('Python other source');
    await expect(input).toHaveValue('Later unapplied Rust');
    const geometry = await page.locator('main').evaluate(element => ({ width: element.clientWidth,
      scroll: element.scrollWidth, font: getComputedStyle(document.documentElement).fontSize }));
    expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1); expect(geometry.font).toBe(`${16 * scale}px`);
    if (evidenceDir && width === 320 && scale === 2) {
      await mkdir(evidenceDir, { recursive: true });
      await applied.screenshot({ path: `${evidenceDir}/${info.project.name}-${mode}-recovered.png` });
    }
    await page.reload(); await ready(1);
    expect(searches().at(-1).body.scope).toEqual(accepted.body.scope);
    expect(searches().at(-1).body.retrieval_mode).toBe(mode);
    await routes.remove();
    const after = await state(); expect(after).toEqual(before); expect(commands).toEqual([]); expect(errors).toEqual([]);
    if (evidenceDir) {
      await mkdir(evidenceDir, { recursive: true });
      await writeFile(`${evidenceDir}/${info.project.name}-${mode}-${width}-${scale}.json`, JSON.stringify({ before, after, reads,
        zeroCsv: { count: zeroCsv.headers()['x-export-row-count'], text: await zeroCsv.text() }, geometry, commands, errors }, null, 2) + '\n');
    }
  });
}
