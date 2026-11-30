import { expect } from '@playwright/test';
import { test } from './routeLifecycle.js';
import { expectFormFits } from './manualFormGeometry.js';

test('Manual unconfirmed save action resizes immediately with its locked form and preserves replay', async ({ page, routes }) => {
  const commands = [];
  await routes.route(/^https?:\/\/[^/]+\/api\//, route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/jobs/manual' && request.method() === 'POST') {
      commands.push({ body: request.postDataJSON(), key: request.headers()['idempotency-key'] });
      return route.fulfill({ status: 503, json: { detail: 'Save result is unconfirmed' } });
    }
    if (path === '/api/jobs/filters' && request.method() === 'GET') {
      return route.fulfill({ json: { employment_types: [] } });
    }
    throw new Error(`Unexpected controlled API request: ${request.method()} ${path}`);
  });
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto('/#add-job');
  await page.getByLabel('Job Title', { exact: false }).fill('Retained resize recovery');
  await page.getByLabel('New Company', { exact: true }).check();
  await page.getByLabel('Company Name', { exact: false }).fill('Resize Company');
  await page.getByRole('main').getByRole('button', { name: 'Add Job', exact: true }).click();
  const retry = page.getByRole('button', { name: 'Retry previous save', exact: true });
  await expect(retry).toBeVisible();
  await page.reload();
  await expect(retry).toBeVisible();
  expect(commands).toHaveLength(1);
  await expect(page.getByLabel('Job Title', { exact: false })).toBeDisabled();
  expect(await retry.evaluate(button => getComputedStyle(button).fontSize)).toBe('14px');
  const resized = await retry.evaluate(button => {
    document.documentElement.style.fontSize = '200%';
    const style = getComputedStyle(button);
    return { font: style.fontSize, paddingTop: style.paddingTop };
  });
  expect(resized).toEqual({ font: '28px', paddingTop: '16px' });
  await expectFormFits(page, page.locator('.add-job-form'), page.getByRole('main'));
  expect(commands).toHaveLength(1);
  await retry.focus(); await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Save result is unconfirmed');
  await expect.poll(() => commands.length).toBe(2);
  expect(commands[1]).toEqual(commands[0]);
});
