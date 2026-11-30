import { test, expect } from '@playwright/test';
import { access, writeFile } from 'node:fs/promises';
import { launchZoomContext } from './browserZoom.js';
import { runSettingsReadinessJourney } from './settingsReadinessJourney.js';
import { runAIControlJourney } from './scheduler/aiControlJourney.js';

for (const workflow of ['settings', 'ai']) for (const factor of [1, 2, 4]) {
  test(`actual operational zoom ${workflow} ${factor * 100}%`, async ({ browserName }, testInfo) => {
    test.skip(!process.env.OPERATIONAL_ZOOM_API, 'Requires owned operational zoom runner');
    expect(browserName).toBe('chromium');
    const owned = await launchZoomContext(testInfo.project.use.baseURL);
    const observations = [];
    let baseline, failure, zoomRoundTrip, commandReceipts;
    const verifyZoom = async () => {
      const receipt = await owned.receipt(), metrics = await owned.metrics();
      expect(receipt.zoom).toBeCloseTo(factor, 9);
      expect(receipt.settings).toMatchObject({ mode: 'automatic', scope: 'per-origin' });
      expect(metrics.innerWidth).toBe(1280 / factor);
      expect(metrics.innerHeight).toBe(900 / factor);
      expect(metrics.dpr).toBeCloseTo(baseline.dpr * factor, 9);
      expect(metrics.rootFont).toBe(baseline.rootFont);
      expect(metrics.rootInlineFont).toBe('');
      expect(metrics.visualScale).toBe(1);
      return { receipt, metrics };
    };
    try {
      // Establish per-origin zoom before loading the application. Reflow after
      // an earlier deep-link landing is not a new route-navigation request.
      const setupURL = new URL('/__operational_zoom_setup__', testInfo.project.use.baseURL).href;
      await owned.page.route(setupURL, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Owned zoom setup</title>' }));
      await owned.page.goto(setupURL);
      baseline = await owned.metrics();
      expect(baseline.innerWidth).toBe(1280); expect(baseline.innerHeight).toBe(900);
      await owned.setZoom(factor);
      await owned.page.unroute(setupURL);
      const journey = workflow === 'settings' ? runSettingsReadinessJourney : runAIControlJourney;
      const result = await journey({ page: owned.page, viewportSetup: false,
        afterOpen: verifyZoom,
        observe: async (stage, action) => {
          if (!zoomRoundTrip && ['Test AI Enrichment configuration', 'Run 48 filtered jobs'].includes(stage)) {
            const values = () => owned.page.locator('input, select, textarea').evaluateAll(elements =>
              elements.map(element => ({ id: element.id, value: element.value, checked: element.checked })));
            const before = await values();
            await owned.setZoom(factor === 1 ? 2 : 1);
            await owned.setZoom(factor);
            expect(await values()).toEqual(before);
            zoomRoundTrip = { alternateFactor: factor === 1 ? 2 : 1, restoredFactor: factor,
              preservedFields: before.length, passed: true };
          }
          const zoom = await verifyZoom();
          await action.scrollIntoViewIfNeeded();
          const focusTarget = await action.evaluate(element => element.tagName === 'LABEL')
            ? action.locator('input') : action;
          await focusTarget.focus();
          await expect(focusTarget).toBeFocused();
          const geometry = await action.evaluate(element => {
            const rect = element.getBoundingClientRect(), main = document.querySelector('main');
            const fragments = [...element.getClientRects()].filter(part => part.width > 0 && part.height > 0)
              .map(part => ({ x: part.x, y: part.y, right: part.right, bottom: part.bottom,
                width: part.width, height: part.height, hit: element.contains(document.elementFromPoint(
                  part.x + part.width / 2, part.y + part.height / 2)) }));
            return { tag: element.tagName, x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom,
              width: rect.width, height: rect.height, mainWidth: main.clientWidth, mainScroll: main.scrollWidth,
              fragments, boundingCenterHit: element.contains(document.elementFromPoint(
                rect.x + rect.width / 2, rect.y + rect.height / 2)) };
          });
          const screenshot = await owned.capture(testInfo.outputPath(`action-${observations.length}.png`));
          observations.push({ stage, ...zoom, geometry, screenshot });
          // Inline inspection links and checkbox labels have different target
          // contracts. Record their geometry without claiming a universal size.
          if (['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA'].includes(geometry.tag)) {
            expect(geometry.width, stage).toBeGreaterThanOrEqual(24);
            expect(geometry.height, stage).toBeGreaterThanOrEqual(24);
          }
          expect(geometry.x, stage).toBeGreaterThanOrEqual(-1);
          expect(geometry.y, stage).toBeGreaterThanOrEqual(-1);
          expect(geometry.right, stage).toBeLessThanOrEqual(zoom.metrics.innerWidth + 1);
          expect(geometry.bottom, stage).toBeLessThanOrEqual(zoom.metrics.innerHeight + 1);
          expect(geometry.fragments.length, stage).toBeGreaterThan(0);
          expect(geometry.fragments.every(fragment => fragment.hit), stage).toBe(true);
          expect(geometry.mainScroll, stage).toBeLessThanOrEqual(geometry.mainWidth + 1);
        },
        captureFinal: () => owned.capture(testInfo.outputPath('final-native.png')),
      });
      if (workflow === 'ai') {
        commandReceipts = result.requests.filter(request => request.method === 'POST' && !request.path.endsWith('/preview'));
        expect(commandReceipts.map(({ method, path }) => ({ method, path }))).toEqual([
          { method: 'POST', path: '/api/ai/runs' },
          { method: 'POST', path: '/api/ai/runs/created-ai/stop' },
          { method: 'POST', path: '/api/ai/runs/older-failed/retry-failed' },
        ]);
        expect(commandReceipts[0].body).toMatchObject({ limit: 50, all_pending_acknowledged: false,
          filters: { source_sites: ['jobsdb'], source_classification_ids: [], source_subclassification_ids: [] } });
      }
      await verifyZoom();
    } catch (error) { failure = error.stack; throw error; }
    finally {
      await owned.close();
      let profileRemoved = false;
      try { await access(owned.profile); } catch { profileRemoved = true; }
      await writeFile(testInfo.outputPath('operational-zoom-report.json'), JSON.stringify({ workflow, factor,
        project: testInfo.project.name, baseline, observations, zoomRoundTrip, commandReceipts, failure,
        profile: owned.profile, profileRemoved }, null, 2) + '\n');
      expect(profileRemoved).toBe(true);
    }
  });
}
