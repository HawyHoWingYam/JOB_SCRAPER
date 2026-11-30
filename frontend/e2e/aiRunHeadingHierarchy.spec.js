import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import fs from 'node:fs/promises';
import path from 'node:path';

const api = process.env.AI_RUN_HEADING_API;
const artifacts = process.env.AI_RUN_HEADING_ARTIFACTS;
const label = process.env.AI_RUN_HEADING_LABEL;
const layouts = [[1366, 1], [1366, 2], [760, 1], [760, 2], [320, 1], [320, 2]];

for (const [width, scale, forced = false] of [...layouts, [320, 2, true]]) {
  test(`actual UUID heading hierarchy at ${width}/${scale * 100}${forced ? ' forced' : ''}`, async ({ page, request, routes }, testInfo) => {
    if (!api || !artifacts || !label) throw new Error('Use the owned heading runner');
    const read = async endpoint => {
      const response = await request.get(api + endpoint);
      expect(response.ok()).toBe(true);
      return response.json();
    };
    const before = await read('/api/test/heading-state');
    expect(Object.keys(before)).toHaveLength(44);
    const { runs } = await read('/api/ai/runs?limit=20');
    const uuid = /^[0-9a-f]{8}-[0-9a-f-]{27}$/;
    const selected = runs.find(run => uuid.test(run.id) && run.failed_items > 50);
    const empty = runs.find(run => uuid.test(run.id) && run.total_items === 0);
    expect(selected).toBeTruthy(); expect(empty).toBeTruthy();
    const commands = [], errors = [], reads = [];
    let failSecond = true;
    page.on('pageerror', error => errors.push(error.message));
    await routes.route(/^https?:\/\/[^/]+\/api\//, async route => {
      const req = route.request(), url = new URL(req.url()), endpoint = url.pathname + url.search;
      if (req.method() !== 'GET') {
        commands.push({ method: req.method(), endpoint });
        await route.fulfill({ status: 405, json: { detail: 'Read-only heading inspection' } });
        return;
      }
      reads.push(endpoint);
      const response = await route.fetch({ url: api + endpoint, maxRetries: 0 });
      if (failSecond && url.pathname === `/api/ai/runs/${empty.id}`) {
        await route.fulfill({ status: 503, json: { detail: 'Controlled selected details delivery failure' } });
      } else await route.fulfill({ response });
    });
    await page.setViewportSize({ width, height: 900 });
    if (forced) await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.addInitScript(value => document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = `${16 * value}px`;
    }, { once: true }), scale);
    await page.goto(`/#ai?run=${selected.id}`);
    const region = id => page.getByRole('region', { name: `Inspect run ${id}`, exact: true });
    const inspection = region(selected.id);
    const heading = inspection.getByRole('heading', { name: `Run details: ${selected.id}`, exact: true });
    await expect(inspection.locator('.ai-history-items li')).toHaveCount(50);
    await expect(heading).toBeFocused();
    await heading.scrollIntoViewIfNeeded();
    const geometry = await inspection.evaluate(panel => {
      const title = panel.querySelector('h3'), code = panel.querySelector('.ai-inspection-identity code');
      const origin = panel.getBoundingClientRect().top;
      const rect = element => element ? { top: element.getBoundingClientRect().top - origin,
        height: element.getBoundingClientRect().height, text: element.textContent,
        font: getComputedStyle(element).fontSize, overflow: getComputedStyle(element).overflow,
        textOverflow: getComputedStyle(element).textOverflow } : null;
      return { heading: rect(title), identity: rect(code), close: rect(panel.querySelector('a')),
        rootFont: getComputedStyle(document.documentElement).fontSize,
        main: { client: document.querySelector('main').clientWidth, scroll: document.querySelector('main').scrollWidth },
        panel: { client: panel.clientWidth, scroll: panel.scrollWidth } };
    });
    const filename = `${label}-${testInfo.project.name}-${width}-${scale * 100}${forced ? '-forced' : ''}`;
    await page.screenshot({ path: path.join(artifacts, filename + '.png') });
    await fs.writeFile(path.join(artifacts, filename + '-geometry.json'), JSON.stringify(geometry, null, 2));
    await expect(heading).toHaveText('Run details');
    const identity = inspection.locator('.ai-inspection-identity');
    await expect(identity).toHaveText(`Run ID ${selected.id}`);
    await expect(identity.locator('code')).toHaveText(selected.id);
    expect(geometry.identity.font).toBe(`${14 * scale}px`);
    expect(geometry.rootFont).toBe(`${16 * scale}px`);
    expect(geometry.heading.height).toBeLessThanOrEqual(40 * scale);
    expect(geometry.identity.overflow).toBe('visible');
    expect(geometry.identity.textOverflow).not.toBe('ellipsis');
    expect(geometry.main.scroll).toBeLessThanOrEqual(geometry.main.client + 1);
    expect(geometry.panel.scroll).toBeLessThanOrEqual(geometry.panel.client + 1);
    const selectedText = await identity.locator('code').evaluate(element => {
      const range = document.createRange(); range.selectNodeContents(element);
      const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
      const result = selection.toString(); selection.removeAllRanges(); return result;
    });
    expect(selectedText).toBe(selected.id);
    await inspection.getByLabel('Item outcome').selectOption('excluded');
    await expect(inspection.locator('.ai-history-items li')).toHaveCount(3);
    await expect(identity.locator('code')).toHaveText(selected.id);
    await inspection.getByRole('link', { name: 'Close run details', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(inspection).toHaveCount(0);
    await page.getByRole('region', { name: 'Run history and inspection' })
      .getByRole('link', { name: empty.id, exact: true }).click();
    const second = region(empty.id);
    await expect(second.getByRole('heading', { name: `Run details: ${empty.id}`, exact: true })).toBeFocused();
    await expect(second.locator('.ai-inspection-identity code')).toHaveText(empty.id);
    await expect(second.getByRole('alert')).toContainText('Controlled selected details delivery failure');
    const beforeRecovery = reads.filter(endpoint => endpoint === `/api/ai/runs/${empty.id}?include_job_ids=false&include_excluded_job_ids=false`).length;
    failSecond = false;
    await second.getByRole('button', { name: 'Retry run details', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(second.getByRole('alert')).toHaveCount(0);
    await expect(second).toContainText('0 selected');
    expect(reads.filter(endpoint => endpoint === `/api/ai/runs/${empty.id}?include_job_ids=false&include_excluded_job_ids=false`)).toHaveLength(beforeRecovery + 1);
    await second.getByRole('link', { name: 'Close run details', exact: true }).click();
    await page.getByRole('region', { name: 'Run history and inspection' })
      .getByRole('link', { name: selected.id, exact: true }).click();
    await expect(heading).toBeFocused();
    await expect(identity.locator('code')).toHaveText(selected.id);
    await page.reload();
    await expect(heading).toBeFocused();
    await expect(identity.locator('code')).toHaveText(selected.id);
    await expect(inspection.locator('.ai-history-items li')).toHaveCount(50);
    expect(new URL(page.url()).hash).toBe(`#ai?run=${selected.id}`);
    expect(commands).toEqual([]); expect(errors).toEqual([]);
    const after = await read('/api/test/heading-state');
    expect(after).toEqual(before);
    await fs.writeFile(path.join(artifacts, filename + '-result.json'), JSON.stringify({
      selectedId: selected.id, secondId: empty.id, commands, errors, reads, geometry, before, after,
    }, null, 2));
  });
}
