import { chromium } from '/Users/karashawy/Documents/github/JOB_SCRAPER/frontend/node_modules/playwright-core/index.mjs';
import { writeFile } from 'node:fs/promises';
const history = await (await fetch('http://127.0.0.1:8000/api/ai/runs?limit=20')).json();
const run = history.runs.find(item => item.failed_items > 50);
if (!run) throw new Error('No actual run with more than one page of failed items');
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
let failItems = false;
let itemReads = 0;
const mutationRequests = [];
page.on('request', request => { if (request.url().includes('/api/') && request.method() !== 'GET' && request.method() !== 'OPTIONS') mutationRequests.push({ method: request.method(), path: new URL(request.url()).pathname }); });
await page.route('**/api/ai/runs/*/items*', async route => {
  itemReads += 1;
  const actual = await route.fetch();
  if (failItems) await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({detail: 'Controlled run items read failure'}) });
  else await route.fulfill({response: actual});
});
await page.goto(`http://127.0.0.1:3000/#ai?run=${run.id}`);
const inspection = page.getByRole('region', {name: `Inspect run ${run.id}`});
await inspection.locator('.ai-history-items li').first().waitFor();
await inspection.getByRole('button', { name: 'Next items' }).click();
const before = { shownItems: await inspection.locator('.ai-history-items li').count(), page: await inspection.getByText(/Page 2 of/).textContent() };
failItems = true;
await page.getByRole('button', { name: 'Refresh history', exact: true }).click();
await inspection.getByRole('alert').filter({hasText: 'Controlled run items read failure'}).waitFor();
const after = { shownItems: await inspection.locator('.ai-history-items li').count(), pageText: await inspection.getByText(/Page \d+ of/).count() };
await inspection.screenshot({path:'/tmp/ai-history-baseline.png'});
const widths = [];
for (const [width, size] of [[1366,100],[760,200],[320,100],[320,200]]) {
  await page.setViewportSize({width,height:900});
  await page.evaluate(size => { document.documentElement.style.fontSize = `${size}%`; }, size);
  widths.push(await page.evaluate(() => { const main=document.querySelector('.app-main'); const panel=document.querySelector('.ai-run-inspection'); return { viewport:innerWidth, fontSize:getComputedStyle(document.documentElement).fontSize, mainClient:main.clientWidth,mainScroll:main.scrollWidth,panelClient:panel.clientWidth,panelScroll:panel.scrollWidth}; }));
}
const overflow = await inspection.evaluate(panel => [...panel.querySelectorAll('*')].map(el => { const r=el.getBoundingClientRect(); return {tag:el.tagName, className:el.className, text:el.textContent.slice(0,90),left:r.left,right:r.right,client:el.clientWidth,scroll:el.scrollWidth}; }).filter(el=>el.right>panel.getBoundingClientRect().right+1 || el.scroll>el.client+1).slice(0,12));
const result={runId:run.id,actualFailedCount:run.failed_items,before,after,itemReads,mutationRequests,widths,overflow};
await writeFile('/tmp/ai-history-baseline.json',JSON.stringify(result,null,2));
console.log(JSON.stringify(result));
await browser.close();
