import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { forwardCanaryApi } from './liveCanaryRoutes';

// Own tracing explicitly so body collection finishes before API assertions.
test.use({ trace: 'off' });

for (const width of [1366, 760]) {
  test(`tracing preserves one actual CSV POST and Manual command identity at ${width}px`, async ({ browser }, testInfo) => {
    test.skip(!process.env.VITE_PROXY_TARGET, 'Requires owned job_detail_evidence_smoke_api.py');
    const api = process.env.VITE_PROXY_TARGET;
    const context = await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true });
    await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
    const page = await context.newPage();
    await forwardCanaryApi(page, api);
    const state = async () => {
      const response = await page.request.get(`${api}/api/test/evidence-state`);
      expect(response.ok()).toBeTruthy();
      return response.json();
    };
    try {
      // Other evidence flows intentionally edit this seed; restore it explicitly.
      expect((await page.request.post(`${api}/api/test/evidence-reset`)).ok()).toBeTruthy();
      const before = await state();
      const manualCount = before.snapshot.jobs.map(row => JSON.parse(row)).filter(job => job.source_site === 'manual').length;
      const pageRequests = [];
      page.on('request', request => {
        if (new URL(request.url()).pathname === '/api/jobs/search/export') pageRequests.push(request.method());
      });
      await page.goto(`${testInfo.project.use.baseURL}/#jobs?source_site=manual`);
      const downloaded = page.waitForEvent('download');
      await page.getByRole('button', { name: `Export ${manualCount} results`, exact: true }).click();
      const file = await downloaded;
      const csv = await readFile(await file.path(), 'utf8');
      expect(file.suggestedFilename()).toBe('job-search-export.csv');
      expect(csv).toContain('Evidence Manual Job');
      expect(csv).toContain('0,10000,HKD');
      await expect(page.getByRole('status', { name: 'CSV export', exact: true })).toHaveText(`CSV prepared: ${manualCount} rows; download requested.`);
      // Flush trace body collection before checking API-side method counters.
      await context.tracing.stop({ path: testInfo.outputPath('csv-ownership-trace.zip') });
      const afterExport = await state();
      expect(pageRequests).toEqual(['POST']);
      expect(afterExport.export_requests.slice(before.export_requests.length)).toEqual([
        { method: 'POST', path: '/api/jobs/search/export', status: 200 },
      ]);
      expect(afterExport.snapshot).toEqual(before.snapshot);

      // The shared transfer must preserve mutation method/body/idempotency too.
      const key = `csv-owned-${width}-${Date.now()}`;
      const created = await page.evaluate(async ({ companyId, key }) => {
        const { apiFetchJson } = await import('/src/api/client.js');
        return apiFetchJson('/api/jobs/manual', {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
          body: JSON.stringify({ company: { mode: 'existing', company_id: companyId }, title: key,
            description: 'Owned command evidence', salary_min: 0, salary_max: 1234, salary_currency: 'USD', employment_type_codes: ['part_time'] }),
        });
      }, { companyId: before.identities.manual_company, key });
      expect(created.salary_min).toBe(0);
      expect(created.salary_max).toBe(1234);
      expect(created.employment_types.map(item => item.code)).toEqual(['part_time']);
      const afterCommand = await state();
      expect(afterCommand.manual_requests.slice(before.manual_requests.length)).toEqual([
        { method: 'POST', path: '/api/jobs/manual', status: 200, idempotency_key: key },
      ]);
      const receipts = afterCommand.snapshot.manual_job_mutation_receipts.map(row => JSON.parse(row));
      expect(receipts.filter(receipt => receipt.idempotency_key === key)).toHaveLength(1);

      const rejectedKey = `${key}-rejected`;
      const rejected = await page.evaluate(async key => {
        const { apiFetchJson } = await import('/src/api/client.js');
        try {
          await apiFetchJson('/api/jobs/manual', {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
            body: JSON.stringify({}),
          });
          return null;
        } catch (error) {
          return { name: error.name, status: error.status, detail: error.detail };
        }
      }, rejectedKey);
      expect(rejected).toMatchObject({ name: 'ApiRequestError', status: 422 });
      expect(rejected.detail.some(item => item.loc.includes('title'))).toBe(true);
      const afterRejected = await state();
      expect(afterRejected.snapshot).toEqual(afterCommand.snapshot);
      expect(afterRejected.manual_requests.slice(afterCommand.manual_requests.length)).toEqual([
        { method: 'POST', path: '/api/jobs/manual', status: 422, idempotency_key: rejectedKey },
      ]);
    } finally {
      await context.close();
    }
  });
}
