import { test, expect } from '@playwright/test';
import { access, writeFile } from 'node:fs/promises';
import { launchZoomContext } from './browserZoom.js';
import { runFreshNonAIJourney } from './freshNonAIJourney.js';

for (const factor of [1, 2, 4]) {
  test(`actual browser zoom fresh journey ${factor * 100}%`, async ({ browserName }, testInfo) => {
    expect(browserName).toBe('chromium');
    test.skip(!process.env.FRESH_NON_AI_API, 'Requires owned fresh database runner');
    const owned = await launchZoomContext(testInfo.project.use.baseURL);
    const { page } = owned;
    const observations = [];
    let baseline, initialReceipt, failure;
    const inspectZoom = async () => {
      const receipt = await owned.receipt(), metrics = await owned.metrics();
      expect(receipt.zoom).toBeCloseTo(factor, 9);
      expect(receipt.settings).toMatchObject({ mode: 'automatic', scope: 'per-origin' });
      expect(metrics.innerWidth).toBeCloseTo(1280 / factor, 0);
      expect(metrics.innerHeight).toBeCloseTo(900 / factor, 0);
      expect(metrics.dpr).toBeCloseTo(baseline.dpr * factor, 9);
      expect(metrics.rootFont).toBe(baseline.rootFont);
      expect(metrics.rootInlineFont).toBe('');
      expect(metrics.visualScale).toBe(1);
      return { receipt, metrics };
    };
    try {
      await runFreshNonAIJourney({ page, testInfo, viewportSetup: false,
        captureFinal: () => owned.capture(testInfo.outputPath('fresh-non-ai.png')),
        afterOpen: async () => {
          baseline = await owned.metrics();
          expect(baseline.innerWidth).toBe(1280); expect(baseline.innerHeight).toBe(900);
          initialReceipt = await owned.setZoom(factor);
          await inspectZoom();
        },
        observe: async (stage, action) => {
          const zoom = await inspectZoom();
          await action.scrollIntoViewIfNeeded();
          const geometry = await action.evaluate(element => {
            const rect = element.getBoundingClientRect();
            const main = document.querySelector('main');
            return { x: rect.x, y: rect.y, width: rect.width, height: rect.height,
              right: rect.right, bottom: rect.bottom, viewportWidth: innerWidth,
              viewportHeight: innerHeight, hit: element.contains(document.elementFromPoint(
                rect.x + rect.width / 2, rect.y + rect.height / 2)),
              mainWidth: main.clientWidth, mainScroll: main.scrollWidth };
          });
          let screenshot;
          if (['create-job', 'detail-edit', 'save-job', 'detail-close', 'reload-export'].includes(stage)) {
            screenshot = await owned.capture(testInfo.outputPath(`${stage}.png`));
          }
          observations.push({ stage, ...zoom, geometry, screenshot });
          expect(geometry.width, stage).toBeGreaterThanOrEqual(24);
          expect(geometry.height, stage).toBeGreaterThanOrEqual(24);
          expect(geometry.x, stage).toBeGreaterThanOrEqual(-1);
          expect(geometry.right, stage).toBeLessThanOrEqual(geometry.viewportWidth + 1);
          expect(geometry.y, stage).toBeGreaterThanOrEqual(-1);
          expect(geometry.bottom, stage).toBeLessThanOrEqual(geometry.viewportHeight + 1);
          expect(geometry.hit, stage).toBe(true);
          expect(geometry.mainScroll, stage).toBeLessThanOrEqual(geometry.mainWidth + 1);
        },
      });
    } catch (error) { failure = error.stack; throw error; }
    finally {
      await owned.close();
      let profileRemoved = false;
      try { await access(owned.profile); } catch { profileRemoved = true; }
      expect(profileRemoved).toBe(true);
      const report = { factor, project: testInfo.project.name, profile: owned.profile, profileRemoved,
        baseline, initialReceipt, observations, failure };
      await writeFile(testInfo.outputPath('actual-zoom-report.json'), JSON.stringify(report, null, 2) + '\n');
    }
  });
}
