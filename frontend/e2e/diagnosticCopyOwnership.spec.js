import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { installClipboard, fault, settle, releaseAll } from './diagnosticClipboard.js';

const artifacts = process.env.DIAGNOSTIC_COPY_EVIDENCE_DIR;
const first = 'diagnostic-first-opaque/value+request-2026-10-11';
const second = 'diagnostic-second-opaque/value+request-2026-10-11';
const layouts = [[1366, 1], [1366, 2], [760, 1], [760, 2], [320, 1], [320, 2]];

async function open(page, context, info, width, scale, kind = 'success', forced = false) {
  if (!artifacts) throw Error('Use the guarded diagnostic-copy runner');
  await mkdir(artifacts, { recursive: true }); await page.setViewportSize({ width, height: 900 });
  if (forced) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  const browser = await installClipboard(page, context, kind, scale);
  const errors = [], apiCalls = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/')) apiCalls.push(request.url()); });
  await page.goto('/e2e/fixtures/requestDiagnosticHarness.html');
  const region = page.getByRole('region', { name: 'Diagnostic owner' });
  const copy = region.getByRole('button', { name: 'Copy diagnostic ID' });
  const states = [], stem = `${info.project.name}-${info.title.replace(/[^a-zA-Z0-9]+/g, '-')}`;
  const capture = async label => {
    const geometry = await page.evaluate(() => {
      const diagnostic = document.querySelector('.request-diagnostic'), copy = diagnostic?.querySelector('button');
      const status = diagnostic?.querySelector('[role="status"]');
      const bounds = copy?.getBoundingClientRect();
      return { viewport: innerWidth, body: [document.body.clientWidth, document.body.scrollWidth],
        root: [document.documentElement.clientWidth, document.documentElement.scrollWidth],
        font: diagnostic && getComputedStyle(diagnostic).fontSize,
        status: status && { text: status.textContent, color: getComputedStyle(status).color, state: status.dataset.copyState },
        button: bounds && { width: bounds.width, height: bounds.height },
        focused: document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent };
    });
    states.push({ label, geometry }); await page.screenshot({ path: path.join(artifacts, `${stem}-${label}.png`) });
    return geometry;
  };
  const finish = async assertErrors => {
    if (assertErrors) { expect(errors).toEqual([]); expect(apiCalls).toEqual([]); }
    await writeFile(path.join(artifacts, `${stem}-result.json`), JSON.stringify({ browser, width, scale, forced,
      errors, apiCalls, states, clipboard: await page.evaluate(() => ({ calls: window.__diagnosticCopy.calls,
        settled: window.__diagnosticCopy.settled })) }, null, 2));
  };
  return { region, copy, capture, finish, errors };
}

for (const kind of ['duplicate', 'replacement', 'getter']) {
  test(`Diagnostic copy baseline ${kind}`, async ({ page, context }, info) => {
    const f = await open(page, context, info, 1366, 1, kind === 'duplicate' ? 'hold' : kind === 'getter' ? 'getter' : 'success');
    try {
      await expect(f.region.locator('code')).toHaveText(first);
      if (kind === 'getter') expect(f.errors).toEqual([]);
      else {
        await f.copy.focus(); await page.keyboard.press('Enter');
        if (kind === 'duplicate') {
          await page.keyboard.press('Enter'); await page.keyboard.press('Space');
          await f.copy.evaluate(button => { button.click(); button.click(); });
          await f.capture('duplicate'); expect(await page.evaluate(() => window.__diagnosticCopy.calls.length)).toBe(1);
        } else {
          await expect(f.region.getByText('Copied', { exact: true })).toBeVisible();
          await page.getByRole('button', { name: 'Replace diagnostic ID' }).click();
          await expect(f.region.locator('code')).toHaveText(second); await f.capture('replaced');
          await expect(f.region.locator('[role="status"]')).toHaveCount(0);
        }
      }
      await f.finish(true);
    } finally { await releaseAll(page); await f.capture('final'); await f.finish(false); }
  });
}

