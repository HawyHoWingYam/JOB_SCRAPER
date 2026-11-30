import { expect } from '@playwright/test';
import { interceptScheduler } from './fixtures';
import { interceptAI } from './aiFixtures';

export async function runAIControlJourney({ page, width = 1280, viewportSetup = true,
  afterOpen = async () => {}, observe = async () => {}, captureFinal }) {
    if (viewportSetup) await page.setViewportSize({ width, height: 900 });
    await interceptScheduler(page);
    const requests = await interceptAI(page);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    await page.goto('/#ai');
    await afterOpen();
    await observe('Origin JobsDB', page.locator('label').filter({ has: page.getByLabel('jobsdb', { exact: true }) }));
    await page.getByLabel('jobsdb', { exact: true }).check();
    await expect(page.getByRole('button', { name: 'Run 48 filtered jobs' })).toBeEnabled();
    await expect(page.getByText(/Selected 50 within the limit of 50/)).toBeVisible();
    await observe("Run 48 filtered jobs", page.getByRole('button', { name: 'Run 48 filtered jobs' }));
    await page.getByRole('button', { name: 'Run 48 filtered jobs' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Filtered run submitted' })).toContainText('submitted for 3 jobs; 1 excluded');
    await observe("Inspect submitted run created-ai", page.getByRole('link', { name: 'Inspect submitted run created-ai' }));
    await page.getByRole('link', { name: 'Inspect submitted run created-ai' }).click();
    await expect(page.getByRole('heading', { name: 'Run details: created-ai' })).toBeFocused();
    await observe("Stop this run", page.getByRole('button', { name: 'Stop this run', exact: true }));
    await page.getByRole('button', { name: 'Stop this run', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Stop requested' })).toContainText('Stop requested for created-ai');
    await observe("older-failed", page.getByRole('link', { name: 'older-failed', exact: true }));
    await page.getByRole('link', { name: 'older-failed', exact: true }).click();
    await expect(page.getByText('Provider timed out', { exact: true })).toBeVisible();
    await observe("Retry this run’s failed jobs (2)", page.getByRole('button', { name: 'Retry this run’s failed jobs (2)' }));
    await page.getByRole('button', { name: 'Retry this run’s failed jobs (2)' }).click();
    await expect(page.getByRole('link', { name: 'Inspect submitted run retry-ai' })).toBeVisible();
    expect(requests.filter(request => request.path.endsWith('/retry-failed'))).toEqual([expect.objectContaining({ path: '/api/ai/runs/older-failed/retry-failed', method: 'POST' })]);
    expect(requests.filter(request => request.path === '/api/ai/runs' && request.method === 'POST')).toHaveLength(1);
    expect(errors).toEqual([]);
    await page.locator('.app-main').evaluate(element => { element.scrollTop = 0; });
    if (captureFinal) await captureFinal();
    else await page.screenshot({ path: `/tmp/job-scraper-ai-${width}.png`, fullPage: true });
    return { requests };
}
