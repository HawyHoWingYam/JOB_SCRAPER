import { test } from '@playwright/test';
import { runSchedulerEditJourney, runSchedulerGuidedJourney, runSchedulerSavedJourney, runSchedulerHistoryJourney } from './authoringJourney.js';

for (const size of [{ width: 1366, height: 768 }, { width: 1440, height: 900 }]) {
  test(`edit, review, correct, save and restore source ${size.width}`, async ({ page }) => {
    await page.setViewportSize(size);
    await runSchedulerEditJourney({ page, size });
  });
}

test('new Automation and one-off follow guided scope, review, and exact task handoff', async ({ page }) => {
  await runSchedulerGuidedJourney({ page });
});

test('run saved settings or create an independent one-off, retaining source on return', async ({ page }) => {
  await runSchedulerSavedJourney({ page });
});

test('narrow board and keyboard step navigation remain usable', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 900 });
  await runSchedulerHistoryJourney({ page });
});
