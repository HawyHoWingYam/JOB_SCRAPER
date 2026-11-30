import { test, expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const api = process.env.MODAL_IME_NATIVE_API;
const evidenceDir = process.env.MODAL_IME_EVIDENCE_DIR;
const layouts = [1366, 760, 320].flatMap(width => [1, 2].map(scale => ({ width, scale })));

async function escape(cdp, keyCode) {
  for (const type of ['keyDown', 'keyUp']) await cdp.send('Input.dispatchKeyEvent', {
    type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: keyCode,
  });
}

async function events(page) {
  // Capture sees cancel before its target handler. Inspect the retained native
  // event after dispatch to measure its final defaultPrevented value.
  return page.evaluate(() => (window.modalImeEvents || []).map(({ nativeEvent, ...data }) => ({
    ...data, prevented: nativeEvent.defaultPrevented,
  })));
}

test.afterEach(async ({ page }, info) => {
  if (!evidenceDir || info.status === info.expectedStatus) return;
  await mkdir(evidenceDir, { recursive: true });
  const name = `${info.project.name}-${info.title.replaceAll(/[^a-zA-Z0-9]+/g, '-')}-failure`;
  await writeFile(`${evidenceDir}/${name}.json`, JSON.stringify(await events(page), null, 2) + '\n');
  await page.screenshot({ path: `${evidenceDir}/${name}.png` });
});

for (const { width, scale } of layouts) test(`IME modal cancel and real Manual/Company continuation at ${width}px ${scale * 100}%`, async ({ page }, info) => {
  test.skip(!api, 'Requires explicit task-owned PostgreSQL API');
  expect(new URL(api).origin).toBe('http://127.0.0.1:8028');
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(scale => {
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true });
    window.modalImeEvents = [];
    for (const type of ['keydown', 'keyup', 'cancel', 'compositionstart', 'compositionend']) {
      document.addEventListener(type, event => window.modalImeEvents.push({
        type, key: event.key, keyCode: event.keyCode, composing: event.isComposing,
        trusted: event.isTrusted, nativeEvent: event,
        target: event.target.id || event.target.getAttribute('aria-label'), value: event.target.value,
      }), true);
    }
  }, scale);
  if (width === 320 && scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  const requests = [], errors = [], prompts = [];
  let accept = false;
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', async dialog => {
    prompts.push({ type: dialog.type(), message: dialog.message() });
    if (accept) await dialog.accept(); else await dialog.dismiss();
  });
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/')) requests.push({ path, method: request.method(),
      body: request.postData() ? request.postDataJSON() : null,
      key: request.headers()['idempotency-key'] ?? null });
  });
  const commands = () => requests.filter(r => ['POST', 'PATCH'].includes(r.method) && r.path.startsWith('/api/jobs/manual'));
  const state = async () => {
    const response = await page.request.get(`${api}/api/test/modal-ime-state`);
    expect(response.ok()).toBe(true); return response.json();
  };
  const before = await state();
  const title = `Modal IME ${info.project.name} ${width}-${scale}`;
  await page.goto('/#add-job');
  await page.getByLabel('Job Title', { exact: false }).fill(title);
  await page.getByLabel('Description', { exact: true }).fill('Original saved description');
  const company = page.getByRole('combobox', { name: 'Search Company', exact: true });
  await company.fill('中文'); await page.mouse.move(0, 0);
  await expect(page.locator('[role="listbox"] [role="option"]')).toHaveCount(2);
  await company.press('ArrowDown'); await company.press('Enter');
  const companyName = await company.inputValue();
  const createPromise = page.waitForResponse(r => r.url().endsWith('/api/jobs/manual') && r.request().method() === 'POST');
  await page.getByRole('main').getByRole('button', { name: 'Add Job', exact: true }).click();
  const createdHttp = await createPromise; expect(createdHttp.ok()).toBe(true);
  const created = await createdHttp.json();
  await expect(page.getByRole('status')).toContainText('was added successfully');
  const afterCreate = await state();
  await page.getByRole('link', { name: 'Browse jobs' }).click();
  const input = page.getByRole('textbox', { name: 'Search Job Description', exact: true });
  const draft = 'Unapplied Browser draft 中文';
  await input.fill(draft);
  const opener = page.getByRole('button', { name: `View ${title} at ${companyName}`, exact: true });
  await opener.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Edit Manual Job', exact: true }).click();
  const description = dialog.getByLabel('Description', { exact: true });
  await description.fill(''); await description.focus();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: '中文未保存', selectionStart: 5, selectionEnd: 5 });
  await expect(description).toHaveValue('中文未保存');
  await escape(cdp, 27);
  expect(prompts).toHaveLength(0);
  await expect(description).toHaveValue('中文未保存'); await expect(description).toBeFocused();
  await expect(dialog).toBeVisible(); expect(commands()).toHaveLength(1);
  const compositionEvents = await events(page);
  const composingEscape = compositionEvents.filter(e => e.type === 'keydown' && e.key === 'Escape' && e.composing);
  expect(composingEscape).toHaveLength(1);
  expect(composingEscape[0]).toMatchObject({ keyCode: 27, trusted: true, prevented: false });
  const composingCancel = compositionEvents.filter(e => e.type === 'cancel');
  expect(composingCancel).toHaveLength(1);
  expect(composingCancel[0]).toMatchObject({ trusted: true, prevented: true });
  expect(await state()).toEqual(afterCreate);
  await cdp.send('Input.insertText', { text: '中文未保存' });
  await escape(cdp, 229);
  expect(prompts).toHaveLength(0); await expect(description).toBeFocused();
  await expect(description).toHaveValue('中文未保存');
  await description.press('Escape');
  expect(prompts).toHaveLength(1); expect(prompts[0].type).toBe('confirm');
  expect(prompts[0].message).toContain('Discard unsaved Job changes');
  await expect(description).toHaveValue('中文未保存'); await expect(description).toBeFocused();
  expect(await state()).toEqual(afterCreate);
  const patchPromise = page.waitForResponse(r => r.url().includes(`/api/jobs/manual/${created.id}`) && r.request().method() === 'PATCH');
  await dialog.getByRole('button', { name: 'Save Job', exact: true }).click();
  expect((await patchPromise).ok()).toBe(true);
  await expect(dialog.getByRole('button', { name: 'Edit Manual Job', exact: true })).toBeFocused();
  const afterSave = await state();
  await dialog.getByRole('button', { name: 'Edit Manual Job', exact: true }).click();
  await description.fill('Explicit discard keeps the saved Chinese text'); await description.focus();
  // A distinct native requestClose still invokes the owner's dirty guard.
  await dialog.evaluate(element => element.requestClose());
  expect(prompts).toHaveLength(2); await expect(description).toBeFocused();
  await expect(description).toHaveValue('Explicit discard keeps the saved Chinese text');
  accept = true; await dialog.evaluate(element => element.requestClose()); accept = false;
  expect(prompts).toHaveLength(3); await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused(); await expect(input).toHaveValue(draft);
  expect(commands()).toHaveLength(2); expect(await state()).toEqual(afterSave);
  const current = await page.request.get(`${api}/api/jobs/${created.id}`);
  expect(current.ok()).toBe(true); const saved = await current.json();
  expect(saved.description).toBe('中文未保存'); expect(saved.title).toBe(title);
  expect(commands()[1].body.description).toBe('中文未保存');
  expect(commands()[0].key).toBeTruthy(); expect(commands()[1].key).toBeTruthy();
  expect(commands()[1].key).not.toBe(commands()[0].key);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /^Export \d+ results$/ }).click();
  const csv = await readFile(await (await downloadPromise).path(), 'utf8');
  expect(csv).toContain(title); expect(csv).toContain('中文未保存');
  const manualEvents = await events(page);
  await page.goto('/#companies');
  await page.getByLabel('Status', { exact: true }).selectOption('all');
  const companyOpener = page.getByRole('button', { name: 'Open details for 中文科技公司', exact: true });
  await companyOpener.click();
  const companyDialog = page.getByRole('dialog');
  const close = companyDialog.getByRole('button', { name: 'Close company details', exact: true });
  await expect(close).toBeFocused();
  await escape(cdp, 229);
  await expect(companyDialog).toBeVisible(); await expect(close).toBeFocused();
  await close.press('Escape');
  await expect(companyDialog).toHaveCount(0); await expect(companyOpener).toBeFocused();
  expect(await state()).toEqual(afterSave);
  expect(prompts).toHaveLength(3); expect(errors).toEqual([]);
  const companyEvents = await events(page);
  const changed = Object.keys(before).filter(name => JSON.stringify(before[name]) !== JSON.stringify(afterSave[name]));
  expect(changed.sort()).toEqual(['event_outbox', 'jobs', 'manual_job_evidence', 'manual_job_mutation_receipts']);
  expect(afterSave.jobs.rows).toBe(before.jobs.rows + 1);
  expect(afterSave.manual_job_mutation_receipts.rows).toBe(before.manual_job_mutation_receipts.rows + 2);
  if (evidenceDir) {
    await mkdir(evidenceDir, { recursive: true }); const name = `${info.project.name}-${width}-${scale}`;
    await writeFile(`${evidenceDir}/${name}.json`, JSON.stringify({ requests, errors, prompts, manualEvents,
      companyEvents, before, afterCreate, afterSave, changed, saved, csv }, null, 2) + '\n');
    await page.screenshot({ path: `${evidenceDir}/${name}.png` });
  }
});
