import { expect } from '@playwright/test';
import path from 'node:path';

export async function installClipboard(page, context, kind = 'success', scale = 1) {
  const cdp = await context.newCDPSession(page);
  const { arguments: args } = await cdp.send('Browser.getBrowserCommandLine');
  const browser = { binary: path.basename(args[0]), headless: args.some(value => value.startsWith('--headless')),
    version: await cdp.send('Browser.getVersion') };
  await cdp.detach(); expect(browser.binary).toBe('chrome-headless-shell'); expect(browser.headless).toBe(true);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(({ kind, scale }) => {
    document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${16 * scale}px`; }, { once: true });
    const native = navigator.clipboard, write = native.writeText.bind(native), read = native.readText.bind(native);
    const fault = { kind, calls: [], flights: [], settled: 0, read };
    const writeText = async value => {
      fault.calls.push(value);
      try {
        if (fault.kind === 'reject') throw Error('Controlled private denial');
        if (fault.kind === 'hold') await new Promise((resolve, reject) => { fault.flights.push({ resolve, reject }); });
        await write(value);
      } finally { fault.settled += 1; }
    };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, get() {
      if (fault.kind === 'getter') throw Error('Controlled private getter');
      if (fault.kind === 'missing') return undefined;
      if (fault.kind === 'method') return {};
      if (fault.kind === 'noncallable') return { writeText: 1 };
      if (fault.kind === 'method getter') return { get writeText() { throw Error('Controlled private method getter'); } };
      return { writeText };
    } });
    window.__diagnosticCopy = fault;
  }, { kind, scale });
  return browser;
}

export const fault = (page, kind) => page.evaluate(value => { window.__diagnosticCopy.kind = value; }, kind);
export const settle = (page, index, outcome) => page.evaluate(({ index, outcome }) => {
  const flight = window.__diagnosticCopy.flights[index];
  if (outcome === 'resolve') flight.resolve(); else flight.reject(Error('Controlled deferred clipboard denial'));
}, { index, outcome });
export const releaseAll = page => page.evaluate(() => {
  for (const flight of window.__diagnosticCopy.flights) flight.reject(Error('Owned gate cleanup'));
});
