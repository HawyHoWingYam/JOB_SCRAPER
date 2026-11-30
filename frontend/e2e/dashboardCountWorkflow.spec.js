import { expect, test } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { expectWholeWords } from './textGeometryAssertions';

const api = process.env.DASHBOARD_COUNT_API;
const chart = page => page.getByRole('region', { name: 'Top Matched Canonical Skills', exact: true });
const parseCsv = text => JSON.parse(execFileSync('python3', ['-c',
  'import csv,io,json,sys; print(json.dumps(list(csv.DictReader(io.StringIO(sys.stdin.read())))))'],
{ input: text, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`actual Skill counts browse detail CSV Back recover at ${width} text${scale}`, async ({ page }, info) => {
    test.skip(!api, 'Requires exact owned actual PostgreSQL Dashboard count fixture');
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true }), scale);
    const errors = [], commands = [], calls = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (!path.startsWith('/api/')) return;
      calls.push({ path, method: request.method() });
      if (request.method() !== 'GET' && !['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(path)) commands.push(path);
    });
    const get = async path => { const response = await page.request.get(api + path); expect(response.status()).toBe(200); return response.json(); };
    const before = await get('/api/test/state');
    const expected = await get('/api/stats/skills?limit=30');
    const frozen = await get('/baseline/api/stats/skills?limit=30'); expect(expected).toEqual(frozen);
    let fail = false;
    await page.route('**/api/stats/skills?*', async route => {
      const response = await route.fetch({ maxRetries: 0 }); expect(response.status()).toBe(200);
      if (fail) await route.fulfill({ status: 503, json: { detail: 'Controlled Skills delivery failure' } });
      else await route.fulfill({ response });
    });
    try {
      await page.goto('/#dashboard');
      const refresh = page.getByRole('button', { name: 'Refresh', exact: true });
      await expect(refresh).toHaveAttribute('aria-busy', 'false');
      const skill = expected.skills.find(row => row.dashboard_bucket);
      const action = chart(page).getByRole('button', { name: `Browse retained Jobs matched to ${skill.name}`, exact: true });
      await expect(action).toBeVisible();
      await expect(action).toContainText(`${skill.count.toLocaleString()} enriched Jobs`);
      await expect(action).toHaveAccessibleDescription(new RegExp(`${skill.count.toLocaleString()} enriched Jobs.*all retained Jobs with that match.*result total may differ`));
      await expect(chart(page).locator('.skill-chart-summary-grid strong')).toHaveText(`${expected.match_coverage}%`);
      await expectWholeWords(chart(page), 4);
      const searchResponse = page.waitForResponse(r => new URL(r.url()).pathname === '/api/jobs/search');
      await action.focus(); await page.keyboard.press('Enter');
      const search = await searchResponse; expect(search.status()).toBe(200);
      const result = await search.json();
      expect(search.request().postDataJSON().scope.layers[0].structured_filters.skill_ids).toEqual([skill.code]);
      // Dashboard ranking counts enriched Jobs; Browser intentionally reads all
      // retained assignments. Record and validate both distinct populations.
      expect(result.total).toBeGreaterThan(skill.count);
      await expect(page.locator('.job-card')).toHaveCount(24);
      const selected = result.jobs[0];
      const opener = page.getByRole('button', { name: `View ${selected.title} at ${selected.company_name}`, exact: true });
      await opener.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.locator('#job-description')).toContainText('Saved posting 中文, "quoted".');
      await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(opener).toBeFocused();
      const draft = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
      await draft.fill('Unapplied Dashboard count review 中文');
      const pending = page.waitForEvent('download');
      await page.getByRole('button', { name: `Export ${result.total} results`, exact: true }).click();
      const download = await pending; expect(await download.failure()).toBeNull();
      const rows = parseCsv(await readFile(await download.path(), 'utf8'));
      expect(rows).toHaveLength(result.total);
      const exported = rows.find(row => row.job_id === selected.job_id);
      expect(exported.description_text).toBe('Python engineering Saved posting 中文, "quoted". Second paragraph');
      expect(exported.ai_summary).toBe('Saved summary 中文, "quoted"\nsecond line');
      await expect(draft).toHaveValue('Unapplied Dashboard count review 中文');
      await page.goBack(); await expect(refresh).toHaveAttribute('aria-busy', 'false');
      await expect(action).toBeVisible();
      fail = true; await refresh.click();
      await expect(chart(page).getByRole('alert')).toContainText('Skills data is stale.');
      await expect(action).toBeVisible();
      const counts = () => Object.fromEntries(['/api/stats/overview', '/api/ai/overview', '/api/stats/skills'].map(path => [path, calls.filter(c => c.path === path).length]));
      const prior = counts(); fail = false;
      await chart(page).getByRole('button', { name: 'Retry skills', exact: true }).focus(); await page.keyboard.press('Enter');
      await expect(chart(page).getByRole('alert')).toHaveCount(0);
      await expect(chart(page).getByRole('heading', { level: 3 })).toBeFocused();
      expect(counts()).toEqual({ ...prior, '/api/stats/skills': prior['/api/stats/skills'] + 1 });
      await expect(action).toBeVisible(); await expectWholeWords(chart(page), 4);
      await chart(page).scrollIntoViewIfNeeded();
      const geometry = await page.locator('main').evaluate(main => ({ width: main.clientWidth, scroll: main.scrollWidth,
        rootFont: getComputedStyle(document.documentElement).fontSize }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1); expect(geometry.rootFont).toBe(`${16 * scale}px`);
      const after = await get('/api/test/state'); expect(after).toEqual(before);
      expect(errors).toEqual([]); expect(commands).toEqual([]);
      await page.screenshot({ path: info.outputPath('dashboard-count-final.png') });
      await action.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath('dashboard-count-row.png') });
      await chart(page).locator('.category-chart-footnote').scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath('dashboard-count-scope.png') });
      await writeFile(info.outputPath('dashboard-count-report.json'), JSON.stringify({ width, scale, project: info.project.name,
        expected, frozen, selectedSkill: skill, browserTotal: result.total, csvRows: rows.length, geometry,
        actionName: await action.getAttribute('aria-label'),
        actionDescription: await action.evaluate(button => button.getAttribute('aria-describedby').split(/\s+/).map(id => document.getElementById(id).textContent).join(' ')),
        before, after, errors, commands, calls }, null, 2) + '\n');
    } finally { await page.unrouteAll({ behavior: 'wait' }); }
  });
}