for (const [width, scale, forced = false] of [...layouts, [320, 2, true]]) for (const outcome of ['resolve', 'reject']) {
  test(`Diagnostic copy workflow ${outcome} ${width}px ${scale * 100}%${forced ? ' forced' : ''}`, async ({ page, context }, info) => {
    const f = await open(page, context, info, width, scale, 'hold', forced);
    try {
      await expect(f.region.locator('code')).toHaveText(first);
      await f.copy.focus(); await page.keyboard.press('Enter');
      await expect(f.copy).toHaveAttribute('aria-busy', 'true');
      await expect(f.copy).toHaveAttribute('aria-disabled', 'true'); expect(await f.copy.evaluate(button => button.disabled)).toBe(false);
      await page.keyboard.press('Enter'); await page.keyboard.press('Space');
      await f.copy.evaluate(button => { button.click(); button.click(); });
      expect(await page.evaluate(() => window.__diagnosticCopy.calls)).toEqual([first]);
      const later = page.getByRole('button', { name: 'Later intentional focus' }); await later.focus();
      await settle(page, 0, 'reject');
      await expect(f.region.getByText('Copy unavailable', { exact: true })).toBeVisible();
      await expect(f.region).toContainText('Select and copy the diagnostic ID shown above.'); await expect(later).toBeFocused();
      const failure = await f.capture('failed');
      expect(failure.font).toBe(`${14 * scale}px`); expect(failure.status.state).toBe('failed');
      expect(failure.button.width).toBeGreaterThanOrEqual(44); expect(failure.button.height).toBeGreaterThanOrEqual(44);
      expect(failure.root[1]).toBeLessThanOrEqual(failure.root[0] + 1);
      await f.copy.click(); await expect(f.copy).toHaveAttribute('aria-busy', 'true');
      await page.getByRole('button', { name: 'Replace diagnostic ID' }).click();
      await expect(f.region.locator('code')).toHaveText(second); await expect(f.region.locator('[role="status"]')).toHaveCount(0);
      await f.copy.click(); await expect(f.copy).toHaveAttribute('aria-busy', 'true');
      await settle(page, 1, outcome);
      await expect.poll(() => page.evaluate(() => window.__diagnosticCopy.settled)).toBe(2);
      await expect(f.copy).toHaveAttribute('aria-busy', 'true');
      await expect(f.region.getByRole('status', { name: `Diagnostic ID copy ${second}` })).toContainText('Copying');
      await expect(f.copy).toBeFocused(); await settle(page, 2, 'resolve');
      await expect(f.region.getByText('Copied', { exact: true })).toBeVisible();
      expect(await page.evaluate(() => window.__diagnosticCopy.read())).toBe(second);
      const copied = await f.capture('copied');
      if (!forced) expect(copied.status.color).not.toBe(failure.status.color);
      await page.getByRole('button', { name: 'Remove diagnostic ID' }).click();
      await expect(f.region.locator('.request-diagnostic')).toHaveCount(0);
      await page.reload(); await expect(f.region.locator('code')).toHaveText(first);
      await expect(f.region.locator('[role="status"]')).toHaveCount(0);
      await f.finish(true);
    } finally { await releaseAll(page); }
  });
}

for (const kind of ['missing', 'method', 'noncallable', 'getter', 'method getter']) for (const [width, scale] of [[1366, 1], [320, 2]]) {
  test(`Diagnostic copy capability ${kind} ${width}px ${scale * 100}%`, async ({ page, context }, info) => {
    const f = await open(page, context, info, width, scale, kind);
    await expect(f.region.locator('code')).toHaveText(first); await expect(f.copy).toHaveCount(0);
    expect(f.errors).toEqual([]);
    const selected = await f.region.locator('code').evaluate(element => {
      const range = document.createRange(); range.selectNodeContents(element);
      const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
      const value = selection.toString(); selection.removeAllRanges(); return value;
    });
    expect(selected).toBe(first); await f.capture('unsupported-readable');
    await fault(page, 'success'); await page.getByRole('button', { name: 'Replace diagnostic ID' }).click();
    await f.copy.focus(); await page.keyboard.press('Enter');
    await expect(f.region.getByText('Copied', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.__diagnosticCopy.read())).toBe(second);
    await f.finish(true);
  });
}
