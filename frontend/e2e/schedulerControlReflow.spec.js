import { test, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { interceptScheduler } from './scheduler/fixtures';

const actualAPI = process.env.SCHEDULER_CONTROL_READ_API;
const evidenceDir = process.env.SCHEDULER_CONTROL_EVIDENCE_DIR;
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'wait' }));

async function setup(page, width, scale) {
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
    document.documentElement.style.fontSize = `${scale * 100}%`;
  }, { once: true }), scale);
}

async function measure(page, name, width, scale) {
  const data = await page.locator('#main-content').evaluate(main => {
    const bounds = [], split = [];
    const selectors = '.board-header,.board-section,.attention-card,.automation-card,.active-run-card,.wizard-header,.wizard-main,.wizard-summary,.wizard-progress li,.control-subpanel,.control-field,.scope-node,.wizard-actions,.control-success';
    for (const element of main.querySelectorAll(selectors)) {
      const rect = element.getBoundingClientRect();
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!node.textContent.trim()) continue;
        const range = document.createRange(); range.selectNodeContents(node);
        for (const line of range.getClientRects()) {
          if (line.width && (line.left < rect.left - 1 || line.right > rect.right + 1)) bounds.push(node.textContent.trim());
        }
        if (node.parentElement.closest('.board-code,.wizard-summary details,.review-stack details')) continue;
        for (const match of node.textContent.matchAll(/[A-Za-z]{4,}/g)) {
          range.setStart(node, match.index); range.setEnd(node, match.index + match[0].length);
          if ([...range.getClientRects()].filter(line => line.width && line.height).length > 1) split.push(match[0]);
        }
      }
    }
    const controls = [...main.querySelectorAll('input:not([type=checkbox]):not([type=radio]),select,textarea,button')]
      .filter(element => element.getClientRects().length)
      .map(element => ({ font: parseFloat(getComputedStyle(element).fontSize), height: element.getBoundingClientRect().height, tag: element.tagName }));
    return { mainClient: main.clientWidth, mainScroll: main.scrollWidth, documentScroll: document.documentElement.scrollWidth, visibleMains: document.querySelectorAll('main:not([hidden])').length, bounds, split, controls };
  });
  if (evidenceDir) {
    await mkdir(evidenceDir, { recursive: true });
    await writeFile(`${evidenceDir}/${name}-${width}-${scale}.json`, JSON.stringify(data, null, 2) + '\n');
    await page.screenshot({ path: `${evidenceDir}/${name}-${width}-${scale}.png` });
  }
  expect(data.visibleMains).toBe(1);
  expect(data.mainScroll).toBeLessThanOrEqual(data.mainClient + 1);
  expect(data.documentScroll).toBeLessThanOrEqual(width);
  expect(data.bounds).toEqual([]); expect(data.split).toEqual([]);
  for (const control of data.controls) {
    expect(control.font).toBe(14 * scale);
    expect(control.height).toBeGreaterThanOrEqual(44);
  }
  return data;
}

