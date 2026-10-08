import { chromium } from '/Users/karashawy/Documents/github/JOB_SCRAPER/frontend/node_modules/playwright/index.mjs';
import { writeFile } from 'node:fs/promises';
const browser = await chromium.launch();
const records=[];
try {
 for (const width of [1366,760,320]) for (const scale of [1,2]) for (const id of ['jobs','companies','throughput']) {
  const page=await browser.newPage({viewport:{width,height:900}});
  let mutations=0;
  await page.route('**/api/**', route=>{
   if(route.request().method()!=='GET') {mutations++;return route.fulfill({status:405,body:'read only'});}
   return route.continue();
  });
  await page.addInitScript(scale=>document.addEventListener('DOMContentLoaded',()=>document.documentElement.style.fontSize=`${16*scale}px`),scale);
  await page.goto(`http://127.0.0.1:3000/#settings?section=ai-runtime&profile=${id}`);
  await page.getByRole('region',{name:'AI Enrichment saved runtime',exact:true}).waitFor();
  await page.waitForFunction(id=>document.activeElement.id===`settings-${id}`,id);
  const r=await page.locator(`#settings-${id}`).evaluate(e=>{
   const panel=e.getBoundingClientRect(),main=e.closest('.app-main').getBoundingClientRect(),heading=e.querySelector('h2').getBoundingClientRect();
   return {focused:document.activeElement.id,panelTop:panel.top,mainTop:main.top,headingTop:heading.top,headingBottom:heading.bottom,mainBottom:main.bottom,rootSize:getComputedStyle(document.documentElement).fontSize};
  });
  if(r.panelTop<r.mainTop+2||r.headingTop<r.mainTop||r.headingBottom>r.mainBottom||mutations||r.rootSize!==`${16*scale}px`)throw new Error('Deep-link bounds failed '+JSON.stringify({width,scale,id,r,mutations}));
  records.push({width,scale,id,...r,mutations});
  await page.close();
 }
 await writeFile('/Users/karashawy/Documents/github/JOB_SCRAPER/.trellis/tasks/10-08-settings-section-focus-reflow/research/deeplink-geometry.json',JSON.stringify(records,null,2));
 console.log('18 actual loaded deep-link entries passed with visible headings and zero commands');
}finally{await browser.close();}
