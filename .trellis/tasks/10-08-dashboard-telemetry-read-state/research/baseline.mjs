import { chromium } from '/Users/karashawy/Documents/github/JOB_SCRAPER/frontend/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const browser = await chromium.launch({headless:true});
try {
 const page = await browser.newPage({viewport:{width:1366,height:900}});
 let actualRead;
 await page.route('**/api/ai/overview', async route => {
  const response = await route.fetch({maxRetries:0});
  assert.equal(response.status(),200);
  const data=await response.json();
  actualRead={active_runs:data.active_runs,last_completed_run:data.last_completed_run?.id ?? null,failed_jobs:data.failed_jobs};
  await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({detail:'Controlled AI overview read failure'})});
 });
 await page.goto('http://127.0.0.1:3000/#dashboard');
 await page.getByRole('button',{name:'Refresh',exact:true}).waitFor();
 await page.getByRole('button',{name:'Retry AI telemetry',exact:true}).waitFor();
 await page.getByText('Last completed run',{exact:true}).waitFor();
 await page.waitForFunction(() => !document.querySelector('.dashboard-refresh-button')?.disabled);
 const rows=await page.locator('.dashboard-action-meta').innerText();
 const summary=await page.locator('.dashboard-refresh-status').innerText();
 await page.screenshot({path:'/tmp/dashboard-telemetry-baseline.png',fullPage:true});
 const observed={baseline:'2b238ce6',actualRead,controlledFailure:503,rows,summary,truthfulUnknown:!rows.includes('No completed run yet') && rows.includes('Unavailable')};
 fs.writeFileSync('/tmp/dashboard-telemetry-baseline.json',JSON.stringify(observed,null,2)+'\n');
 console.log(JSON.stringify(observed));
 assert.equal(observed.truthfulUnknown,true,'Failed initial AI telemetry must not claim zero active runs or no completed history');
} finally { await browser.close(); }
