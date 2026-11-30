import { test, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
const api = process.env.AI_CONSOLE_READ_API;
const evidenceDir = process.env.AI_CONSOLE_EVIDENCE_DIR;
const scope = {source_sites:['jobsdb'],source_classification_ids:[],source_subclassification_ids:[],posted_date_from:'',posted_date_to:''};
const persisted = { filters: scope, limit: 50 };
const pathOf = response => new URL(response.url()).pathname;
const count = value => Number(value).toLocaleString('en-US');

test.afterEach(async ({page}) => { await page.unrouteAll({behavior:'wait'}); });

async function pendingRecoveryFocus(page, width, scale, forcedColors = 'none') {
  await page.emulateMedia({ forcedColors, reducedMotion: 'reduce' });
  const guard = await setup(page, width, scale);
  let mode = 'actual';
  const releases = {}, gates = {}, delivered = {}, requests = { overview: 0, monitor: 0 };
  for (const [path, key] of [['/api/ai/overview?include_excluded_job_ids=false', 'overview'], ['/api/ai/runs?monitor=true&include_excluded_job_ids=false', 'monitor']]) {
    await page.route('**' + path, async route => {
      const delivery = mode;
      requests[key] += 1;
      const response = await route.fetch({ maxRetries: 0 });
      expect(response.status()).toBe(200);
      delivered[key] = await response.json();
      if (delivery !== 'actual') await gates[key];
      if (delivery === 'held-failure' && key === 'monitor') {
        await route.fulfill({ status: 503, json: { detail: 'Controlled pending monitor failure' } });
      } else await route.fulfill({ response });
    });
  }
  const beginHeld = nextMode => {
    mode = nextMode;
    for (const key of ['overview', 'monitor']) gates[key] = new Promise(resolve => { releases[key] = resolve; });
  };
  const refresh = page.locator('.ai-console-refresh');
  const label = key => page.getByLabel(key + ' read status', { exact: true });
  const states = [];
  async function record(phase) {
    const bounds = await assertGeometry(page, width, scale);
    const focus = await refresh.evaluate(button => {
      const css = getComputedStyle(button);
      return { focused: document.activeElement === button, nativeDisabled: button.disabled,
        ariaDisabled: button.getAttribute('aria-disabled'), ariaBusy: button.getAttribute('aria-busy'),
        outline: css.outlineStyle, outlineWidth: css.outlineWidth, color: css.color,
        background: css.backgroundColor, cursor: css.cursor, forcedColorAdjust: css.forcedColorAdjust };
    });
    const state = { phase, bounds, focus, requests: { ...requests }, hash: await page.evaluate(() => location.hash) };
    states.push(state);
    await retain(page, `focus-${width}-${scale}-${forcedColors}-${phase}`, state);
  }
  async function duplicateAttempts(baseline) {
    await refresh.scrollIntoViewIfNeeded();
    const box = await refresh.boundingBox();
    expect(await refresh.evaluate(button => {
      const r = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    })).toBe(true);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.press('Enter'); await page.keyboard.press('Space');
    await refresh.evaluate(button => { button.click(); button.click(); });
    expect(requests).toEqual({ overview: baseline.overview + 1, monitor: baseline.monitor + 1 });
    await expect(refresh).toBeFocused();
  }
  try {
    await page.goto('/#ai');
    await expect(label('AI overview')).toContainText('Current');
    await expect(label('Run monitor')).toContainText('Current');
    await expect(refresh).toHaveAttribute('aria-disabled', 'false');
    const ids = await page.locator('.ai-run-id').allTextContents();
    expect(ids).toEqual(delivered.monitor.runs.map(run => run.id));
    expect(ids.length).toBeGreaterThan(0);
    await page.getByRole('link', { name: 'Inspect run outcomes', exact: true }).first().click();
    await expect(page.getByRole('heading', { name: /^Run details:/ })).toBeVisible();
    const selectedHash = await page.evaluate(() => location.hash);
    const stored = await page.evaluate(() => localStorage.getItem('ai-enrichment-filtered-run:v1'));
    const baseline = { ...requests };
    beginHeld('held-failure');
    await refresh.focus(); await page.keyboard.press('Enter');
    await expect(refresh).toHaveAttribute('aria-disabled', 'true');
    await expect(refresh).toHaveAttribute('aria-busy', 'true');
    await expect(refresh).toBeFocused();
    await expect(label('AI overview')).toContainText('Refreshing');
    await expect(label('Run monitor')).toContainText('Refreshing');
    await duplicateAttempts(baseline); await record('both-pending');
    releases.overview();
    await expect(label('AI overview')).toContainText('Current');
    await expect(label('Run monitor')).toContainText('Refreshing');
    await expect(refresh).toHaveAttribute('aria-busy', 'true');
    await expect(refresh).toBeFocused();
    await expect(page.getByRole('button', { name: /^Run \d+ filtered jobs$/ })).toBeDisabled();
    expect(await page.locator('.ai-run-id').allTextContents()).toEqual(ids);
    await duplicateAttempts(baseline); await record('monitor-pending');
    releases.monitor();
    await expect(label('Run monitor')).toContainText('Stale');
    await expect(refresh).toHaveAttribute('aria-busy', 'false');
    await expect(refresh).toHaveText('Retry AI console'); await expect(refresh).toBeFocused();
    expect(requests).toEqual({ overview: baseline.overview + 1, monitor: baseline.monitor + 1 });
    await record('failed');
    const retryBaseline = { ...requests };
    beginHeld('held-recovery'); await page.keyboard.press('Enter');
    await expect(refresh).toHaveAttribute('aria-busy', 'true');
    await expect(refresh).toBeFocused(); await duplicateAttempts(retryBaseline); await record('retry-pending');
    await page.keyboard.press('Tab');
    const intentionalFocus = await page.locator(':focus').elementHandle();
    expect(await intentionalFocus.evaluate(element => !element.matches('.ai-console-refresh'))).toBe(true);
    releases.monitor(); await expect(label('Run monitor')).toContainText('Current');
    await expect(label('AI overview')).toContainText('Refreshing');
    await expect(refresh).toHaveAttribute('aria-busy', 'true');
    releases.overview();
    await expect(label('AI overview')).toContainText('Current');
    await expect(refresh).toHaveAttribute('aria-busy', 'false');
    await expect(refresh).toHaveText('Refresh AI console');
    expect(await intentionalFocus.evaluate(element => document.activeElement === element)).toBe(true);
    expect(requests).toEqual({ overview: retryBaseline.overview + 1, monitor: retryBaseline.monitor + 1 });
    expect(await page.locator('.ai-run-id').allTextContents()).toEqual(ids);
    expect(await page.evaluate(() => location.hash)).toBe(selectedHash);
    expect(await page.evaluate(() => localStorage.getItem('ai-enrichment-filtered-run:v1'))).toBe(stored);
    expect(guard.commands).toEqual([]); await record('recovered');
    await retain(page, `focus-${width}-${scale}-${forcedColors}-summary`, { states, delivered, requests, guard, selectedHash, stored });
  } finally {
    releases.overview?.(); releases.monitor?.();
    await page.unrouteAll({ behavior: 'wait' });
  }
}

async function setup(page, width, scale) {
  await page.setViewportSize({width,height:900});
  await page.addInitScript(({persisted,scale}) => {
    localStorage.setItem('ai-enrichment-filtered-run:v1',JSON.stringify(persisted));
    document.addEventListener('DOMContentLoaded',()=>{document.documentElement.style.fontSize=`${scale*100}%`;},{once:true});
  },{persisted,scale});
  const calls=[],commands=[];
  await page.route('**/api/**',async route=>{
    const req=route.request(),url=new URL(req.url());
    calls.push({path:url.pathname+url.search,method:req.method(),body:req.postDataJSON()});
    if(req.method()!=='GET'&&!(req.method()==='POST'&&url.pathname==='/api/ai/pending/preview')){
      commands.push({path:url.pathname,method:req.method()});await route.abort();return;
    }
    await route.continue();
  });
  return {calls,commands};
}
async function retain(page,name,data){
  if(!evidenceDir)return;
  await mkdir(evidenceDir,{recursive:true});await writeFile(`${evidenceDir}/${name}.json`,JSON.stringify(data,null,2)+'\n');
  await page.screenshot({path:`${evidenceDir}/${name}.png`});
}
async function geometry(page){return page.locator('main').evaluate(main=>{
  const bounds=[],splitWords=[];
  for(const element of main.querySelectorAll('.ai-console-read-status li, .ai-metric-strip > div, .ai-console-refresh, .ai-overview-population, .ai-console-command-readiness, .dashboard-header h2')){
    const rect=element.getBoundingClientRect(),walker=document.createTreeWalker(element,NodeFilter.SHOW_TEXT);
    while(walker.nextNode()){
      const node=walker.currentNode;if(!node.textContent.trim())continue;const range=document.createRange();range.selectNodeContents(node);
      for(const line of range.getClientRects())if(line.width&&(line.left<rect.left-1||line.right>rect.right+1))bounds.push(node.textContent.trim());
      for(const match of node.textContent.matchAll(/[A-Za-z]{4,}/g)){
        range.setStart(node,match.index);range.setEnd(node,match.index+match[0].length);
        if([...range.getClientRects()].filter(r=>r.width&&r.height).length>1)splitWords.push(match[0]);
      }
    }
  }
  const action=main.querySelector('.ai-console-refresh');return {mainClient:main.clientWidth,mainScroll:main.scrollWidth,documentWidth:document.documentElement.scrollWidth,bounds,splitWords,refreshFont:parseFloat(getComputedStyle(action).fontSize),refreshHeight:action.getBoundingClientRect().height};
});}
async function assertGeometry(page,width,scale){
  const bounds=await geometry(page);
  expect(bounds.mainScroll).toBeLessThanOrEqual(bounds.mainClient+1);
  expect(bounds.documentWidth).toBeLessThanOrEqual(width);
  expect(bounds.bounds).toEqual([]);expect(bounds.splitWords).toEqual([]);
  expect(bounds.refreshFont).toBe(14*scale);expect(bounds.refreshHeight).toBeGreaterThanOrEqual(44);
  return bounds;
}

for(const width of [1366,760,320])for(const scale of [1,2]){
  test(`actual AI console recovers initial failure without replay at ${width}px ${scale*100}%`,async({page,request})=>{
    test.skip(!api,'Requires explicit public AI_CONSOLE_READ_API for read-only actual data.');
    const guard=await setup(page,width,scale);let fail=true;const delivered={};
    const before=await request.get(`${api}/api/ai/runs?limit=20`);expect(before.status()).toBe(200);const originalHistory=await before.json();
    const selectedId=originalHistory.runs[0]?.id;expect(selectedId).toBeTruthy();
    for(const [path,key] of [['/api/ai/overview?include_excluded_job_ids=false','overview'],['/api/ai/runs?monitor=true&include_excluded_job_ids=false','monitor']])await page.route('**'+path,async route=>{
      const response=await route.fetch({maxRetries:0});expect(response.status()).toBe(200);delivered[key]=await response.json();
      if(fail)await route.fulfill({status:503,json:{detail:`Controlled ${key} read delivery failure`}});else await route.fulfill({response});
    });
    await page.goto(`/#ai?run=${encodeURIComponent(selectedId)}`);
    const retry=page.getByRole('button',{name:'Retry AI console'});await expect(retry).toHaveAttribute('aria-disabled','false');
    await expect(page.getByLabel('AI overview read status',{exact:true})).toContainText('Unavailable');
    await expect(page.getByLabel('Run monitor read status',{exact:true})).toContainText('Unavailable');
    await expect(page.getByLabel('AI enrichment summary')).toHaveCount(0);
    const unavailableGeometry=await geometry(page);await retain(page,`initial-${width}-${scale}`,{guard,delivered,unavailableGeometry});
    expect(unavailableGeometry.mainScroll).toBeLessThanOrEqual(unavailableGeometry.mainClient+1);
    expect(unavailableGeometry.bounds).toEqual([]);expect(unavailableGeometry.splitWords).toEqual([]);
    await retry.focus();fail=false;await page.keyboard.press('Enter');
    await expect(page.getByLabel('AI overview read status',{exact:true})).toContainText('Current');
    await expect(page.getByLabel('Run monitor read status',{exact:true})).toContainText('Current');
    await expect(page.getByRole('heading',{name:`Run details: ${selectedId}`,exact:true})).toBeVisible();
    await expect(page.locator('.ai-console-refresh')).toBeFocused();
    expect(await page.evaluate(()=>location.hash)).toBe(`#ai?run=${encodeURIComponent(selectedId)}`);
    const summary=page.getByLabel('AI enrichment summary');
    await expect(summary.getByRole('group',{name:'Pending / eligible'})).toContainText(`${count(delivered.overview.pending_jobs)} / ${count(delivered.overview.ai_eligible_jobs)}`);
    await expect(summary.getByRole('group',{name:'Failed jobs'})).toContainText(count(delivered.overview.failed_jobs));
    await expect(page.getByText('Jobs reserved for a run are excluded.',{exact:false})).toBeVisible();
    await expect(page.getByRole('region',{name:'Selected filters'})).toContainText(/JobsDB|jobsdb/);
    const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('ai-enrichment-filtered-run:v1')));expect(stored).toEqual(persisted);
    await expect(page.getByRole('button',{name:/^Run \d+ filtered jobs$/})).toBeVisible();
    const finalBounds=await geometry(page);await retain(page,`recovered-${width}-${scale}`,{guard,delivered,finalBounds,stored});
    expect(finalBounds.mainScroll).toBeLessThanOrEqual(finalBounds.mainClient+1);expect(finalBounds.documentWidth).toBeLessThanOrEqual(width);
    expect(finalBounds.bounds).toEqual([]);expect(finalBounds.splitWords).toEqual([]);expect(finalBounds.refreshFont).toBe(14*scale);expect(finalBounds.refreshHeight).toBeGreaterThanOrEqual(44);
    const after=await request.get(`${api}/api/ai/runs?limit=20`);expect(await after.json()).toEqual(originalHistory);
    expect(guard.commands).toEqual([]);
    for(const call of guard.calls.filter(c=>c.path==='/api/ai/pending/preview'))expect(call.body).toMatchObject({filters:{source_sites:['jobsdb'],source_classification_ids:[],source_subclassification_ids:[]},limit:50,all_pending_acknowledged:false});
  });
  test(`actual AI console retains stale reads and distinguishes missing counts at ${width}px ${scale*100}%`,async({page})=>{
    test.skip(!api,'Requires explicit public AI_CONSOLE_READ_API.');
    const guard=await setup(page,width,scale);let mode='actual';const delivered={};
    for(const [path,key] of [['/api/ai/overview?include_excluded_job_ids=false','overview'],['/api/ai/runs?monitor=true&include_excluded_job_ids=false','monitor']])await page.route('**'+path,async route=>{
      const response=await route.fetch({maxRetries:0});expect(response.status()).toBe(200);delivered[key]=await response.json();
      if(mode==='fail')await route.fulfill({status:503,json:{detail:'Controlled retained console delivery failure'}});
      else if(mode==='missing'&&key==='overview'){
        const data={...delivered[key]};for(const field of ['active_runs','running_runs','manual_pending_jobs','needs_job_description','failed_jobs','failed_items'])delete data[field];
        await route.fulfill({response,json:data});
      }else if(mode==='malformed'&&key==='monitor')await route.fulfill({response,json:{}});
      else await route.fulfill({response});
    });
    await page.goto('/#ai');await expect(page.getByRole('button',{name:'Refresh AI console'})).toHaveAttribute('aria-disabled','false');
    const summary=page.getByLabel('AI enrichment summary');const cardIds=await page.locator('.ai-run-id').allTextContents();
    expect(cardIds).toEqual(delivered.monitor.runs.map(r=>r.id));
    const overviewTimestamp=await page.getByLabel('AI overview read status',{exact:true}).locator('small').textContent();
    mode='fail';await page.getByRole('button',{name:'Refresh AI console'}).click();await expect(page.getByRole('button',{name:'Retry AI console'})).toHaveAttribute('aria-disabled','false');
    await expect(page.getByLabel('AI overview read status',{exact:true})).toContainText('Stale');await expect(page.getByLabel('Run monitor read status',{exact:true})).toContainText('Stale');
    await expect(summary.getByRole('group',{name:'Failed jobs'})).toContainText(count(delivered.overview.failed_jobs));
    expect(await page.locator('.ai-run-id').allTextContents()).toEqual(cardIds);
    expect(await page.getByLabel('AI overview read status',{exact:true}).locator('small').textContent()).toContain(overviewTimestamp.trim());
    await expect(page.getByRole('button',{name:/^Run \d+ filtered jobs$/})).toBeDisabled();
    await retain(page,`stale-${width}-${scale}`,{guard,delivered,cardIds,bounds:await assertGeometry(page,width,scale)});
    mode='missing';await page.getByRole('button',{name:'Retry AI console'}).click();await expect(page.getByRole('button',{name:'Refresh AI console'})).toHaveAttribute('aria-disabled','false');
    for(const label of ['Manual pending','Needs job description','Active runs','Failed jobs'])await expect(summary.getByRole('group',{name:label})).toContainText('Unavailable');
    await expect(page.getByRole('button',{name:/^Run \d+ filtered jobs$/})).toBeDisabled();
    await retain(page,`missing-${width}-${scale}`,{guard,delivered,cardIds,bounds:await assertGeometry(page,width,scale)});
    mode='malformed';await page.getByRole('button',{name:'Refresh AI console'}).click();await expect(page.getByRole('button',{name:'Retry AI console'})).toHaveAttribute('aria-disabled','false');
    await expect(page.getByLabel('Run monitor read status',{exact:true})).toContainText('Stale');expect(await page.locator('.ai-run-id').allTextContents()).toEqual(cardIds);
    await retain(page,`malformed-${width}-${scale}`,{guard,delivered,cardIds,bounds:await assertGeometry(page,width,scale)});
    mode='actual';await page.getByRole('button',{name:'Retry AI console'}).click();await expect(page.getByRole('button',{name:'Refresh AI console'})).toHaveAttribute('aria-disabled','false');
    await expect(page.getByLabel('AI overview read status',{exact:true})).toContainText('Current');await expect(page.getByLabel('Run monitor read status',{exact:true})).toContainText('Current');
    expect(guard.commands).toEqual([]);await retain(page,`final-${width}-${scale}`,{guard,delivered,cardIds,bounds:await assertGeometry(page,width,scale)});
  });
  test(`actual AI console pending recovery focus at ${width}px ${scale*100}%`, async ({ page }) => {
    test.skip(!api, 'Requires explicit public AI_CONSOLE_READ_API.');
    await pendingRecoveryFocus(page, width, scale);
  });
}

test('actual AI console pending recovery focus in forced colors at 320px 200%', async ({ page }) => {
  test.skip(!api, 'Requires explicit public AI_CONSOLE_READ_API.');
  await pendingRecoveryFocus(page, 320, 2, 'active');
});