async function configure(page, source, name, checkScope) {
  await page.getByRole('button', { name: /^Discover listings/ }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  if (source === 'offertoday') {
    await expect(page.getByRole('button', { name: 'All major categories', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Choose one major category', exact: true }).click();
    await page.getByRole('radio').first().check();
  } else {
    await page.getByRole('button', { name: 'Selected major categories', exact: true }).click();
    await page.getByRole('checkbox').first().check();
  }
  await checkScope();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Page Depth per Query Target', { exact: true }).fill('1');
  await page.getByLabel('Run Page Cap', { exact: true }).fill('10000');
}

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`actual Scheduler authoring remains readable at ${width}px ${scale * 100}%`, async ({ page }) => {
    test.skip(!actualAPI, 'Requires explicit read-only SCHEDULER_CONTROL_READ_API.');
    await setup(page, width, scale);
    const commands = [], reviews = [], delivered = [];
    await page.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      if (request.method() === 'POST' && path === '/api/automations/reviews') reviews.push(request.postDataJSON());
      else if (request.method() !== 'GET') { commands.push(path); await route.abort(); return; }
      const response = await route.fetch({ maxRetries: 0 });
      expect(response.status()).toBe(200);
      delivered.push({ path, method: request.method(), payload: await response.json() });
      await route.fulfill({ response });
    });
    for (const source of ['jobsdb', 'ctgoodjobs', 'offertoday']) {
      await page.goto(`/#scheduler?source=${source}`);
      await expect(page.getByRole('button', { name: 'New Automation', exact: true })).toBeVisible();
      await measure(page, `${source}-board`, width, scale);
      await page.getByRole('button', { name: 'New Automation', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Choose task', exact: true })).toBeVisible();
      await measure(page, `${source}-intent`, width, scale);
      await configure(page, source, 'Readable schedule draft', () => measure(page, `${source}-scope`, width, scale));
      await measure(page, `${source}-execution`, width, scale);
      await page.reload();
      await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Readable schedule draft');
      await expect(page.getByLabel('Run Page Cap', { exact: true })).toHaveValue('10000');
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Schedule and readiness', exact: true })).toBeVisible();
      await measure(page, `${source}-review`, width, scale);
      expect(reviews.at(-1).configuration).toMatchObject({ name: 'Readable schedule draft', scope: { source_site: source }, listing_settings: { page_depth: 1, run_page_cap: 10000, crawl_mode: 'headless' }, timezone: 'Asia/Hong_Kong' });
      expect(reviews.at(-1).configuration.scope).toMatchObject({ mode: 'selected' });
      expect(reviews.at(-1).configuration.scope.classification_ids).toHaveLength(1);
      expect(reviews.at(-1).configuration.scope.classification_ids[0]).toMatch(new RegExp(`^${source}:`));
      const edit = page.getByRole('button', { name: 'Edit configuration', exact: true });
      await edit.focus(); await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { name: 'Configure run', exact: true })).toBeFocused();
      await expect(page.getByLabel('Run Page Cap', { exact: true })).toHaveValue('10000');
      await page.getByRole('button', { name: 'Back to board', exact: false }).click();
      await expect(page).toHaveURL(new RegExp(`#scheduler\\?source=${source}$`));
    }
    expect(commands).toEqual([]);
    if (evidenceDir) await writeFile(`${evidenceDir}/actual-data-${width}-${scale}.json`, JSON.stringify({ commands, reviews, delivered }, null, 2) + '\n');
  });

  test(`controlled Scheduler save and dispatch remain readable at ${width}px ${scale * 100}%`, async ({ page }) => {
    await setup(page, width, scale);
    const requests = await interceptScheduler(page);
    await page.goto('/#scheduler');
    await expect(page.getByRole('heading', { name: 'Morning listings', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Show configuration and latest run', exact: true }).click();
    await measure(page, 'controlled-board-expanded', width, scale);
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Morning listings');
    await page.getByLabel('Name', { exact: true }).fill('Readable edited schedule');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Save reviewed Automation', exact: true })).toBeEnabled();
    await measure(page, 'controlled-reviewed-edit', width, scale);
    await page.getByRole('button', { name: 'Save reviewed Automation', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Automation saved.', exact: true })).toBeFocused();
    await measure(page, 'controlled-saved', width, scale);
    const update = requests.find(request => request.method === 'PUT');
    expect(update.body.configuration.name).toBe('Readable edited schedule');
    expect(update.body).not.toHaveProperty('initial_state');
    await page.getByRole('button', { name: 'Back to board', exact: true }).click();
    await page.getByRole('button', { name: 'Run now', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Confirm and start', exact: true })).toBeEnabled();
    await measure(page, 'controlled-plan', width, scale);
    await page.getByRole('button', { name: 'Confirm and start', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Run request accepted.', exact: true })).toBeFocused();
    await expect(page.getByRole('link', { name: 'View task', exact: true })).toHaveAttribute('href', '#crawl-tasks?task=created-task');
    await measure(page, 'controlled-dispatched', width, scale);
    const dispatched = requests.filter(request => /\/dispatch$/.test(request.path));
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0].body).toEqual({ confirmation_token: 'token-1', expected_plan_fingerprint: 'fingerprint-1' });
  });
}
