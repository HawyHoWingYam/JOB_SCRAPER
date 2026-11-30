import { test } from './routeLifecycle';
import { runCompanyListResponseJourney } from './companyListResponseJourney.js';

const api = process.env.COMPANY_LIST_RESPONSE_API;
const research = process.env.COMPANY_LIST_RESPONSE_RESEARCH;
const layouts = [1366, 760, 320].flatMap(width => [1, 2].map(scale => ({ width, scale })));

for (const { width, scale } of layouts) {
  test(`Actual Company list response recovery at ${width}/${scale * 100}%`, async ({ page, routes }, testInfo) => {
    test.skip(!api, 'Requires a fresh owned PostgreSQL Company list API');
    await runCompanyListResponseJourney({ page, routes, testInfo, api, research, width, scale });
  });
}
