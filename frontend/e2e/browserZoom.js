import { chromium } from '@playwright/test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function launchZoomContext(baseURL, { width = 1280, height = 900 } = {}) {
  const origin = new URL(baseURL).origin;
  if (new URL(origin).hostname !== '127.0.0.1') throw new Error('Zoom verification requires owned loopback origin');
  const extension = fileURLToPath(new URL('./fixtures/browserZoomExtension', import.meta.url));
  const profile = await mkdtemp(join(tmpdir(), 'job-scraper-browser-zoom-'));
  let context;
  try {
    context = await chromium.launchPersistentContext(profile, { channel: 'chromium', headless: true,
      viewport: null, baseURL, args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
        `--window-size=${width},${height}`] });
    const page = context.pages()[0] || await context.newPage();
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const client = await context.newCDPSession(page);
    const { windowId } = await client.send('Browser.getWindowForTarget');
    const frame = await page.evaluate(() => ({ width: outerWidth - innerWidth, height: outerHeight - innerHeight }));
    await client.send('Browser.setWindowBounds', { windowId, bounds: { width: width + frame.width,
      height: height + frame.height, windowState: 'normal' } });
    await page.waitForFunction(({ width, height }) => Math.abs(innerWidth - width) <= 1
      && Math.abs(innerHeight - height) <= 1, { width, height });
    await client.detach();
    const nativeDpr = await page.evaluate(() => devicePixelRatio);
    const metrics = () => page.evaluate(() => ({ innerWidth, innerHeight, outerWidth, outerHeight,
      dpr: devicePixelRatio, visualScale: visualViewport.scale,
      rootFont: getComputedStyle(document.documentElement).fontSize,
      rootInlineFont: document.documentElement.style.fontSize }));
    const tabOperation = (factor = null) => worker.evaluate(async ({ origin, factor }) => {
      const tabs = await globalThis.chrome.tabs.query({});
      const matches = tabs.filter(tab => tab.url?.startsWith(`${origin}/`));
      if (matches.length !== 1) throw new Error('Expected one owned app tab');
      const id = matches[0].id;
      if (factor !== null) {
        await globalThis.chrome.tabs.setZoomSettings(id, { mode: 'automatic', scope: 'per-origin' });
        await globalThis.chrome.tabs.setZoom(id, factor);
      }
      return { tabId: id, zoom: await globalThis.chrome.tabs.getZoom(id),
        settings: await globalThis.chrome.tabs.getZoomSettings(id) };
    }, { origin, factor });
    return { context, page, profile, metrics,
      receipt: () => tabOperation(),
      async capture(path) {
        const client = await context.newCDPSession(page);
        let result;
        try {
          result = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
        } finally { await client.detach(); }
        const png = Buffer.from(result.data, 'base64');
        const size = { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
        if (size.width !== Math.round(width * nativeDpr) || size.height !== Math.round(height * nativeDpr)) {
          throw new Error('Native screenshot does not cover the owned window viewport');
        }
        await writeFile(path, png);
        return size;
      },
      async setZoom(factor) {
        if (![1, 2, 4].includes(factor)) throw new Error('Unsupported verification zoom factor');
        const receipt = await tabOperation(factor);
        await page.waitForFunction(({ width, height, factor }) => Math.abs(innerWidth - width / factor) <= 1
          && Math.abs(innerHeight - height / factor) <= 1, { width, height, factor });
        return { ...receipt, metrics: await metrics() };
      },
      async close() { try { await context.close(); } finally { await rm(profile, { recursive: true, force: true }); } },
    };
  } catch (error) {
    try { await context?.close(); } finally { await rm(profile, { recursive: true, force: true }); }
    throw error;
  }
}
