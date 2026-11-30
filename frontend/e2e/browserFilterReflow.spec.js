import { test, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

const actualAPI = process.env.BROWSER_FILTER_READ_API;
const evidenceDir = process.env.BROWSER_FILTER_EVIDENCE_DIR;
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'wait' }));

async function evidence(page, name, value) {
  if (!evidenceDir) return;
  await mkdir(evidenceDir, { recursive: true });
  await writeFile(`${evidenceDir}/${name}.json`, JSON.stringify(value, null, 2) + '\n');
  await page.screenshot({ path: `${evidenceDir}/${name}.png` });
}

async function measure(page, phase, width, scale) {
  const data = await page.locator('.filter-deck').evaluate(deck => {
    const main = document.querySelector('#main-content'), bounds = [], split = [], clipped = [];
    for (const element of deck.querySelectorAll('.filter-field,.filter-chip,.filter-selector-trigger,.filter-selector-chip,.filter-selector-search,.filter-selector-options label,.filter-date-note,.filter-selector-empty,.filter-facet-state')) {
      if (!element.getClientRects().length) continue;
      const rect = element.getBoundingClientRect(), walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!node.textContent.trim() || node.parentElement.closest('option')) continue;
        const range = document.createRange(); range.selectNodeContents(node);
        for (const line of range.getClientRects()) if (line.width && (line.left < rect.left - 1 || line.right > rect.right + 1)) bounds.push(node.textContent.trim());
        for (const match of node.textContent.matchAll(/[A-Za-z]{4,}/g)) {
          range.setStart(node, match.index); range.setEnd(node, match.index + match[0].length);
          if ([...range.getClientRects()].filter(line => line.width && line.height).length > 1) split.push(match[0]);
        }
      }
    }
    for (const element of deck.querySelectorAll('.filter-selector-chip span')) if (element.scrollWidth > element.clientWidth + 1) clipped.push(element.textContent);
    const controls = [...deck.querySelectorAll('button,select,input:not([type=checkbox])')].filter(element => element.getClientRects().length).map(element => ({ name: element.getAttribute('aria-label') || element.type, font: parseFloat(getComputedStyle(element).fontSize), width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height }));
    return { mainClient: main.clientWidth, mainScroll: main.scrollWidth, documentScroll: document.documentElement.scrollWidth, bounds: [...new Set(bounds)], split: [...new Set(split)], clipped, controls };
  });
  await evidence(page, `${phase}-${width}-${scale}`, data);
  expect(data.mainScroll).toBeLessThanOrEqual(data.mainClient + 1);
  expect(data.documentScroll).toBeLessThanOrEqual(width);
  expect(data.bounds).toEqual([]); expect(data.split).toEqual([]); expect(data.clipped).toEqual([]);
  for (const control of data.controls) { expect(control.font).toBe(14 * scale); expect(control.height).toBeGreaterThanOrEqual(44); }
}

async function centerHit(control) {
  await control.scrollIntoViewIfNeeded();
  expect(await control.evaluate(element => {
    const rect = element.getBoundingClientRect(), x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
    const hit = document.elementFromPoint(x, y);
    return x >= 0 && x <= innerWidth && y >= 0 && y <= innerHeight && (hit === element || element.contains(hit));
  })).toBe(true);
}

