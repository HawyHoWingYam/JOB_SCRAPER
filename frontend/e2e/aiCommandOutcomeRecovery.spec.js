import { expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { test } from './routeLifecycle';
import { expectWholeWords } from './textGeometryAssertions';

const api = process.env.AI_COMMAND_API;
const research = process.env.AI_COMMAND_RESEARCH;

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`Actual AI commands keep uncertain receipts without replay at ${width}/${scale * 100}%`, async ({ page, request, routes }, info) => {
    test.skip(!api, 'Requires fresh owned PostgreSQL/Redis AI command canary');
    const get = async path => {
      const response = await request.get(`${api}${path}`); expect(response.status()).toBe(200); return response.json();
    };
    const fixtureHttp = await request.post(`${api}/api/test/ai-command/fixture`);
    expect(fixtureHttp.status()).toBe(200); const fixture = await fixtureHttp.json();
    const persisted = { filters: { source_sites: ['jobsdb'], source_classification_ids: [], source_subclassification_ids: [],
      posted_date_from: fixture.date, posted_date_to: fixture.date }, limit: 1 };
    const before = await get('/api/test/ai-command/state');
    const calls = [], errors = [], receipts = [];
    let lose = 'create', badReview = false, holdReview = false, releaseCheck;
    let checkGate;
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const req = route.request(), url = new URL(req.url()), path = url.pathname + url.search;
      calls.push({ path, method: req.method(), body: req.postDataJSON() });
      const response = await route.fetch({ url: `${api}${path}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      const kind = req.method() === 'POST' && url.pathname === '/api/ai/runs' ? 'create'
        : req.method() === 'POST' && path.endsWith('/retry-failed') ? 'retry'
          : req.method() === 'POST' && path.endsWith('/stop') ? 'stop' : null;
      if (kind) {
        const receipt = await response.json(); receipts.push({ kind, receipt });
        if (lose === kind) {
          if (kind === 'retry') await route.abort('failed');
          else await route.fulfill({ response, json: {} });
          return;
        }
      }
      if (holdReview && url.searchParams.get('limit') === '20') await checkGate;
      if (badReview && url.searchParams.get('limit') === '20') await route.fulfill({ response, json: { runs: [null] } });
      else await route.fulfill({ response });
    });
    await page.setViewportSize({ width, height: 900 });
    if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(({ persisted, scale }) => {
      localStorage.setItem('ai-enrichment-filtered-run:v1', JSON.stringify(persisted));
      document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${scale * 100}%`; }, { once: true });
    }, { persisted, scale });
    await page.goto('/#ai');
    const region = page.getByRole('region', { name: 'Unconfirmed AI run command', exact: true });
    const launch = page.getByRole('button', { name: 'Run 1 filtered jobs', exact: true });
    await expect(launch).toBeEnabled(); await launch.click();
    await expect(region).toBeVisible(); await expect(region).toContainText('The command may have been accepted');
    const created = receipts.find(value => value.kind === 'create').receipt;
    expect(created.id).toBeTruthy(); expect(created.job_ids).toEqual([fixture.id]);
    await expect.poll(async () => (await get(`/api/ai/runs/${created.id}`)).status).toBe('completed_with_failures');
    await page.reload(); await expect(region).toBeVisible();
    const stored = await page.evaluate(() => localStorage.getItem('ai-enrichment-filtered-run:v1'));
    const check = region.getByRole('button', { name: 'Check current runs', exact: true });
    const acknowledged = region.getByRole('button', { name: 'I have reviewed current runs', exact: true });
    const keyCheck = async () => { await check.focus(); await page.keyboard.press('Enter'); };
    try {
    const commandCount = async () => (await get('/api/test/ai-command/state')).commands.length;
    expect(await commandCount()).toBe(before.commands.length + 1);
    badReview = true; await keyCheck();
    await expect(region).toContainText('Run history response is unavailable');
    await expect(acknowledged).toHaveCount(0); await expect(launch).toBeDisabled();
    badReview = false;
    holdReview = true; checkGate = new Promise(resolve => { releaseCheck = resolve; });
    const beforeCheckReads = calls.filter(call => call.path.includes('limit=20')).length;
    await keyCheck(); await expect(check).toHaveAttribute('aria-busy', 'true');
    await check.scrollIntoViewIfNeeded();
    const checkBox = await check.boundingBox();
    await page.mouse.click(checkBox.x + checkBox.width / 2, checkBox.y + checkBox.height / 2);
    await page.keyboard.press('Enter'); await page.keyboard.press('Space');
    await check.evaluate(button => { button.click(); button.click(); });
    expect(calls.filter(call => call.path.includes('limit=20'))).toHaveLength(beforeCheckReads + 1);
    const laterFocus = page.getByLabel('Pending Limit', { exact: true }); await laterFocus.focus();
    releaseCheck(); holdReview = false;
    await expect(region).toContainText('Current records were read successfully.');
    await expect(laterFocus).toBeFocused();
    expect(await commandCount()).toBe(before.commands.length + 1);
    const review = async () => {
      const count = await commandCount();
      await keyCheck(); await expect(region).toContainText('Current records were read successfully.');
      await expect(acknowledged).toBeEnabled();
      expect(await commandCount()).toBe(count);
      await acknowledged.focus(); await page.keyboard.press('Enter');
      await expect(region).toHaveCount(0);
      await expect(page.locator('.ai-console-refresh')).toBeFocused();
    };
    await review();
    const createdCard = page.getByTestId('run-monitor-card').filter({ hasText: created.id });
    await expect(createdCard).toContainText('Failure count 1');
    lose = 'retry'; await createdCard.getByRole('button', { name: 'Retry failed jobs (1)', exact: true }).click();
    await expect(region).toBeVisible();
    const retried = receipts.find(value => value.kind === 'retry').receipt;
    expect(retried.id).not.toBe(created.id); expect(retried.job_ids).toEqual([fixture.id]);
    await expect.poll(async () => (await get(`/api/ai/runs/${retried.id}`)).status).toBe('running');
    expect(await commandCount()).toBe(before.commands.length + 2);
    await review();
    const activeCard = page.getByTestId('run-monitor-card').filter({ hasText: retried.id });
    await expect(activeCard).toContainText('running');
    lose = 'stop'; await activeCard.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(region).toBeVisible();
    await expect.poll(async () => (await get(`/api/ai/runs/${retried.id}`)).status).toBe('stopping');
    expect(await commandCount()).toBe(before.commands.length + 3);
    await expectWholeWords(check, 5);
    const geometry = await region.evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth,
      main: [document.querySelector('main').clientWidth, document.querySelector('main').scrollWidth],
      checkFont: getComputedStyle(element.querySelector('button')).fontSize }));
    expect(geometry.scroll).toBeLessThanOrEqual(geometry.width + 1);
    expect(geometry.main[1]).toBeLessThanOrEqual(geometry.main[0] + 1);
    expect(geometry.checkFont).toBe(`${14 * scale}px`);
    if (research && width === 320 && scale === 2) {
      await mkdir(`${research}/screenshots`, { recursive: true }); await check.scrollIntoViewIfNeeded();
      await region.screenshot({ path: `${research}/screenshots/${info.project.name}-uncertain-command.png` });
    }
    await review();
    const release = await request.post(`${api}/api/test/ai-command/release?title=${encodeURIComponent(fixture.title)}`);
    expect(release.status()).toBe(200);
    await expect.poll(async () => (await get(`/api/ai/runs/${retried.id}`)).status).toBe('cancelled');
    const finalRun = await get(`/api/ai/runs/${retried.id}`);
    expect(finalRun.completed_items).toBe(1); expect(finalRun.pending_items).toBe(0);
    const final = await get('/api/test/ai-command/state');
    expect(final.commands.slice(before.commands.length).map(value => value.path)).toEqual([
      '/api/ai/runs', `/api/ai/runs/${created.id}/retry-failed`, `/api/ai/runs/${retried.id}/stop`,
    ]);
    expect(final.inputs.filter(value => value.title === fixture.title).map(value => value.attempt)).toEqual([1, 2]);
    expect(final.tables.job_related_jobs_snapshots.rows).toBe(before.tables.job_related_jobs_snapshots.rows + 1);
    expect(final.tables.current_job_skill_assignments.rows).toBe(before.tables.current_job_skill_assignments.rows + 1);
    const published = final.published.find(value => value.id === fixture.id);
    expect(published.summary).toBe('Current Python platform role.');
    expect(published.skills).toEqual(['backend.python']);
    expect(published.snapshot_hash).toBe(published.input_fingerprint); expect(published.success_events).toBe(1);
    const allowedChanges = new Set(['jobs', 'enrichment_runs', 'enrichment_run_items', 'job_related_jobs_snapshots',
      'current_job_skill_assignments', 'current_job_skill_mentions', 'event_outbox']);
    for (const name of Object.keys(before.tables)) if (!allowedChanges.has(name)) expect(final.tables[name]).toEqual(before.tables[name]);
    expect(await page.evaluate(() => localStorage.getItem('ai-enrichment-filtered-run:v1'))).toBe(stored);
    expect(await page.evaluate(() => sessionStorage.getItem('ai-enrichment-command-review:v1'))).toBeNull();
    expect(errors).toEqual([]); await routes.remove();
    if (research) await writeFile(`${research}/native-${info.project.name}-${width}-${scale}.json`,
      JSON.stringify({ fixture, before, final, created, retried, finalRun, calls, receipts, errors, geometry }, null, 2) + '\n');
    } finally { releaseCheck?.(); }
  });
}
