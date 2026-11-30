import { expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from './routeLifecycle';

const layouts = [
  { width: 1366, scale: 1 }, { width: 760, scale: 1 },
  { width: 320, scale: 2 },
];

for (const { width, scale } of layouts) {
  test(`recovers incompatible actual Job Detail deliveries at ${width}px text ${scale}`, async ({ page, context, routes }, testInfo) => {
    expect(process.env.VITE_PROXY_TARGET).toBeTruthy();
    const api = process.env.VITE_PROXY_TARGET;
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.setViewportSize({ width, height: 900 });
    if (scale === 2) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    const state = async () => {
      const result = await page.request.get(`${api}/api/test/evidence-state`);
      expect(result.ok()).toBe(true);
      return result.json();
    };
    const initial = await state();
    const ids = initial.identities;
    const errors = [];
    const requests = [];
    const records = [];
    let fault = null;
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (new URL(request.url()).pathname.startsWith('/api/')) requests.push({ method: request.method(), path: new URL(request.url()).pathname });
    });
    const manualResponse = await page.request.get(`${api}/api/jobs/${ids.manual}`);
    expect(manualResponse.ok()).toBe(true);
    const manual = await manualResponse.json();
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const request = route.request();
      const original = new URL(request.url());
      const result = await route.fetch({ url: `${api}${original.pathname}${original.search}`, maxRetries: 0 });
      const detailPath = `/api/jobs/${ids.current}`;
      const relatedPath = `${detailPath}/similar`;
      if (fault && (original.pathname === detailPath || original.pathname === relatedPath)) {
        const actual = await result.json();
        expect(result.ok()).toBe(true);
        let body = actual;
        const corruptDetail = original.pathname === detailPath && ['null', 'foreign'].includes(fault);
        const corruptRelated = original.pathname === relatedPath && ['missing', 'foreign-source', 'duplicates'].includes(fault);
        if (corruptDetail) body = fault === 'null' ? null : manual;
        if (corruptRelated) {
          body = { ...actual };
          if (fault === 'missing') delete body.recommendations;
          if (fault === 'foreign-source') body.source_job_id = ids.manual;
          if (fault === 'duplicates') {
            expect(body.recommendations.length).toBeGreaterThan(0);
            body.recommendations = [body.recommendations[0], body.recommendations[0]];
          }
        }
        if (corruptDetail || corruptRelated) {
          const faultId = result.headers()['x-request-id'] || request.headers()['x-request-id'];
          expect(faultId).toBeTruthy();
          records.push({ fault, path: original.pathname, status: result.status(), requestId: faultId, actual, delivered: body });
          await route.fulfill({ response: result, json: body });
          return;
        }
      }
      await route.fulfill({ response: result });
    });
    await page.goto('/#jobs');
    await page.addStyleTag({ content: `html{font-size:${16 * scale}px}` });
    const draft = `Retained response draft ${width}`;
    await page.getByPlaceholder('Search Job Description...').fill(draft);
    const opener = page.getByRole('button', { name: 'View Evidence Candidate Role at Evidence Company', exact: true });
    const hash = new URL(page.url()).hash;
    const snapshot = (await state()).snapshot;
    expect(snapshot).toEqual(initial.snapshot);
    for (const kind of ['null', 'foreign', 'missing', 'foreign-source', 'duplicates']) {
      fault = kind;
      const before = requests.length;
      await opener.click();
      const modal = page.getByRole('dialog');
      const alert = modal.getByRole('alert');
      await expect(alert).toContainText(['null', 'foreign'].includes(kind)
        ? 'Job details could not be read. Try again.' : 'Related jobs could not be read. Try again.');
      const faultId = await alert.locator('.request-diagnostic code').innerText();
      expect(records.some(record => record.fault === kind && record.requestId === faultId)).toBe(true);
      await expect(modal.getByRole('button', { name: 'Edit Manual Job', exact: true })).toHaveCount(0);
      await expect(modal.getByRole('heading', { name: manual.title, exact: true })).toHaveCount(0);
      const completeReads = requests.length;
      const initialReads = requests.slice(before);
      // main.jsx's development StrictMode replays mount effects; retry is an update.
      expect(initialReads).toHaveLength(testInfo.project.name === 'development' ? 4 : 2);
      expect(initialReads.every(request => request.method === 'GET')).toBe(true);
      await alert.getByRole('button', { name: 'Copy diagnostic ID', exact: true }).click();
      await expect(alert).toContainText('Copied');
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(faultId);
      expect(requests.length).toBe(completeReads);
      const recovery = alert.getByRole('button', { name: ['null', 'foreign'].includes(kind) ? 'Retry job details' : 'Retry related jobs', exact: true });
      const bounds = await recovery.boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width + 1);
      expect(bounds.height).toBeGreaterThanOrEqual(44);
      await page.screenshot({ path: testInfo.outputPath(`${kind}-${width}.png`), fullPage: true });
      fault = null;
      await recovery.focus();
      await page.keyboard.press('Enter');
      await expect(modal.getByRole('heading', { name: 'Evidence Candidate Role', exact: true })).toBeVisible();
      await expect(modal.getByRole('button', { name: `View details for ${manual.title} at Manual Evidence Company` })).toBeVisible();
      await expect(modal.getByRole('alert')).toHaveCount(0);
      await expect(modal).not.toContainText(faultId);
      expect(requests.slice(completeReads)).toHaveLength(2);
      expect(requests.slice(completeReads).map(request => request.path).sort())
        .toEqual([`/api/jobs/${ids.current}`, `/api/jobs/${ids.current}/similar`]);
      expect(requests.slice(before).every(request => request.method === 'GET')).toBe(true);
      expect(new URL(page.url()).hash).toBe(hash);
      expect((await state()).snapshot).toEqual(snapshot);
      await modal.getByRole('button', { name: 'Close job details', exact: true }).click();
      await expect(opener).toBeFocused();
      await expect(page.getByPlaceholder('Search Job Description...')).toHaveValue(draft);
    }
    expect(errors).toEqual([]);
    const directory = process.env.JOB_DETAIL_RESPONSE_EVIDENCE_DIR;
    expect(directory).toBeTruthy();
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, `${testInfo.project.name}-${width}.json`), JSON.stringify({
      browser: await page.evaluate(() => navigator.userAgent), width, scale,
      faults: records, requests, snapshotBefore: snapshot, snapshotAfter: (await state()).snapshot, errors,
    }, null, 2));
  });
}
