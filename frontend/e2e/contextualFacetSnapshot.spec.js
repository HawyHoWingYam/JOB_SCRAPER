import { test, expect } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

const api = process.env.READ_BASELINE_API;
const parseCsv = text => JSON.parse(execFileSync('python3', ['-c',
  'import csv,io,json,sys; print(json.dumps(list(csv.DictReader(io.StringIO(sys.stdin.read())))))'],
{ input: text, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));

for (const width of [760, 320]) {
  test(`contextual facet scope survives pages detail CSV reload at ${width}`, async ({ page }, info) => {
    test.skip(!api, 'Requires owned actual PostgreSQL facet fixture');
    await page.setViewportSize({ width, height: 900 });
    const commands = [], errors = [], searches = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (!path.startsWith('/api/')) return;
      if (request.method() !== 'GET' && !['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(path)) commands.push(path);
      if (path === '/api/jobs/search') searches.push(request.postDataJSON());
    });
    const get = async path => {
      const response = await page.request.get(api + path); expect(response.status()).toBe(200); return response.json();
    };
    const fixture = await get('/api/test/fixture'), before = await get('/api/test/state');
    const total = fixture.repeats + 2;
    const ready = async count => {
      await expect(page.getByRole('region', { name: 'Job results', exact: true })).toHaveAttribute('aria-busy', 'false');
      await expect(page.locator('.job-card')).toHaveCount(count);
      await expect(page.getByRole('status', { name: 'Refreshing filter counts', exact: true })).toHaveCount(0);
    };
    await page.goto('/#jobs'); await ready(24);
    const input = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
    await input.fill('Python');
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('jobsdb');
    const selector = page.getByRole('button', { name: 'Source Classification Paths, 0 selected', exact: true });
    await expect(selector).toBeEnabled(); await selector.click();
    await page.getByRole('button', { name: 'Show children of JobsDB · Lowest order root', exact: true }).click();
    await page.getByRole('checkbox', { name: `JobsDB · Earlier UUID root / Earlier UUID child (${total} jobs)`, exact: true }).check();
    await page.getByRole('button', { name: 'New search', exact: true }).click(); await ready(24);
    const exportButton = page.getByRole('button', { name: `Export ${total} results`, exact: true });
    await expect(exportButton).toBeEnabled();
    const committed = searches.at(-1).scope;
    expect(committed.layers[0].text_expression).toBe('Python');
    expect(committed.layers[0].structured_filters.source_classification_ids).toEqual(['jobsdb:shared']);
    await input.fill('Unapplied classification draft 中文');
    const nextResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/jobs/search'
      && response.request().postDataJSON().page === 2);
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    const second = await (await nextResponse).json();
    expect(second.page).toBe(2); expect(second.total).toBe(total);
    expect(second.applied_scope.layers[0].structured_filters.source_classification_ids).toEqual(['jobsdb:shared']);
    await ready(24); await expect(input).toHaveValue('Unapplied classification draft 中文');
    const previousResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/jobs/search'
      && response.request().postDataJSON().page === 1);
    await page.getByRole('button', { name: 'Previous', exact: true }).click();
    expect((await (await previousResponse).json()).total).toBe(total); await ready(24);
    const opener = page.getByRole('button', { name: `View ${fixture.detail_title} at Catalog jobsdb`, exact: true });
    await opener.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Chosen child'); await expect(dialog).toContainText('Other child');
    await expect(dialog.locator('#job-description')).toContainText('Saved posting 中文, "quoted".');
    await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(opener).toBeFocused();
    await expect(input).toHaveValue('Unapplied classification draft 中文');
    const pending = page.waitForEvent('download'); await exportButton.click();
    const download = await pending; expect(await download.failure()).toBeNull();
    const rows = parseCsv(await readFile(await download.path(), 'utf8'));
    expect(rows).toHaveLength(total);
    expect(rows.map(row => row.job_id).sort()).toEqual(fixture.selected_job_ids.filter(id => id !== 'catalog-empty'));
    const alpha = rows.find(row => row.job_id === fixture.detail_job_id);
    expect(alpha.ai_summary).toBe(fixture.ai_summary); expect(alpha.description_text).toBe(fixture.csv_description);
    await page.reload(); await ready(24); await expect(exportButton).toBeEnabled();
    expect(searches.at(-1).scope.layers[0].structured_filters.source_classification_ids).toEqual(['jobsdb:shared']);
    const geometry = await page.evaluate(() => ({ main: [document.querySelector('main').scrollWidth,
      document.querySelector('main').clientWidth], rootFont: getComputedStyle(document.documentElement).fontSize }));
    expect(geometry.main[0]).toBeLessThanOrEqual(geometry.main[1] + 1); expect(geometry.rootFont).toBe('16px');
    const after = await get('/api/test/state'); expect(after).toEqual(before);
    expect(commands).toEqual([]); expect(errors).toEqual([]);
    await page.screenshot({ path: info.outputPath('classified-final.png') });
    await writeFile(info.outputPath('classified-report.json'), JSON.stringify({ width, project: info.project.name,
      selected: total, before, after, searches, commands, errors, geometry, csvRows: rows.length }, null, 2) + '\n');
  });
}
