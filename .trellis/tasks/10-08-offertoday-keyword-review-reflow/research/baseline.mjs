import { chromium } from '/Users/karashawy/Documents/github/JOB_SCRAPER/frontend/node_modules/playwright/index.mjs';
import { writeFile } from 'node:fs/promises';
const browser=await chromium.launch();const records=[];
try {
 for(const width of [1366,760,320])for(const scale of [1,2]){
  const page=await browser.newPage({viewport:{width,height:900}});let mutations=0;
  await page.addInitScript(scale=>document.addEventListener('DOMContentLoaded',()=>document.documentElement.style.fontSize=`${16*scale}px`),scale);
  await page.route('**/api/**',route=>{if(route.request().method()!=='GET'){mutations++;return route.fulfill({status:405,body:'read only inspection'});}return route.continue();});
  await page.goto('http://127.0.0.1:3000/#offertoday-keywords');
  await page.getByRole('textbox',{name:'Filter keywords',exact:true}).waitFor();
  await page.waitForFunction(()=>!document.querySelector('.keyword-pack-page [role="status"]')?.textContent?.includes('Loading'));
  const geometry=await page.locator('.keyword-pack-page').evaluate(e=>{
   const rect=n=>{const r=n.getBoundingClientRect();return{left:r.left,right:r.right,width:r.width,client:n.clientWidth,scroll:n.scrollWidth};};const main=e.closest('.app-main');const filter=e.querySelector('input:not([type])');const wrap=e.querySelector('.keyword-pack-table-wrap');
   return{rootSize:getComputedStyle(document.documentElement).fontSize,main:rect(main),page:rect(e),toolbar:rect(e.querySelector('.keyword-pack-toolbar')),filter:rect(filter),filterSize:getComputedStyle(filter).fontSize,table:rect(wrap),rows:e.querySelectorAll('tbody tr').length,alert:e.querySelector('[role="alert"]')?.textContent||null};
  });
  await page.screenshot({path:`/tmp/keyword-baseline-${width}-${scale*100}.png`});
  records.push({width,scale,...geometry,mutations});await page.close();
 }
 await writeFile('/tmp/keyword-page-baseline.json',JSON.stringify(records,null,2));
 console.log(JSON.stringify(records,null,2));
}finally{await browser.close();}
