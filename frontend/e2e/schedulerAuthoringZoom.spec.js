import { test, expect } from '@playwright/test';
import { access, writeFile } from 'node:fs/promises';
import { launchZoomContext } from './browserZoom.js';
import { runSchedulerEditJourney, runSchedulerGuidedJourney, runSchedulerSavedJourney,
  runSchedulerHistoryJourney } from './scheduler/authoringJourney.js';

const automationId = '00000000-0000-0000-0000-000000002711';
const automationPath = '/api/automations/' + automationId;
const reviewPath = '/api/automations/reviews';
const controlledCommands = {
  runSchedulerEditJourney: [['POST', reviewPath], ['POST', reviewPath], ['PUT', '/api/automations/automation-1']],
  runSchedulerGuidedJourney: [['POST', reviewPath], ['POST', '/api/automations'],
    ['POST', '/api/dispatch-plans'], ['POST', '/api/dispatch-plans/plan-1/dispatch']],
  runSchedulerSavedJourney: [['POST', '/api/dispatch-plans'], ['POST', '/api/dispatch-plans']],
  runSchedulerHistoryJourney: [],
};

for (const workflow of ['controlled', 'real-save']) for (const factor of [1, 2, 4]) {
  test(`actual Scheduler zoom ${workflow} ${factor * 100}%`, async ({ browserName }, info) => {
    test.skip(!process.env.SCHEDULER_ZOOM_API, 'Requires owned Scheduler zoom runner');
    expect(browserName).toBe('chromium');
    const owned = await launchZoomContext(info.project.use.baseURL);
    const page = owned.page, observations = [], requests = [], journeys = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let baseline, roundTrip, before, after, changedTables, failure;
    const zoom = async () => {
      const receipt = await owned.receipt(), metrics = await owned.metrics();
      expect(receipt.zoom).toBeCloseTo(factor, 9);
      expect(receipt.settings).toMatchObject({ mode: 'automatic', scope: 'per-origin' });
      expect(metrics.innerWidth).toBe(1280 / factor); expect(metrics.innerHeight).toBe(900 / factor);
      expect(metrics.dpr).toBeCloseTo(baseline.dpr * factor, 9);
      expect(metrics.rootFont).toBe(baseline.rootFont); expect(metrics.rootInlineFont).toBe('');
      expect(metrics.visualScale).toBe(1);
      return { receipt, metrics };
    };
    const observe = async (stage, action) => {
      await expect(action).toBeEnabled();
      const name = await action.evaluate(element => element.getAttribute('aria-label')
        || element.labels?.[0]?.textContent?.trim() || element.textContent?.trim());
      if (!roundTrip && name === 'Continue' && await page.getByLabel('Name', { exact: true }).count()) {
        const values = () => page.locator('input, select, textarea').evaluateAll(elements =>
          elements.map(element => ({ id: element.id, value: element.value, checked: element.checked })));
        const prior = await values();
        await owned.setZoom(factor === 1 ? 2 : 1); await owned.setZoom(factor);
        expect(await values()).toEqual(prior);
        roundTrip = { passed: true, preservedFields: prior.length, restoredFactor: factor };
      }
      const current = await zoom();
      await action.scrollIntoViewIfNeeded(); await action.focus(); await expect(action).toBeFocused();
      const geometry = await action.evaluate(element => {
        const rect = element.getBoundingClientRect(), main = document.querySelector('main');
        return { tag: element.tagName, x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom,
          width: rect.width, height: rect.height, mainWidth: main.clientWidth, mainScroll: main.scrollWidth,
          fragments: [...element.getClientRects()].filter(r => r.width > 0 && r.height > 0).map(r =>
            ({ x: r.x, y: r.y, width: r.width, height: r.height,
              hit: element.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) })) };
      });
      const screenshot = await owned.capture(info.outputPath(`action-${observations.length}.png`));
      observations.push({ stage, name, ...current, geometry, screenshot });
      if (['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA'].includes(geometry.tag)) {
        expect(geometry.width, name).toBeGreaterThanOrEqual(24);
        expect(geometry.height, name).toBeGreaterThanOrEqual(24);
      }
      expect(geometry.x, name).toBeGreaterThanOrEqual(-1); expect(geometry.y, name).toBeGreaterThanOrEqual(-1);
      expect(geometry.right, name).toBeLessThanOrEqual(current.metrics.innerWidth + 1);
      expect(geometry.bottom, name).toBeLessThanOrEqual(current.metrics.innerHeight + 1);
      expect(geometry.fragments.length, name).toBeGreaterThan(0);
      expect(geometry.fragments.every(fragment => fragment.hit), name).toBe(true);
      expect(geometry.mainScroll, name).toBeLessThanOrEqual(geometry.mainWidth + 1);
    };
    try {
      const setupURL = new URL('/__scheduler_zoom_setup__', info.project.use.baseURL).href;
      await page.route(setupURL, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Owned zoom setup</title>' }));
      await page.goto(setupURL); baseline = await owned.metrics();
      expect(baseline.innerWidth).toBe(1280); expect(baseline.innerHeight).toBe(900);
      await owned.setZoom(factor); await page.unroute(setupURL);
      if (workflow === 'controlled') {
        for (const journey of [runSchedulerEditJourney, runSchedulerGuidedJourney,
          runSchedulerSavedJourney, runSchedulerHistoryJourney]) {
          const result = await journey({ page, afterOpen: zoom, observe,
            capture: name => owned.capture(info.outputPath(journey.name + '-' + name)) });
          const commands = result.requests.filter(request => request.method !== 'GET');
          expect(commands.map(request => [request.method, request.path])).toEqual(controlledCommands[journey.name]);
          journeys.push({ name: journey.name, commands });
          const save = commands.find(request => ['PUT', 'POST'].includes(request.method)
            && ['/api/automations', '/api/automations/automation-1'].includes(request.path));
          if (save) expect(save.body.review_fingerprint).toBe(JSON.stringify(save.body.configuration));
          if (journey === runSchedulerGuidedJourney) {
            await expect(page.getByRole('heading', { name: 'Run request accepted.' })).toBeFocused();
            const dispatch = commands.filter(request => /\/dispatch$/.test(request.path));
            expect(dispatch).toHaveLength(1);
            const plan = commands.find(request => request.path === '/api/dispatch-plans');
            expect(plan.body).toMatchObject({ scope: { source_site: 'jobsdb', mode: 'all' } });
            expect(dispatch[0].body).toMatchObject({ confirmation_token: 'token-1', expected_plan_fingerprint: 'fingerprint-1' });
            await observe('accepted Task handoff', page.getByRole('link', { name: 'View task' }));
          }
        }
      } else {
        const state = async () => {
          const response = await page.request.get(process.env.SCHEDULER_ZOOM_API + '/api/test/wizard-diagnostics-state');
          expect(response.ok()).toBe(true); return response.json();
        };
        before = await state();
        await page.route(url => url.pathname.startsWith('/api/'), async route => {
          const request = route.request(), path = new URL(request.url()).pathname, method = request.method();
          expect(method === 'GET' || (method === 'POST' && path === reviewPath)
            || (method === 'PUT' && path === automationPath)).toBe(true);
          const response = await route.fetch({ maxRetries: 0 }), result = await response.json();
          requests.push({ path, method, body: request.postDataJSON(), status: response.status(), result });
          expect(response.status()).toBe(200); await route.fulfill({ response });
        });
        await page.goto('/#scheduler'); await zoom();
        await expect(page.getByRole('heading', { name: 'Wizard saved schedule 中文', exact: true })).toBeVisible();
        const act = async (name, value) => {
          const action = value === undefined ? page.getByRole('button', { name, exact: true })
            : page.getByLabel(name, { exact: true });
          await observe('real Automation ' + name, action);
          if (value === undefined) await action.click(); else await action.fill(value);
        };
        await act('Edit'); await act('Name', 'Zoom retained schedule 中文'); await act('Run Page Cap', '37');
        await page.reload(); await zoom();
        await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Zoom retained schedule 中文');
        await expect(page.getByLabel('Run Page Cap', { exact: true })).toHaveValue('37');
        await act('Continue'); await act('Edit configuration'); await act('Run Page Cap', '38');
        await act('Continue'); await act('Save reviewed Automation');
        await expect(page.getByRole('heading', { name: 'Automation saved.', exact: true })).toBeFocused();
        await expect(page.getByText(/Paused — no scheduled runs/)).toBeVisible();
        await act('Back to board');
        await expect(page.getByRole('heading', { name: 'Zoom retained schedule 中文', exact: true })).toBeVisible();
        await page.reload(); await zoom();
        await expect(page.getByRole('heading', { name: 'Zoom retained schedule 中文', exact: true })).toBeVisible();
        after = await state();
        changedTables = Object.keys(before.snapshot).filter(table => before.snapshot[table].sha256 !== after.snapshot[table].sha256);
        expect(changedTables).toEqual(['scrape_schedules']); expect(after.scheduler_uninitialized).toBe(true);
        expect(after.automation).toMatchObject({ name: 'Zoom retained schedule 中文', lifecycle: 'paused', page_cap: 38 });
        const reviews = requests.filter(request => request.path === reviewPath), saves = requests.filter(request => request.method === 'PUT');
        expect(reviews).toHaveLength(2); expect(saves).toHaveLength(1);
        expect(saves[0].body.configuration).toEqual(reviews[1].body.configuration);
        expect(saves[0].body.review_fingerprint).toBe(reviews[1].result.input_fingerprint);
        expect(saves[0].body).not.toHaveProperty('initial_state');
        const saved = requests.filter(request => request.path === automationPath && request.method === 'GET').at(-1);
        expect(saved.result.snapshot.configuration).toEqual(saves[0].body.configuration);
        expect(before.plans).toEqual(after.plans);
      }
      expect(roundTrip?.passed).toBe(true); expect(errors).toEqual([]);
      await zoom(); await owned.capture(info.outputPath('final-native.png'));
    } catch (error) { failure = error.stack; throw error; }
    finally {
      await owned.close();
      let profileRemoved = false;
      try { await access(owned.profile); } catch { profileRemoved = true; }
      await writeFile(info.outputPath('scheduler-zoom-report.json'), JSON.stringify({ workflow, factor,
        project: info.project.name, baseline, observations, roundTrip, before, after, changedTables,
        requests, journeys, errors, failure, profile: owned.profile, profileRemoved }, null, 2) + '\n');
      expect(profileRemoved).toBe(true);
    }
  });
}
