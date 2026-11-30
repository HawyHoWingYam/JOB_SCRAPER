import { test, expect } from '@playwright/test';
import { interceptScheduler } from './fixtures';
import { interceptAI } from './aiFixtures';
import { interceptCrawl } from './crawlFixtures';
import { runAIControlJourney } from './aiControlJourney.js';

for (const width of [1366, 760]) {
  test(`AI preview, actual receipt, inspection, stop and scoped retry at ${width}`, async ({ page }) => {
    await runAIControlJourney({ page, width });
  });
}

test('waiting history links to the exact upstream crawl and survives reload', async ({ page }) => {
  await interceptScheduler(page);
  await interceptCrawl(page);
  await interceptAI(page);
  await page.goto('/#ai?run=waiting-crawl');
  await expect(page.getByText('This run is waiting for an execution slot. Its jobs are already reserved.')).toBeVisible();
  await page.reload();
  await page.getByRole('link', { name: 'Open linked crawl task' }).click();
  await expect(page).toHaveURL(/#crawl-tasks\?task=task-1/);
  await expect(page.getByRole('heading', { name: 'Task Details' })).toBeVisible();
});
