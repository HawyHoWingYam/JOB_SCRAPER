import { test } from '@playwright/test';
import { runFreshNonAIJourney } from './freshNonAIJourney.js';

for (const width of [1366, 760, 320]) for (const scale of [100, 200]) {
  test(`fresh non-AI journey at ${width}px ${scale}%`, async ({ page }, testInfo) => {
    test.skip(!process.env.FRESH_NON_AI_API, 'Requires the owned fresh database runner');
    await runFreshNonAIJourney({ page, testInfo, width, scale });
  });
}
