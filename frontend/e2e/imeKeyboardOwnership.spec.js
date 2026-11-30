import { test, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { JOB_BROWSER_SESSION_KEY } from '../src/components/jobBrowserSessionStorage';
import { JOB_BROWSER_SEARCH_HISTORY_KEY } from '../src/components/jobBrowserSearchHistory';

const api = process.env.IME_NATIVE_API;
const evidenceDir = process.env.IME_EVIDENCE_DIR;
const layouts = [1366, 760, 320].flatMap(width => [1, 2].map(scale => ({ width, scale })));

test.afterEach(async ({ page }, info) => {
  if (!evidenceDir || info.status === info.expectedStatus) return;
  await mkdir(evidenceDir, { recursive: true });
  const name = `${info.project.name}-${info.title.replaceAll(/[^a-zA-Z0-9]+/g, '-')}-failure`;
  await writeFile(`${evidenceDir}/${name}.json`, JSON.stringify(await page.evaluate(() => window.imeEvents || []), null, 2) + '\n');
  await page.screenshot({ path: `${evidenceDir}/${name}.png` });
});

async function key(cdp, name, keyCode) {
  const codes = { Enter: 13, ArrowDown: 40, ArrowUp: 38 };
  for (const type of ['keyDown', 'keyUp']) {
    await cdp.send('Input.dispatchKeyEvent', { type, key: name, code: name,
      windowsVirtualKeyCode: keyCode ?? codes[name] });
  }
}

async function composition(cdp, text) {
  await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
}

async function storage(page) {
  return page.evaluate(([sessionKey, historyKey]) => ({ hash: location.hash,
    session: sessionStorage.getItem(sessionKey), history: localStorage.getItem(historyKey) }),
  [JOB_BROWSER_SESSION_KEY, JOB_BROWSER_SEARCH_HISTORY_KEY]);
}

for (const { width, scale } of layouts) test(`IME search, paging and Manual create/edit at ${width}px ${scale * 100}%`, async ({ page }, info) => {
  test.skip(!api, 'Requires explicit task-owned PostgreSQL API');
  expect(new URL(api).origin).toBe('http://127.0.0.1:8027');
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
    document.documentElement.style.fontSize = `${scale * 100}%`;
  }, { once: true }), scale);
  await page.addInitScript(() => {
    window.imeEvents = [];
    for (const type of ['keydown', 'compositionstart', 'compositionend']) document.addEventListener(type, event => {
      queueMicrotask(() => window.imeEvents.push({ type, key: event.key, keyCode: event.keyCode,
        composing: event.isComposing, trusted: event.isTrusted, prevented: event.defaultPrevented,
        target: event.target.id || event.target.getAttribute('aria-label'), value: event.target.value }));
    });
  });
  if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  const requests = [], errors = [], responses = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/')) requests.push({
      path: new URL(request.url()).pathname, method: request.method(),
      body: request.postData() ? request.postDataJSON() : null,
      key: request.headers()['idempotency-key'] ?? null,
    });
  });
  page.on('response', response => { if (new URL(response.url()).pathname.startsWith('/api/')) responses.push({
    path: new URL(response.url()).pathname, status: response.status(),
  }); });
  const searches = () => requests.filter(r => r.path === '/api/jobs/search');
  const commands = () => requests.filter(r => ['POST', 'PATCH'].includes(r.method)
    && !['/api/jobs/search', '/api/jobs/search/facets', '/api/jobs/search/export'].includes(r.path));
  const state = async () => {
    const response = await page.request.get(`${api}/api/test/ime-state`);
    expect(response.ok()).toBe(true); return response.json();
  };
  const before = await state();
  await page.goto('/#jobs');
  const cdp = await page.context().newCDPSession(page);
  const input = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
  const ready = async () => {
    await expect(input).not.toHaveAttribute('readonly', '');
    await expect(page.locator('.job-card').first()).toBeVisible();
  };
  await ready();
  for (const [action, text] of [['replace', '中文工程師'], ['edit', '資料分析師']]) {
    if (action === 'edit') await page.getByRole('button', { name: 'Edit layer', exact: true }).click();
    await input.fill(''); await input.focus();
    const unchanged = await storage(page), count = searches().length;
    await composition(cdp, text); await expect(input).toHaveValue(text);
    await key(cdp, 'Enter');
    expect(searches()).toHaveLength(count);
    await expect(input).toHaveValue(text); await expect(input).toBeFocused();
    expect(await storage(page)).toEqual(unchanged);
    await cdp.send('Input.insertText', { text });
    await key(cdp, 'Enter', 229);
    expect(searches()).toHaveLength(count);
    expect(await storage(page)).toEqual(unchanged);
    await input.press('Enter'); await ready();
    expect(searches()).toHaveLength(count + 1);
    expect(searches().at(-1).body.scope.layers).toEqual([expect.objectContaining({ client_id: 'root', text_expression: text })]);
    await expect(page.getByRole('group', { name: 'Layer 1', exact: true })).toContainText(text);
  }
  // The shared numeric input still pages only on an ordinary explicit Enter.
  const jump = page.getByRole('spinbutton', { name: 'Jump to page', exact: true });
  await jump.fill('2'); await jump.focus();
  const pageReads = searches().length;
  await key(cdp, 'Enter', 229);
  expect(searches()).toHaveLength(pageReads); await expect(jump).toHaveValue('2');
  await jump.press('Enter'); await ready();
  expect(searches().at(-1).body.page).toBe(2);
  expect(searches().at(-1).body.scope.layers[0].text_expression).toBe('資料分析師');
  const searchEvents = await page.evaluate(() => window.imeEvents);
  expect(searchEvents.filter(e => e.type === 'keydown' && e.key === 'Enter' && e.composing)).toHaveLength(2);
  expect(searchEvents.filter(e => e.composing).every(e => e.trusted && !e.prevented)).toBe(true);
  const boundaryKeys = searchEvents.filter(e => e.type === 'keydown' && e.keyCode === 229);
  expect(boundaryKeys).toHaveLength(3);
  expect(boundaryKeys.every(e => e.trusted && !e.composing && !e.prevented)).toBe(true);
  await page.reload(); await ready();
  await expect(page.getByRole('group', { name: 'Layer 1', exact: true })).toContainText('資料分析師');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Export \d+ results$/ }).click();
  const csv = await readFile(await (await downloadPromise).path(), 'utf8');
  expect(csv).toContain('Chinese input control'); expect(csv).toContain('ime-job-');
  expect(await state()).toEqual(before); expect(commands()).toEqual([]);

  const title = `IME ${info.project.name} ${width}-${scale} 工程師`;
  await page.goto('/#add-job');
  await page.getByLabel('Job Title', { exact: false }).fill(title);
  await page.getByLabel('Description', { exact: true }).fill(`${title} 中文工程師`);
  const choose = async (owner, index) => {
    const combo = owner.getByRole('combobox', { name: 'Search Company', exact: true });
    const suggestions = owner.locator('[role="listbox"] [role="option"]');
    const commandCount = commands().length;
    await combo.fill(''); await combo.focus();
    // Suggestions can appear under the last pointer and legitimately activate
    // an option via mouseenter. This journey owns keyboard input independently.
    await page.mouse.move(0, 0);
    await composition(cdp, '中文');
    await expect(suggestions).toHaveCount(2);
    for (const name of ['ArrowDown', 'ArrowUp', 'Enter']) {
      await key(cdp, name);
      await expect(combo).not.toHaveAttribute('aria-activedescendant', /.+/);
      await expect(combo).toHaveValue('中文');
      await expect(suggestions).toHaveCount(2);
      expect(commands()).toHaveLength(commandCount);
    }
    await cdp.send('Input.insertText', { text: '中文' });
    await expect(suggestions).toHaveCount(2);
    await combo.press('ArrowDown');
    if (index === 1) await combo.press('ArrowDown');
    const selected = await suggestions.nth(index).textContent();
    const active = await combo.getAttribute('aria-activedescendant');
    await key(cdp, 'Enter', 229);
    await expect(combo).toHaveAttribute('aria-activedescendant', active);
    await expect(suggestions).toHaveCount(2);
    expect(commands()).toHaveLength(commandCount);
    await combo.press('Enter');
    await expect(suggestions).toHaveCount(0);
    await expect(combo).toBeFocused();
    const name = await combo.inputValue(); expect(selected).toContain(name);
    return name;
  };
  const createName = await choose(page, 0);
  expect(await state()).toEqual(before);
  const createdPromise = page.waitForResponse(r => r.url().endsWith('/api/jobs/manual') && r.request().method() === 'POST');
  await page.getByRole('main').getByRole('button', { name: 'Add Job', exact: true }).click();
  const createHttp = await createdPromise; expect(createHttp.ok()).toBe(true);
  const created = await createHttp.json();
  await expect(page.getByRole('status')).toContainText('was added successfully');
  expect(commands()).toHaveLength(1); expect(commands()[0].body.title).toBe(title);
  expect(commands()[0].key).toBeTruthy();
  const createEvents = await page.evaluate(() => window.imeEvents);
  await page.evaluate(() => { window.imeEvents = []; });
  const afterCreate = await state();
  await page.getByRole('link', { name: 'Browse jobs' }).click(); await ready();
  await input.fill(title); await input.press('Enter'); await ready();
  await page.getByRole('button', { name: `View ${title} at ${createName}`, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Edit Manual Job', exact: true }).click();
  await dialog.getByLabel('Job Title', { exact: false }).fill(`${title} updated`);
  const editName = await choose(dialog, 1);
  expect(await state()).toEqual(afterCreate);
  const patchPromise = page.waitForResponse(r => r.url().includes(`/api/jobs/manual/${created.id}`) && r.request().method() === 'PATCH');
  await dialog.getByRole('button', { name: 'Save Job', exact: true }).click();
  const patchHttp = await patchPromise; expect(patchHttp.ok()).toBe(true);
  await expect(dialog.getByRole('heading', { name: `${title} updated`, exact: true })).toBeVisible();
  expect(commands()).toHaveLength(2); expect(commands()[1].body.company.company_id).not.toBe(commands()[0].body.company.company_id);
  expect(commands()[1].key).toBeTruthy();
  const current = await page.request.get(`${api}/api/jobs/${created.id}`);
  expect(current.ok()).toBe(true); const saved = await current.json();
  expect(saved.title).toBe(`${title} updated`); expect(saved.company_name).toBe(editName);
  expect(saved.company_id).toBe(commands()[1].body.company.company_id);
  expect(saved.description).toBe(`${title} 中文工程師`);
  const after = await state();
  const allowed = ['jobs', 'manual_job_evidence', 'manual_job_mutation_receipts', 'event_outbox',
    'job_source_attribute_projections', 'job_source_classification_paths', 'job_source_classification_path_nodes',
    'job_source_employment_labels', 'job_employment_types', 'job_related_jobs_snapshots', 'job_related_jobs_snapshot_items'];
  const changed = Object.keys(after).filter(name => JSON.stringify(after[name]) !== JSON.stringify(before[name]));
  expect(changed.every(name => allowed.includes(name))).toBe(true);
  expect(after.jobs.rows).toBe(before.jobs.rows + 1);
  expect(after.manual_job_mutation_receipts.rows).toBe(before.manual_job_mutation_receipts.rows + 2);
  expect(after.companies).toEqual(before.companies);
  const editEvents = await page.evaluate(() => window.imeEvents);
  for (const events of [createEvents, editEvents]) {
    const companyKeys = events.filter(e => e.type === 'keydown' && e.target === 'company-search-input' && e.composing);
    expect(companyKeys.map(e => e.key)).toEqual(['ArrowDown', 'ArrowUp', 'Enter']);
    expect(companyKeys.every(e => e.trusted && !e.prevented)).toBe(true);
  }
  expect(errors).toEqual([]);
  if (evidenceDir) {
    await mkdir(evidenceDir, { recursive: true });
    const name = `${info.project.name}-${width}-${scale}`;
    await writeFile(`${evidenceDir}/${name}.json`, JSON.stringify({ requests, responses, errors, searchEvents, createEvents, editEvents,
      before, afterCreate, after, changed, saved, csv }, null, 2) + '\n');
    await page.screenshot({ path: `${evidenceDir}/${name}.png` });
  }
});
