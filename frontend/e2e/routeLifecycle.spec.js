import { expect } from '@playwright/test';
import { test } from './routeLifecycle';

const api = process.env.NAVIGATION_LANDING_READ_API;
for (const width of [1366, 320]) test(`drains canceled and current actual capability callbacks before removing interception at ${width}px`, async ({ page, routes }) => {
  test.skip(!api, 'Requires explicitly read-only actual capability API.');
  await page.setViewportSize({ width, height: 900 });
  const releases = [], callbacks = [], actual = [], finished = [];
  let firstSettled;
  const firstDone = new Promise(resolve => { firstSettled = resolve; });
  await routes.route('**/api/capabilities*', async route => {
    const id = actual.length;
    const response = await route.fetch({ url: api + '/api/capabilities', maxRetries: 0 });
    expect(response.status()).toBe(200); actual[id] = await response.json();
    callbacks.push(id);
    await new Promise(resolve => { releases[id] = resolve; });
    await route.fulfill({ response }); finished.push(id);
    if (id === 0) firstSettled();
  });
  await page.goto('/');
  await page.evaluate(() => {
    window.relayController = new AbortController();
    window.relayCanceled = fetch('/api/capabilities?owner=0', { signal: window.relayController.signal }).then(() => 'unexpected success', error => error.name);
  });
  await expect.poll(() => releases.filter(Boolean).length).toBe(1);
  await page.evaluate(() => { window.relayController.abort();
    window.relayCurrent = fetch('/api/capabilities?owner=1').then(response => response.json()); });
  await expect.poll(() => releases.filter(Boolean).length).toBe(2);
  expect(await page.evaluate(() => window.relayCanceled)).toBe('AbortError');
  let removal;
  try {
    removal = routes.remove(); releases[0](); await firstDone;
    // A public read after the first callback settles orders the protocol command
    // behind its internal interceptor update, reproducing the old teardown race.
    await page.evaluate(() => document.title);
    releases[1](); await removal;
    expect(await page.evaluate(() => window.relayCurrent)).toEqual(actual[1]);
    expect(callbacks).toEqual([0, 1]); expect(finished).toEqual([0, 1]);
  } finally { for (const release of releases) release?.(); await removal; }
});
