import { chromium } from '/Users/karashawy/Documents/github/JOB_SCRAPER/frontend/node_modules/playwright/index.mjs';
import { writeFile } from 'node:fs/promises';
const browser = await chromium.launch();
const output = [];
try {
 for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  const page = await browser.newPage({viewport:{width,height:900}});
  await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => document.documentElement.style.fontSize = `${16 * scale}px`), scale);
  const mutations=[];
  await page.route('**/api/**', async route => {
   if (route.request().method() !== 'GET') { mutations.push(route.request().method()); return route.fulfill({status:405,body:'read only inspection'}); }
   return route.continue();
  });
  await page.goto('http://127.0.0.1:3000/#settings?section=ai-runtime');
  await page.getByRole('region',{name:'AI Enrichment saved runtime',exact:true}).waitFor();
  const measures = async () => page.evaluate(() => {
   const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom,client:e.clientWidth,scroll:e.scrollWidth};};
   const main=document.querySelector('.app-main');
   const nav=document.querySelector('.ai-settings-jump-nav');
   return {rootSize:getComputedStyle(document.documentElement).fontSize,main:rect(main),nav:rect(nav),focused:document.activeElement.id,targets:Object.fromEntries(['jobs','companies','throughput'].map(id=>[id,rect(document.getElementById(`settings-${id}`))])),overflow:[...main.querySelectorAll('*')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.right>main.getBoundingClientRect().right+1;}).slice(0,20).map(e=>({tag:e.tagName,class:e.className,rect:rect(e)}))};
  });
  const initial=await measures();
  await page.getByRole('navigation',{name:'Runtime configuration sections'}).getByRole('button',{name:'Companies profile',exact:true}).focus();
  await page.keyboard.press('Enter');
  const jump=await measures();
  await page.screenshot({path:`/tmp/settings-baseline-${width}-${scale*100}.png`});
  await page.getByRole('button',{name:'Scraper Pacing',exact:true}).click();
  await page.getByRole('heading',{name:'Scraper Pacing',exact:true}).waitFor();
  await page.getByLabel('JobsDB Burst size',{exact:true}).waitFor();
  const pacing=await page.locator('.app-main').evaluate(e=>({client:e.clientWidth,scroll:e.scrollWidth,overflow:[...e.querySelectorAll('*')].filter(el=>el.getBoundingClientRect().width>0&&el.getBoundingClientRect().right>e.getBoundingClientRect().right+1).slice(0,15).map(el=>({tag:el.tagName,class:el.className,width:el.getBoundingClientRect().width}))}));
  output.push({width,scale,initial,jump,pacing,mutations});
  await page.close();
 }
 await writeFile('/tmp/settings-reflow-baseline.json',JSON.stringify(output,null,2));
 console.log(JSON.stringify(output.map(({width,scale,initial,jump,pacing,mutations})=>({width,scale,main:[initial.main.client,initial.main.scroll],navHeight:jump.nav.height,navBottom:jump.nav.bottom,targetY:jump.targets.companies.y,focused:jump.focused,pacing:[pacing.client,pacing.scroll],mutations})),null,2));
} finally { await browser.close(); }
