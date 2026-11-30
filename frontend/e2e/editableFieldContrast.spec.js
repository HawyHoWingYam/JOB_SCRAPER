import { expect } from '@playwright/test';
import { test } from './routeLifecycle';
import { readFile, writeFile } from 'node:fs/promises';
import { interceptScheduler } from './scheduler/fixtures';
import { interceptSettings } from './scheduler/settingsFixtures';
import { interceptAI } from './scheduler/aiFixtures';
import { backgroundCandidates, compositeColor, contrastRatio } from './contrastColors';

const fixture = JSON.parse(await readFile(new URL('../src/fixtures/job_intelligence_product_surfaces.json', import.meta.url), 'utf8'));
const fieldSelector = 'input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="hidden"]), select, textarea';
const layouts = [[1366, 1], [1366, 2], [760, 1], [760, 2], [320, 1], [320, 2], [320, 2, 'active']];

async function setup(page, routes) {
  const routePage = { route: routes.route };
  const scheduler = await interceptScheduler(routePage);
  const settings = await interceptSettings(routePage); settings.allowLoad();
  const ai = await interceptAI(routePage);
  const commands = [], reads = [], unexpected = [], errors = [];
  let job = { ...fixture.job_detail, origin: 'manual_entry', manual_editable: true,
    source_classification_paths: [], source_employment_labels: [] };
  page.on('pageerror', error => errors.push(error.message));
  await routes.route(url => url.pathname.startsWith('/api/') &&
    !url.pathname.startsWith('/api/settings/') && !url.pathname.startsWith('/api/ai/') &&
    !['/api/task-control-board', '/api/automations', '/api/automations/automation-1', '/api/automations/reviews'].includes(url.pathname) &&
    !url.pathname.startsWith('/api/source-classifications/'), async route => {
    const request = route.request(), path = new URL(request.url()).pathname, method = request.method();
    let response;
    if (path.startsWith('/api/jobs/manual') && ['POST', 'PATCH'].includes(method)) {
      const body = request.postDataJSON(); commands.push({ method, body, key: request.headers()['idempotency-key'] });
      job = { ...job, ...body, company_name: 'Boundary Company 中文' }; response = job;
    } else if (path === '/api/jobs/search') response = { ...fixture.job_search, jobs: [job], total: 1 };
    else if (path === '/api/jobs/search/facets' || path === '/api/jobs/filters') response = fixture.job_filters;
    else if (path === `/api/jobs/${job.id}`) response = job;
    else if (path.endsWith('/similar')) response = { result_source: 'similarity', recommendations: [] };
    else if (path === '/api/companies') response = fixture.companies;
    else if (path === '/api/companies/enrichment-runs/current') response = null;
    else if (path === '/api/capabilities') response = { retrieval: { lexical: { available: true } } };
    else { unexpected.push(`${method} ${path}`); await route.fulfill({ status: 501, json: { detail: 'Unexpected controlled request' } }); return; }
    if (!path.startsWith('/api/jobs/manual')) reads.push({ path, method });
    await route.fulfill({ json: response });
  });
  return { commands, reads, unexpected, errors, scheduler, settings: settings.requests, ai };
}

