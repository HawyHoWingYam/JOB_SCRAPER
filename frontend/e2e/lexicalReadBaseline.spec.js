import { expect, test } from '@playwright/test';
import { readFile, writeFile, access } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { launchZoomContext } from './browserZoom.js';

const api = process.env.READ_BASELINE_API;
const parseCsv = text => JSON.parse(execFileSync('python3', ['-c',
  'import csv,io,json,sys; print(json.dumps(list(csv.DictReader(io.StringIO(sys.stdin.read())))))'],
{ input: text, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));

test('native lexical read workflow baseline', async ({ baseURL }, info) => {
  test.skip(!api, 'Requires newly owned PostgreSQL read baseline API');
  const owned = await launchZoomContext(baseURL);
  const { page } = owned;
  const errors = [], commands = [], requests = [], flows = [];
  const report = { project: info.project.name, profile: owned.profile, errors, commands, requests, flows };
  await writeFile(info.outputPath('read-baseline-browser.json'), JSON.stringify(report, null, 2) + '\n');
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (!path.startsWith('/api/')) return;
    const method = request.method();
    const readPost = method === 'POST' && ['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(path);
    if (method !== 'GET' && !readPost) commands.push({ method, path });
    requests.push({ method, path, body: method === 'POST' ? request.postDataJSON() : null });
  });
  const get = async path => {
    const response = await page.request.get(api + path);
    expect(response.status()).toBe(200); return response.json();
  };
  try {
    if (process.env.READ_BASELINE_TIMEOUT_CANARY === '1') {
      test.setTimeout(2000);
      await page.waitForTimeout(10000);
    }
    const fixture = await get('/api/test/fixture');
    report.fixture = fixture;
    report.before = await get('/api/test/state');
    await page.goto('/#jobs');
    await owned.setZoom(1);
    report.metrics = await owned.metrics();
    report.zoom = await owned.receipt();
    const client = await owned.context.newCDPSession(page);
    report.browser = await client.send('Browser.getVersion');
    await client.detach();
    const input = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
    const ready = async count => {
      await expect(page.getByRole('region', { name: 'Job results', exact: true })).toHaveAttribute('aria-busy', 'false');
      await expect(page.locator('.job-card')).toHaveCount(count);
      await expect(page.getByRole('status', { name: 'Refreshing filter counts', exact: true })).toHaveCount(0);
      await expect(page.getByRole('alert', { name: 'Job results read', exact: true })).toHaveCount(0);
    };
    await ready(24);
    for (let index = 0; index < 6; index += 1) {
      const flow = { index, state: index === 0 ? 'first observed browser workflow' : 'later same-page workflow' };
      await input.fill('Python');
      const filters = page.getByRole('button', { name: 'Filters', exact: true });
      if (await filters.getAttribute('aria-expanded') === 'false') await filters.click();
      await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('jobsdb');
      let start = performance.now();
      await page.getByRole('button', { name: 'New search', exact: true }).click();
      await ready(24);
      const exportButton = page.getByRole('button', { name: `Export ${fixture.selected_total} results`, exact: true });
      await expect(exportButton).toBeEnabled();
      flow.search_ms = performance.now() - start;
      await input.fill('Unapplied later draft 中文');
      const card = page.locator('.job-card').filter({ has: page.getByRole('heading', { name: fixture.detail_title, exact: true }) });
      const opener = card.getByRole('button', { name: `View ${fixture.detail_title} at Catalog jobsdb`, exact: true });
      start = performance.now();
      await opener.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('heading', { name: fixture.detail_title, exact: true })).toBeVisible();
      await expect(dialog.locator('#job-description')).toContainText('Saved posting 中文, "quoted".');
      await expect(dialog.locator('#job-ai-insights')).toContainText(fixture.ai_summary);
      await expect(dialog.locator('#job-company-description')).toContainText('Company evidence 香港, "quoted"');
      flow.detail_ms = performance.now() - start;
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0); await expect(opener).toBeFocused();
      await expect(input).toHaveValue('Unapplied later draft 中文');
      start = performance.now();
      const pending = page.waitForEvent('download');
      await exportButton.click();
      const download = await pending;
      expect(await download.failure()).toBeNull();
      const text = await readFile(await download.path(), 'utf8');
      flow.download_ms = performance.now() - start;
      const rows = parseCsv(text);
      expect(rows).toHaveLength(fixture.selected_total);
      expect(rows.map(row => row.job_id).sort()).toEqual(fixture.selected_job_ids);
      const alpha = rows.find(row => row.job_id === fixture.detail_job_id);
      expect(alpha.title).toBe(fixture.detail_title);
      expect(alpha.description_text).toBe(fixture.csv_description);
      expect(alpha.ai_summary).toBe(fixture.ai_summary);
      expect(alpha.company_ai_description).toBe(fixture.company_description);
      flow.csv = { rows: rows.length, bytes: Buffer.byteLength(text), sha256: createHash('sha256').update(text).digest('hex'),
        filename: download.suggestedFilename() };
      await expect(input).toHaveValue('Unapplied later draft 中文');
      await input.fill('baseline_absent_token');
      await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('jobsdb');
      start = performance.now();
      await page.getByRole('button', { name: 'New search', exact: true }).click();
      await ready(0);
      await expect(page.getByRole('status', { name: 'Empty job results', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Export 0 results', exact: true })).toBeDisabled();
      flow.empty_ms = performance.now() - start;
      flows.push(flow);
    }
    report.after = await get('/api/test/state');
    expect(report.after).toEqual(report.before); expect(commands).toEqual([]); expect(errors).toEqual([]);
    expect(flows).toHaveLength(6);
    expect(report.metrics.innerWidth).toBe(1280); expect(report.metrics.innerHeight).toBe(900);
    expect(report.metrics.rootFont).toBe('16px'); expect(report.zoom.zoom).toBe(1);
    await owned.capture(info.outputPath('final-native.png'));
  } catch (error) {
    report.failure = error.message;
    throw error;
  } finally {
    await owned.close();
    report.profileRemoved = await access(owned.profile).then(() => false, () => true);
    await writeFile(info.outputPath('read-baseline-browser.json'), JSON.stringify(report, null, 2) + '\n');
    expect(report.profileRemoved).toBe(true);
  }
});
