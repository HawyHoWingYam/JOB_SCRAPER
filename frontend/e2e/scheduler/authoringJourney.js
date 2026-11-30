import { expect } from '@playwright/test';
import { interceptScheduler } from './fixtures';

const evidence = process.env.SCHEDULER_WORKFLOW_EVIDENCE_DIR || '/tmp/job-scraper-scheduler-evidence';

export async function runSchedulerEditJourney({ page, size = { width: 1280, height: 900 },
  afterOpen = async () => {}, observe = async () => {}, capture }) {
  const picture = name => capture ? capture(name) : page.screenshot({ path: `${evidence}/${name}`, fullPage: true });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const requests = await interceptScheduler(page);
  await page.goto('/#scheduler');
  await afterOpen();
  await expect(page.getByRole('heading', { name: 'Morning listings' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await picture(`after-board-${size.width}.png`);
  await observe('edit action', page.getByRole('button', { name: 'Edit', exact: true }));
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Morning listings');
  await expect(page).toHaveURL(/step=execution/);
  await expect(page.getByLabel('Initial state')).toHaveCount(0);
  await observe('edit field', page.getByLabel('Name', { exact: true }));
  await page.getByLabel('Name', { exact: true }).fill('Evening listings');
  await page.reload();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Evening listings');
  await observe('edit action', page.getByRole('button', { name: 'Continue', exact: true }));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Save reviewed Automation' })).toBeEnabled();
  await observe('edit action', page.getByRole('button', { name: 'Edit configuration' }));
  await page.getByRole('button', { name: 'Edit configuration' }).click();
  await observe('edit field', page.getByLabel('Run Page Cap', { exact: true }));
  await page.getByLabel('Run Page Cap', { exact: true }).fill('30');
  await observe('edit action', page.getByRole('button', { name: 'Continue', exact: true }));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Save reviewed Automation' })).toBeEnabled();
  await picture(`after-review-${size.width}.png`);
  await observe('edit action', page.getByRole('button', { name: 'Save reviewed Automation' }));
  await page.getByRole('button', { name: 'Save reviewed Automation' }).click();
  await expect(page.getByText(/Paused — no scheduled runs/)).toBeVisible();
  expect(requests.filter(r => r.method === 'PUT')[0].body.configuration).toMatchObject({ name: 'Evening listings', listing_settings: { run_page_cap: 30 } });
  expect(requests.filter(r => r.method === 'PUT')[0].body).not.toHaveProperty('initial_state');
  await observe('edit action', page.getByRole('button', { name: 'Back to board', exact: true }));
  await page.getByRole('button', { name: 'Back to board', exact: true }).click();
  await expect(page).toHaveURL(/#scheduler\?source=jobsdb$/);
  expect(errors).toEqual([]);
  return { requests };
}

export async function runSchedulerGuidedJourney({ page,
  afterOpen = async () => {}, observe = async () => {}, capture }) {
  const picture = name => capture ? capture(name) : page.screenshot({ path: `${evidence}/${name}`, fullPage: true });
  const requests = await interceptScheduler(page);
  await page.goto('/#scheduler');
  await afterOpen();
  await observe('guided action', page.getByRole('button', { name: 'New Automation', exact: true }));
  await page.getByRole('button', { name: 'New Automation', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'New Automation', exact: true })).toBeVisible();
  await picture(`after-wizard-1280.png`);
  await observe('guided action', page.getByRole('button', { name: 'Discover listings', exact: false }));
  await page.getByRole('button', { name: 'Discover listings', exact: false }).click();
  await observe('guided action', page.getByRole('button', { name: 'Continue', exact: true }));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await observe('guided action', page.getByRole('button', { name: 'All major categories', exact: true }));
  await page.getByRole('button', { name: 'All major categories', exact: true }).click();
  await observe('guided action', page.getByRole('button', { name: 'Continue', exact: true }));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await observe('guided field', page.getByLabel('Name', { exact: true }));
  await page.getByLabel('Name', { exact: true }).fill('New schedule');
  await observe('guided action', page.getByRole('button', { name: 'Continue', exact: true }));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await observe('guided action', page.getByRole('button', { name: 'Save reviewed Automation' }));
  await page.getByRole('button', { name: 'Save reviewed Automation' }).click();
  await expect(page.getByText(/Paused — no scheduled runs/)).toBeVisible();
  await observe('guided action', page.getByRole('button', { name: 'Back to board', exact: true }));
  await page.getByRole('button', { name: 'Back to board', exact: true }).click();
  await observe('guided action', page.getByRole('button', { name: 'One-off Run', exact: true }));
  await page.getByRole('button', { name: 'One-off Run', exact: true }).click();
  await observe('guided action', page.getByRole('button', { name: /Discover listings now/ }));
  await page.getByRole('button', { name: /Discover listings now/ }).click();
  await observe('guided action', page.getByRole('button', { name: 'Continue', exact: true }));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await observe('guided action', page.getByRole('button', { name: 'All major categories', exact: true }));
  await page.getByRole('button', { name: 'All major categories', exact: true }).click();
  await observe('guided action', page.getByRole('button', { name: 'Continue', exact: true }));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await observe('guided action', page.getByRole('button', { name: 'Continue', exact: true }));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await observe('guided action', page.getByRole('button', { name: 'Confirm and start' }));
  await page.getByRole('button', { name: 'Confirm and start' }).click();
  await expect(page.getByRole('heading', { name: 'Run request accepted.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'View task' })).toHaveAttribute('href', '#crawl-tasks?task=created-task');
  expect(requests.filter(r => /\/dispatch$/.test(r.path))).toHaveLength(1);
  await expect(page.getByRole('button', { name: 'Confirm and start' })).toHaveCount(0);
  return { requests };
}

export async function runSchedulerSavedJourney({ page,
  afterOpen = async () => {}, observe = async () => {} }) {
  const requests = await interceptScheduler(page);
  await page.goto('/#scheduler');
  await afterOpen();
  await observe('saved configuration action', page.getByRole('button', { name: 'Run now', exact: true }));
  await page.getByRole('button', { name: 'Run now', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Confirm and start' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Run saved configuration', exact: true })).toHaveCount(0);
  await observe('saved configuration action', page.getByRole('button', { name: 'Run with changes' }));
  await page.getByRole('button', { name: 'Run with changes' }).click();
  await expect(page).toHaveURL(/scheduler\/one-off\/new/);
  expect(requests.some(r => r.method === 'PUT')).toBe(false);
  await page.goto('/#scheduler?source=offertoday');
  await observe('saved configuration action', page.getByRole('button', { name: 'One-off Run', exact: true }));
  await page.getByRole('button', { name: 'One-off Run', exact: true }).click();
  await expect(page.getByLabel('Source', { exact: true })).toHaveValue('offertoday');
  await observe('saved configuration action', page.getByRole('button', { name: /Back to board/ }));
  await page.getByRole('button', { name: /Back to board/ }).click();
  await expect(page).toHaveURL(/#scheduler\?source=offertoday$/);
  return { requests };
}

export async function runSchedulerHistoryJourney({ page,
  afterOpen = async () => {}, observe = async () => {} }) {
  const requests = await interceptScheduler(page);
  await page.goto('/#scheduler');
  await afterOpen();
  await expect(page.getByRole('heading', { name: 'Morning listings' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await observe('history action', page.getByRole('button', { name: 'Edit', exact: true }));
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByLabel('Name', { exact: true })).toBeEnabled();
  const taskStep = page.getByRole('button', { name: '1 Choose task' });
  await observe('keyboard choose task', taskStep);
  await taskStep.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Choose task' })).toBeFocused();
  await expect(page).toHaveURL(/step=intent$/);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.goBack();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Morning listings');
  return { requests };
}