async function measure(page, owner, surface, records) {
  const fields = owner.locator(fieldSelector);
  let measured = 0;
  for (let i = 0; i < await fields.count(); i += 1) {
    const field = fields.nth(i);
    if (!await field.isVisible()) continue;
    if (!await field.isEnabled()) {
      records.push({ surface, inactive: true, id: await field.getAttribute('id') });
      continue;
    }
    measured += 1;
    const value = await field.inputValue();
    const selected = await field.evaluate(element => element.tagName === 'SELECT'
      ? [...element.selectedOptions].map(option => option.value) : null);
    // Scroll inside the actual owner before checking the complete focus outline.
    await field.evaluate(element => element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }));
    await field.evaluate(element => element.blur());
    let defaultBorders;
    for (const state of ['default', 'hover', 'keyboard-focus']) {
      await page.mouse.move(0, 0);
      if (state === 'hover') await field.hover();
      if (state === 'keyboard-focus') {
        await field.focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
        await expect(field).toBeFocused();
        await field.evaluate(element => element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }));
      }
      const data = await field.evaluate(element => {
        const css = getComputedStyle(element), rect = element.getBoundingClientRect(), layers = [];
        for (let node = element.parentElement; node; node = node.parentElement) {
          const style = getComputedStyle(node);
          layers.unshift({ color: style.backgroundColor, image: style.backgroundImage, opacity: style.opacity, filter: style.filter });
        }
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return { id: element.id, name: element.getAttribute('aria-label') || element.labels?.[0]?.textContent?.trim(),
          borders: ['Top', 'Right', 'Bottom', 'Left'].map(side => ({ color: css[`border${side}Color`],
            width: parseFloat(css[`border${side}Width`]), style: css[`border${side}Style`] })),
          color: css.color, background: css.backgroundColor, backgroundImage: css.backgroundImage,
          backgroundClip: css.backgroundClip, backgroundPosition: css.backgroundPosition,
          backgroundRepeat: css.backgroundRepeat, paddingRight: parseFloat(css.paddingRight),
          manualSelect: element.matches('select.add-job-select'), appearance: css.appearance,
          forcedColors: matchMedia('(forced-colors: active)').matches,
          layers, opacity: css.opacity, filter: css.filter,
          focusVisible: element.matches(':focus-visible'), outline: css.outlineStyle,
          outlineWidth: parseFloat(css.outlineWidth), outlineOffset: parseFloat(css.outlineOffset), outlineColor: css.outlineColor,
          forcedColorAdjust: css.forcedColorAdjust, rect: { x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom,
            width: rect.width, height: rect.height }, hit: hit === element || element.contains(hit) };
      });
      expect(data.opacity).toBe('1'); expect(data.filter).toBe('none');
      expect(data.backgroundClip).toBe('border-box');
      if (data.manualSelect && data.forcedColors) {
        expect(data.backgroundImage).toBe('none'); expect(data.appearance).toBe('auto');
      }
      let arrowColor;
      if (data.backgroundImage !== 'none') {
        // The existing 12px Manual chevron is confined to the reserved right
        // inset. It paints neither the field boundary nor its value text area.
        expect(data.manualSelect).toBe(true); expect(data.backgroundRepeat).toBe('no-repeat');
        expect(data.backgroundPosition).toMatch(/12px/); expect(data.paddingRight).toBeGreaterThanOrEqual(36);
        const svg = decodeURIComponent(data.backgroundImage);
        expect(svg).toContain("width='12' height='12'");
        const stroke = /stroke='(#[\da-f]{6})'/i.exec(svg)?.[1]; expect(stroke).toBeTruthy();
        arrowColor = `rgb(${[1, 3, 5].map(index => parseInt(stroke.slice(index, index + 2), 16)).join(', ')})`;
      }
      data.contrast = backgroundCandidates(data.layers).map(adjacent => {
        const fill = compositeColor(data.background, adjacent);
        return { adjacent, text: contrastRatio(compositeColor(data.color, fill), fill),
          borders: data.borders.map(border => contrastRatio(compositeColor(border.color, fill), adjacent)),
          outline: data.outlineWidth ? contrastRatio(compositeColor(data.outlineColor, adjacent), adjacent) : null,
          arrow: arrowColor ? contrastRatio(compositeColor(arrowColor, fill), fill) : null };
      });
      records.push({ surface, state, ...data });
      if (state === 'default') defaultBorders = data.borders.map(border => border.color);
      for (const ratios of data.contrast) {
        expect(ratios.text, `${surface}/${data.name}/${state} text`).toBeGreaterThanOrEqual(4.5);
        for (const ratio of ratios.borders) expect(ratio, `${surface}/${data.name}/${state} field boundary`).toBeGreaterThanOrEqual(3);
        if (ratios.arrow !== null) expect(ratios.arrow, `${surface}/${data.name}/${state} select arrow`).toBeGreaterThanOrEqual(3);
        if (state === 'keyboard-focus' && data.outlineWidth) expect(ratios.outline).toBeGreaterThanOrEqual(3);
      }
      for (const border of data.borders) { expect(border.width).toBeGreaterThanOrEqual(1); expect(border.style).toBe('solid'); }
      expect(data.rect.width).toBeGreaterThanOrEqual(24); expect(data.rect.height).toBeGreaterThanOrEqual(24);
      expect(data.rect.x).toBeGreaterThanOrEqual(-1); expect(data.rect.right).toBeLessThanOrEqual(page.viewportSize().width + 1);
      expect(data.rect.y).toBeGreaterThanOrEqual(-1); expect(data.rect.bottom).toBeLessThanOrEqual(page.viewportSize().height + 1);
      expect(data.hit).toBe(true);
      if (state === 'keyboard-focus') {
        expect(data.focusVisible).toBe(true);
        // Manual's existing focused border is its indicator; other fields use an outline.
        if (data.outlineWidth) {
          expect(data.outline).toBe('solid');
          const inset = Math.max(0, data.outlineWidth + data.outlineOffset);
          expect(data.rect.x - inset).toBeGreaterThanOrEqual(-1);
          expect(data.rect.right + inset).toBeLessThanOrEqual(page.viewportSize().width + 1);
          expect(data.rect.y - inset).toBeGreaterThanOrEqual(-1);
          expect(data.rect.bottom + inset).toBeLessThanOrEqual(page.viewportSize().height + 1);
        } else expect(data.borders.map(border => border.color)).not.toEqual(defaultBorders);
      }
      expect(await field.inputValue()).toBe(value);
      expect(await field.evaluate(element => element.tagName === 'SELECT' ? [...element.selectedOptions].map(option => option.value) : null)).toEqual(selected);
      expect(data.forcedColorAdjust).toBe('auto');
    }
  }
  expect(measured, surface).toBeGreaterThan(0);
  const bounds = await page.locator('main').evaluate(main => ({ main: main.clientWidth, scroll: main.scrollWidth,
    document: document.documentElement.scrollWidth, viewport: innerWidth }));
  expect(bounds.scroll).toBeLessThanOrEqual(bounds.main + 1); expect(bounds.document).toBeLessThanOrEqual(bounds.viewport);
}

