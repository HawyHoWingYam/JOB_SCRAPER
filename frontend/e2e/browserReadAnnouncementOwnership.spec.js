import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { readFile, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';

const api = process.env.BROWSER_ANNOUNCEMENT_API;
const searchPath = '/api/jobs/search', exportPath = `${searchPath}/export`;
const sessionKey = 'job-browser-applied-scope:v1', historyKey = 'job-browser-search-history:v1';
const digest = value => createHash('sha256').update(value).digest('hex');
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const parseCsv = text => new Promise((resolve, reject) => {
  const child = execFile('python3', ['-c',
    'import csv,io,json,sys; print(json.dumps(list(csv.DictReader(io.StringIO(sys.stdin.read())))))'],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 10000 }, (error, output) => {
    if (error) reject(error);
    else { try { resolve(JSON.parse(output)); } catch (error) { reject(error); } }
  });
  child.stdin.on('error', reject); child.stdin.end(text);
});

for (const mode of ['lexical', 'semantic', 'hybrid']) for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`actual Browser read announcement ${mode} at ${width} text${scale}`, async ({ page, routes }, info) => {
    test.skip(!api, 'Requires freshly owned actual public/internal HTTP and PostgreSQL');
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true }), scale);
    const state = { damage: 'pages', searches: [], exports: [] }, errors = [], commands = [], downloads = [], csv = [], announcements = [];
    const initial = { started: deferred(), release: deferred(), holding: true };
    const gates = []; let heldRead = null;
    page.on('pageerror', error => errors.push(error.message)); page.on('download', file => downloads.push(file));
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith('/api/') && request.method() !== 'GET' && ![searchPath, `${searchPath}/facets`, exportPath].includes(path)) commands.push(path);
    });
    const get = async path => { const response = await page.request.get(api + path); expect(response.status()).toBe(200); return response.json(); };
    const before = await get('/api/test/state');
    await routes.route(`**${searchPath}`, async route => {
      const damage = state.damage;
      const control = heldRead;
      const headers = { ...route.request().headers() };
      if (damage === 'upstream') headers['X-Result-Bound-Upstream-Damage'] = 'pages';
      const response = await route.fetch({ maxRetries: 0, headers });
      const original = await response.json(), delivered = structuredClone(original);
      expect(response.status()).toBe(damage === 'upstream' ? 502 : 200);
      if (damage === 'pages') delivered.total_pages += 1;
      if (damage === 'capacity') Object.assign(delivered, { page_size: 1, total_pages: delivered.total });
      if (damage === 'page') delivered.page = delivered.total_pages + 1;
      if (damage === 'rank-limit') delivered.result_limit = delivered.total - 1;
      if (damage === 'candidate-count') delivered.ranked_candidate_count = delivered.total - 1;
      state.searches.push({ damage, body: route.request().postDataJSON(), original, delivered, status: response.status() });
      if (initial.holding) { initial.started.resolve(); await initial.release.promise; }
      if (control) { heldRead = null; control.started.resolve(); await control.release.promise; }
      await route.fulfill({ response, json: delivered });
    });
    await routes.route(`**${exportPath}`, async route => {
      const response = await route.fetch({ maxRetries: 0 }); expect(response.status()).toBe(200);
      const raw = await response.body();
      state.exports.push({ body: route.request().postDataJSON(), rows: Number(response.headers()['x-export-row-count']), bytes: raw.length, sha256: digest(raw) });
      await route.fulfill({ response });
    });
    const input = () => page.getByRole('textbox', { name: 'Search Job Description', exact: true });
    const selectMode = () => page.getByRole('combobox', { name: 'Search mode', exact: true });
    const alert = () => page.getByRole('alert', { name: 'Job results read', exact: true });
    const exportButton = () => page.getByRole('button', { name: /^Export \d+ results$/ });
    const readScope = () => ({ scope: state.searches.at(-1).original.applied_scope, retrieval_mode: mode });
    const update = () => page.getByRole('status', { name: 'Job result updates', exact: true });
    const complete = (total, current) => total === 0 ? 'Search complete. No jobs matched the applied search.'
      : `Search complete. ${total.toLocaleString()} ${mode === 'lexical' ? 'matching jobs' : 'ranked results'}. Page ${current} of ${Math.ceil(total / 24)}.`;
    async function inspectAnnouncement(stage, expected, sameOwner = true) {
      await expect(update()).toHaveText(expected);
      const dom = await update().evaluate((node, sameOwner) => ({ text: node.textContent.trim(),
        live: node.getAttribute('aria-live'), atomic: node.getAttribute('aria-atomic'),
        busyAncestor: Boolean(node.closest('[aria-busy="true"]')),
        sameOwner: !sameOwner || node === window.readAnnouncementOwner }), sameOwner);
      expect(dom).toMatchObject({ text: expected, live: 'polite', atomic: 'true', busyAncestor: false, sameOwner: true });
      const session = await page.context().newCDPSession(page);
      try {
        const tree = await session.send('Accessibility.getFullAXTree');
        const nodes = tree.nodes.filter(node => !node.ignored && node.role?.value === 'status' && node.name?.value === 'Job result updates');
        expect(nodes).toHaveLength(1); const node = nodes[0], properties = Object.fromEntries((node.properties || []).map(p => [p.name, p.value.value]));
        expect(properties.live).toBe('polite'); expect(properties.atomic).toBe(true); expect(properties.busy).not.toBe(true);
        announcements.push({ stage, dom, ax: { role: node.role.value, name: node.name.value, properties, backendDOMNodeId: node.backendDOMNodeId } });
      } finally { await session.detach(); }
    }
    const ready = async count => {
      await expect(page.locator('.job-card')).toHaveCount(count); await expect(input()).not.toHaveAttribute('readonly', '');
      await expect(page.getByRole('status', { name: 'Refreshing filter counts', exact: true })).toHaveCount(0);
      await expect(page.getByRole('status', { name: 'Loading job results', exact: true })).toHaveCount(0);
    };
    const search = async action => {
      const pending = page.waitForResponse(r => new URL(r.url()).pathname === searchPath); await action();
      const result = await (await pending).json(); await ready(result.jobs.length); return result;
    };
    const store = () => page.evaluate(({ sessionKey, historyKey }) => ({ session: sessionStorage.getItem(sessionKey), history: localStorage.getItem(historyKey), hash: location.hash }), { sessionKey, historyKey });
    async function verifyCsv(expectedRows, expectedBody) {
      const pending = page.waitForEvent('download'); await exportButton().click(); const file = await pending;
      expect(await file.failure()).toBeNull(); expect(file.suggestedFilename()).toBe('job-search-export.csv');
      const raw = await readFile(await file.path()), rows = await parseCsv(raw.toString('utf8'));
      expect(rows).toEqual(expectedRows); expect(state.exports.at(-1).body).toEqual(expectedBody);
      expect(state.exports.at(-1).rows).toBe(rows.length); expect(digest(raw)).toBe(state.exports.at(-1).sha256);
      expect(rows.length).toBeGreaterThan(24); expect(new Set(rows.map(row => row.job_id)).size).toBe(rows.length);
      await expect(page.getByRole('status', { name: 'CSV export', exact: true })).toHaveText(`CSV prepared: ${rows.length.toLocaleString()} rows; download requested.`);
      csv.push({ rows: rows.length, bytes: raw.length, sha256: digest(raw), body: expectedBody });
    }
    try {
      await page.goto('/#jobs?skill_ids=python'); await initial.started.promise;
      await update().evaluate(node => { window.readAnnouncementOwner = node; });
      await inspectAnnouncement('initial-pending', 'Loading job results.');
      await expect(page.getByRole('region', { name: 'Job results', exact: true })).toHaveAttribute('aria-busy', 'true');
      initial.holding = false; initial.release.resolve();
      await expect(alert()).toContainText('Job results response is unavailable.');
      await inspectAnnouncement('initial-failure', '');
      await expect(page.locator('.job-card')).toHaveCount(0); await expect(page.getByRole('button', { name: 'Export results', exact: true })).toBeDisabled();
      await expect(page.getByRole('status', { name: 'Empty job results', exact: true })).toHaveCount(0);
      await expect(page.locator('.query-console-results')).toHaveText('Matched jobs—Page—');
      const initialBody = state.searches.at(-1).body; state.damage = null;
      await search(() => page.getByRole('button', { name: 'Retry job results', exact: true }).click());
      expect(state.searches.at(-1).body).toEqual(initialBody);
      await inspectAnnouncement('initial-retry-complete', 'Search complete. 2,003 matching jobs. Page 1 of 84.');
      await expect(selectMode().locator(`option[value="${mode}"]`)).toBeEnabled();
      await input().fill('Python'); await selectMode().selectOption(mode);
      let result = await search(() => page.getByRole('button', { name: 'Narrow current results', exact: true }).click());
      const count = result.total; expect(count).toBeGreaterThan(24); expect(count).toBeLessThan(10000);
      await inspectAnnouncement('selected-mode-complete', complete(count, 1));
      if (mode !== 'lexical') expect(result).toMatchObject({ result_kind: 'ranked', result_limit: 1000, ranked_candidate_count: count });
      const oracle = await page.request.post(api + exportPath, { data: readScope() }); expect(oracle.status()).toBe(200);
      const expectedRows = await parseCsv(await oracle.text()); expect(expectedRows).toHaveLength(count);
      expect(expectedRows.every(row => row.description_text === 'Python engineering Saved posting 中文, "quoted". Second paragraph')).toBe(true);
      expect(expectedRows.every(row => row.ai_summary === 'Saved summary 中文, "quoted"\nsecond line')).toBe(true);
      const damages = ['pages', 'capacity', 'page', ...(mode === 'lexical' ? [] : ['rank-limit', 'candidate-count', 'upstream'])];
      for (const [index, damage] of damages.entries()) {
        const accepted = await store(), acceptedBody = readScope();
        const freshness = await page.locator('.query-result-read-state time').getAttribute('datetime');
        const toolbar = await page.locator('.query-console-results').textContent();
        await page.locator('.job-card').first().evaluate(card => { window.boundRetainedCard = card; });
        await input().fill('Python'); await selectMode().selectOption(mode); state.damage = damage;
        const control = index === 0 ? { started: deferred(), release: deferred() } : null;
        if (control) { heldRead = control; gates.push(control); }
        await page.getByRole('button', { name: 'Narrow current results', exact: true }).click();
        if (control) {
          await control.started.promise;
          await inspectAnnouncement('retained-pending', 'Updating job results. Previous results remain visible.');
          await expect(page.getByRole('region', { name: 'Job results', exact: true })).toHaveAttribute('aria-busy', 'true');
          await expect(page.getByRole('status', { name: 'Loading job results', exact: true })).toHaveAttribute('aria-live', 'off');
          control.release.resolve();
        }
        await expect(alert()).toContainText(damage === 'upstream' ? 'Retrieval API returned an invalid search response' : 'Job results response is unavailable.');
        await inspectAnnouncement(`${damage}-failure`, '');
        if (damage === 'upstream') expect(state.searches.at(-1).original.detail.code).toBe('retrieval_api_invalid_response');
        await expect(page.locator('.job-card')).toHaveCount(24); await expect(exportButton()).toBeEnabled();
        expect(await page.locator('.job-card').first().evaluate(card => card === window.boundRetainedCard)).toBe(true);
        expect(await store()).toEqual(accepted); await expect(page.locator('.query-result-read-state time')).toHaveAttribute('datetime', freshness);
        expect(await page.locator('.query-console-results').textContent()).toBe(toolbar);
        const captured = state.searches.at(-1).body;
        if (index === 0) {
          await alert().scrollIntoViewIfNeeded(); await page.screenshot({ path: info.outputPath('read-announcement-error.png') });
          await verifyCsv(expectedRows, acceptedBody);
          await inspectAnnouncement('retained-export-quiet', '');
        }
        await input().fill('Later unapplied 中文'); const laterMode = mode === 'lexical' ? 'semantic' : 'lexical'; await selectMode().selectOption(laterMode);
        await inspectAnnouncement(`${damage}-later-draft-quiet`, '');
        state.damage = null;
        result = await search(async () => { await page.getByRole('button', { name: 'Retry job results', exact: true }).focus(); await page.keyboard.press('Enter'); });
        expect(result.total).toBe(count); expect(state.searches.at(-1).body).toEqual(captured);
        await expect(input()).toHaveValue('Later unapplied 中文'); await expect(selectMode()).toHaveValue(laterMode);
        await expect(alert()).toHaveCount(0);
        await inspectAnnouncement(`${damage}-retry-complete`, complete(count, 1));
      }
      result = await search(() => page.getByRole('button', { name: 'Next', exact: true }).click()); expect(result.page).toBe(2);
      await inspectAnnouncement('page2-complete', complete(count, 2));
      expect(state.searches.at(-1).body.retrieval_mode).toBe(mode); await expect(input()).toHaveValue('Later unapplied 中文');
      const job = result.jobs[0], opener = page.getByRole('button', { name: `View ${job.title} at ${job.company_name}`, exact: true });
      await opener.click(); await expect(page.getByRole('dialog')).toContainText(job.title);
      await page.getByRole('button', { name: 'Close job details', exact: true }).click(); await expect(opener).toBeFocused();
      await inspectAnnouncement('detail-return-quiet', complete(count, 2));
      const filters = page.getByRole('button', { name: 'Filters', exact: true }); if (await filters.getAttribute('aria-expanded') !== 'true') await filters.click();
      await page.getByLabel('Date From', { exact: true }).fill('2026-11-01'); await input().fill('Python'); await selectMode().selectOption(mode);
      result = await search(() => page.getByRole('button', { name: 'Narrow current results', exact: true }).click());
      expect(result.total).toBe(0); expect(result.total_pages).toBe(0); await expect(exportButton()).toBeDisabled();
      await expect(page.getByRole('status', { name: 'Empty job results', exact: true })).toBeVisible();
      await inspectAnnouncement('zero-complete', complete(0, 1));
      await expect(page.getByRole('status', { name: 'Empty job results', exact: true })).toHaveAttribute('aria-live', 'off');
      const zero = await page.request.post(api + exportPath, { data: readScope() }); expect(zero.status()).toBe(200);
      expect(zero.headers()['x-export-row-count']).toBe('0'); expect(await parseCsv(await zero.text())).toEqual([]);
      result = await search(() => page.getByRole('region', { name: 'Applied layers', exact: true }).getByRole('button', { name: 'Remove layer', exact: true }).last().click());
      expect(result.total).toBe(count);
      await inspectAnnouncement('remove-zero-layer-complete', complete(count, 1));
      // Real empty out-of-range responses must still drive strict page correction.
      await page.evaluate(key => { const saved = JSON.parse(sessionStorage.getItem(key)); saved.page = 999; sessionStorage.setItem(key, JSON.stringify(saved)); }, sessionKey);
      await page.reload(); const lastPage = Math.ceil(count / 24), lastCount = count % 24 || 24;
      await ready(lastCount); await expect(alert()).toHaveCount(0);
      await update().evaluate(node => { window.readAnnouncementOwner = node; });
      await inspectAnnouncement('corrected-reload-complete', complete(count, lastPage));
      expect(state.searches.at(-1).body).toMatchObject({ retrieval_mode: mode, page: lastPage });
      expect(state.searches.some(r => r.body.page === 999 && r.original.jobs.length === 0 && r.original.total === count)).toBe(true);
      await verifyCsv(expectedRows, readScope());
      await inspectAnnouncement('final-export-quiet', complete(count, lastPage));
      await expect(page.getByRole('status', { name: 'Job results freshness', exact: true })).toHaveAttribute('aria-live', 'off');
      const geometry = await page.locator('main').evaluate(main => ({ width: main.clientWidth, scroll: main.scrollWidth, rootFont: getComputedStyle(document.documentElement).fontSize }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1); expect(geometry.rootFont).toBe(`${16 * scale}px`);
      const after = await get('/api/test/state'); expect(after).toEqual(before); expect(commands).toEqual([]); expect(errors).toEqual([]);
      await page.getByRole('status', { name: 'CSV export', exact: true }).scrollIntoViewIfNeeded(); await page.screenshot({ path: info.outputPath('read-announcement-final.png') });
      await writeFile(info.outputPath('read-announcement-report.json'), JSON.stringify({ mode, width, scale, project: info.project.name,
        before, after, searches: state.searches, exports: state.exports, csv, downloads: downloads.length, count, damages, geometry, commands, errors, announcements,
        cases: ['initial-unknown', ...damages, 'retained-export', 'later-draft-exact-retry', 'native-page2', 'detail-return', 'true-zero', 'remove-zero-layer', 'out-of-range-correction', 'reload-full-export'] }, null, 2) + '\n');
    } finally { initial.holding = false; initial.release.resolve(); gates.forEach(g => g.release.resolve()); await routes.remove(); }
  });
}