for (const width of [1366, 760, 320]) for (const scale of [1, 2]) {
  test(`actual Browser filters preserve complete selections and recover at ${width}px ${scale * 100}%`, async ({ page }) => {
    test.skip(!actualAPI, 'Requires explicit BROWSER_FILTER_READ_API.');
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${scale * 100}%`; }, { once: true }), scale);
    const delivered = [], commands = [];
    let failFacets = false;
    await page.route(url => url.pathname.startsWith('/api/'), async route => {
      const request = route.request(), path = new URL(request.url()).pathname, method = request.method();
      if (method !== 'GET' && !(method === 'POST' && ['/api/jobs/search', '/api/jobs/search/facets'].includes(path))) { commands.push(path); await route.abort(); return; }
      const response = await route.fetch({ url: `${actualAPI}${path}${new URL(request.url()).search}`, maxRetries: 0 });
      expect(response.status()).toBe(200);
      const payload = await response.json();
      delivered.push({ path, method, request: request.postData() ? request.postDataJSON() : null, payload });
      if (failFacets && path === '/api/jobs/search/facets') { await route.fulfill({ status: 503, json: { detail: 'Filter counts temporarily unavailable' } }); return; }
      await route.fulfill({ response });
    });
    await page.goto('/#jobs');
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    const categories = page.getByRole('button', { name: 'Source Classification Paths, 0 selected' });
    await expect(categories).toBeEnabled(); await categories.click();
    const facets = delivered.findLast(item => item.path === '/api/jobs/search/facets').payload;
    const root = facets.source_classifications.find(option => option.source === 'jobsdb' && !option.parent_id && option.count > 0 && facets.source_classifications.some(child => child.parent_id === option.id && child.count > 0));
    expect(root).toBeTruthy();
    const label = `JobsDB · ${root.path || root.label}`;
    const expand = page.getByRole('button', { name: `Show children of ${label}`, exact: true });
    await expand.click();
    await expect(page.getByRole('button', { name: `Hide children of ${label}`, exact: true })).toHaveAttribute('aria-expanded', 'true');
    await measure(page, 'expanded-classification', width, scale);
    const child = facets.source_classifications.find(option => option.parent_id === root.id && option.count > 0);
    const childLabel = `JobsDB · ${child.path || child.label}`;
    await page.getByRole('checkbox', { name: `${childLabel} (${child.count} jobs)`, exact: true }).check();
    await measure(page, 'selected-child', width, scale);
    const search = page.getByRole('searchbox', { name: 'Search Source Classification Paths' });
    const initialRequests = delivered.length;
    await search.fill('no such classification');
    await expect(page.getByRole('status', { name: 'Source Classification Paths search results' })).toContainText('Clear or change this search.');
    await measure(page, 'no-matching-classification', width, scale);
    await search.clear();
    await expect(page.getByRole('checkbox', { name: `${childLabel} (${child.count} jobs)`, exact: true })).toBeChecked();
    await expect(page.getByRole('button', { name: `Hide children of ${label}`, exact: true })).toBeVisible();
    expect(delivered).toHaveLength(initialRequests);
    await page.getByRole('checkbox', { name: `${label} (${root.count} jobs)`, exact: true }).check();
    await expect(page.getByRole('checkbox', { name: `${childLabel} (${child.count} jobs)`, exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: `Remove ${childLabel} from Source Classification Paths`, exact: true })).toHaveCount(0);
    const remove = page.getByRole('button', { name: `Remove ${label} from Source Classification Paths`, exact: true });
    await centerHit(remove); await measure(page, 'selected-parent', width, scale);
    await page.getByRole('button', { name: 'Employment Type, 0 selected' }).click();
    const employment = facets.employment_types.find(option => option.count > 0);
    await page.getByRole('checkbox', { name: `${employment.label} (${employment.count} jobs)`, exact: true }).check();
    const employmentSearch = page.getByRole('searchbox', { name: 'Search Employment Type' });
    await employmentSearch.fill('no such employment');
    await expect(page.getByRole('status', { name: 'Employment Type search results' })).toBeVisible();
    await measure(page, 'no-matching-employment', width, scale); await employmentSearch.clear();
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Source Classification Paths, 1 selected', includeHidden: true })).toBeHidden();
    await page.getByRole('button', { name: 'Filters', exact: true }).click();
    await expect(remove).toBeVisible();
    await centerHit(page.getByLabel('Date From', { exact: true }));
    await page.getByLabel('Job experience from', { exact: true }).fill('5');
    await page.getByLabel('Job experience to', { exact: true }).fill('2');
    await expect(page.locator('.filter-deck').getByRole('alert')).toContainText('Experience');
    await measure(page, 'validation', width, scale);
    await page.getByLabel('Job experience from', { exact: true }).clear(); await page.getByLabel('Job experience to', { exact: true }).clear();
    failFacets = true;
    await page.getByRole('button', { name: 'New search', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Filter counts temporarily unavailable');
    const application = delivered.findLast(item => item.path === '/api/jobs/search');
    const submitted = application.request;
    expect(submitted.scope.layers[0].structured_filters).toMatchObject({ source_classification_ids: [root.id], employment_type_codes: [employment.id] });
    await expect(page.getByRole('button', { name: 'Employment Type, 0 selected' })).toBeDisabled();
    await measure(page, 'facet-failure', width, scale);
    await page.getByLabel('Job experience from', { exact: true }).fill('1');
    const searchCount = delivered.filter(item => item.path === '/api/jobs/search').length;
    failFacets = false;
    const retry = page.getByRole('button', { name: 'Retry filter counts', exact: true });
    await centerHit(retry); await retry.focus(); await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Employment Type, 0 selected' })).toBeEnabled();
    expect(delivered.filter(item => item.path === '/api/jobs/search')).toHaveLength(searchCount);
    expect(delivered.findLast(item => item.path === '/api/jobs/search/facets').request.scope).toEqual(application.payload.applied_scope);
    await expect(page.getByLabel('Job experience from', { exact: true })).toHaveValue('1');
    await measure(page, 'recovered-facets', width, scale);
    await page.getByRole('button', { name: 'Discard draft', exact: true }).click();
    await page.reload();
    await expect(page.getByRole('region', { name: 'Applied layers' })).toContainText(root.label);
    expect(delivered.findLast(item => item.path === '/api/jobs/search').request.scope).toEqual(submitted.scope);
    await page.getByRole('button', { name: 'Edit layer', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Employment Type, 1 selected' })).toBeVisible();
    await page.getByRole('button', { name: `Remove ${label} from Source Classification Paths`, exact: true }).click();
    await measure(page, 'edited-employment', width, scale);
    const nextSearch = page.waitForResponse(response => new URL(response.url()).pathname === '/api/jobs/search');
    await page.getByRole('button', { name: 'Apply layer changes', exact: true }).click(); await nextSearch;
    await expect(page.locator('.job-card').first()).toBeVisible();
    const employmentResult = delivered.findLast(item => item.path === '/api/jobs/search');
    expect(employmentResult.request.scope.layers[0].client_id).toBe(submitted.scope.layers[0].client_id);
    expect(employmentResult.request.scope.layers[0].structured_filters).toMatchObject({ employment_type_codes: [employment.id], source_classification_ids: [] });
    expect(employmentResult.payload.total).toBeGreaterThan(0);
    expect(employmentResult.payload.jobs.length).toBeGreaterThan(0);
    for (const job of employmentResult.payload.jobs) expect(job.employment_types.map(item => item.code)).toContain(employment.id);
    expect(commands).toEqual([]);
    await evidence(page, `actual-data-${width}-${scale}`, { delivered, commands });
  });
}