for (const [width, scale, forcedColors] of layouts) {
  test(`editable fields retain boundary, keyboard focus and workflow at ${width}px ${scale * 100}% ${forcedColors || 'normal'}`, async ({ page, routes }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: forcedColors || 'none' });
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${scale * 100}%`;
    }, { once: true }), scale);
    const guard = await setup(page, routes), records = [];
    try {
      await page.goto('/#settings');
      const model = page.getByLabel('AI Enrichment Model', { exact: true }); await expect(model).toBeVisible();
      await model.clear(); await measure(page, page.locator('.ai-settings-page'), 'AI Settings', records);
      if (width === 320) {
        await model.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await model.focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
        await page.screenshot({ path: testInfo.outputPath('settings-empty-field-focus.png') });
      }
      await model.fill('Retained model 中文');
      await page.getByRole('button', { name: 'Scraper Pacing', exact: true }).click();
      await measure(page, page.locator('main'), 'Pacing', records);
      await page.getByRole('button', { name: 'AI Runtime', exact: true }).click(); await expect(model).toHaveValue('Retained model 中文');
      expect(guard.settings.filter(call => call.method !== 'GET')).toEqual([]);

      await page.goto('/#companies'); await expect(page.getByRole('textbox', { name: 'Search companies', exact: true })).toBeVisible();
      await measure(page, page.locator('main'), 'Companies', records);
      await page.getByRole('textbox', { name: 'Search companies', exact: true }).fill('Boundary');
      await page.getByRole('button', { name: 'Search', exact: true }).click();

      await page.goto('/#ai'); await expect(page.getByRole('heading', { name: 'AI Enrichment', exact: true })).toBeVisible();
      await measure(page, page.locator('main'), 'AI filters', records);
      expect(guard.ai.filter(call => call.method !== 'GET' && call.path !== '/api/ai/pending/preview')).toEqual([]);

      await page.goto('/#scheduler'); await page.getByRole('button', { name: 'Edit', exact: true }).click();
      await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Morning listings');
      await page.getByLabel('Name', { exact: true }).clear(); await measure(page, page.locator('main'), 'Task wizard', records);
      await page.getByLabel('Name', { exact: true }).fill('Boundary schedule 中文');
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Save reviewed Automation', exact: true })).toBeEnabled();
      expect(guard.scheduler.filter(call => call.method !== 'GET' && call.path !== '/api/automations/reviews')).toEqual([]);

      await page.goto('/#add-job'); const create = page.locator('.add-job-form');
      await create.getByLabel('New Company', { exact: true }).check();
      await create.getByText('Optional job details', { exact: true }).click();
      await measure(page, create, 'Manual create', records);
      await create.getByLabel('Job Title', { exact: false }).fill('Boundary role 中文');
      await create.getByLabel('Company Name', { exact: false }).fill('Boundary Company 中文');
      await create.getByLabel('Description', { exact: true }).fill('Boundary description 中文\nSecond line');
      await create.getByRole('button', { name: 'Add Job', exact: true }).click();
      await expect(page.getByRole('status').filter({ hasText: 'was added successfully' })).toBeVisible();
      expect(guard.commands).toHaveLength(1);

      await page.goto('/#jobs'); const search = page.getByPlaceholder('Search Job Description...');
      await expect(search).toBeVisible(); await page.getByRole('button', { name: 'Filters', exact: true }).click();
      await measure(page, page.locator('main'), 'Job Browser', records);
      await search.fill('Unapplied boundary draft');
      await page.getByRole('button', { name: 'View Boundary role 中文 at Boundary Company 中文', exact: true }).click();
      const dialog = page.getByRole('dialog'); await dialog.getByRole('button', { name: 'Edit Manual Job', exact: true }).click();
      await dialog.getByText('Optional job details', { exact: true }).click();
      await measure(page, dialog.locator('.add-job-form'), 'Manual edit', records);
      await dialog.getByLabel('Job Title', { exact: false }).fill('Edited boundary role 中文');
      await dialog.getByRole('button', { name: 'Save Job', exact: true }).click();
      await expect(dialog.getByRole('heading', { name: 'Edited boundary role 中文', exact: true })).toBeVisible();
      await dialog.getByRole('button', { name: 'Close job details', exact: true }).click();
      await expect(page.getByRole('button', { name: 'View Edited boundary role 中文 at Boundary Company 中文', exact: true })).toBeFocused();
      await expect(search).toHaveValue('Unapplied boundary draft');
      expect(guard.commands).toHaveLength(2);
      expect(guard.commands.map(call => call.method)).toEqual(['POST', 'PATCH']);
      expect(guard.commands.every(call => Boolean(call.key))).toBe(true);
      expect(guard.commands[0].body).toMatchObject({ title: 'Boundary role 中文', description: 'Boundary description 中文\nSecond line', company: { mode: 'new', name: 'Boundary Company 中文' } });
      expect(guard.commands[1].body).toMatchObject({ title: 'Edited boundary role 中文', description: 'Boundary description 中文\nSecond line' });
      expect(guard.unexpected).toEqual([]); expect(guard.errors).toEqual([]);
    } finally {
      const evidencePath = testInfo.outputPath('field-measurements.json');
      await writeFile(evidencePath, JSON.stringify({ records, guard }, null, 2) + '\n');
      await testInfo.attach('field-measurements', { path: evidencePath, contentType: 'application/json' });
      if (width === 320) await page.screenshot({ path: testInfo.outputPath('field-workflow.png') });
      // Stop mounted polling before the tracked route owner removes handlers.
      page.once('dialog', dialog => dialog.accept());
      // Explicitly leave an unsaved failed Manual case through its own guard.
      // This cleanup happens after evidence/receipts are recorded, without save.
      if (await page.locator('.add-job-form').count()) {
        await page.locator('.sidebar').getByRole('button', { name: 'Job Browser', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Job Browser', exact: true })).toBeVisible();
      }
      await page.goto('about:blank');
    }
  });
}
