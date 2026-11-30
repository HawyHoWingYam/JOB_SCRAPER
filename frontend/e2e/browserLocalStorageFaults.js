// Fault only an ephemeral browser context; raw reads bypass the controlled fault.
export async function installLocalStorageFaults(page, { key, raw, fault = '', seedKey }) {
  await page.addInitScript(({ key, raw, fault, seedKey }) => {
    const storage = window.localStorage;
    const original = Object.fromEntries(['getItem', 'setItem', 'removeItem'].map(method => [method, Storage.prototype[method]]));
    if (!sessionStorage.getItem(seedKey)) {
      sessionStorage.setItem(seedKey, 'true');
      if (raw !== null) original.setItem.call(storage, key, raw);
    }
    window.__jobBrowserStorageFault = { key, fault };
    window.__jobBrowserStorageRaw = itemKey => original.getItem.call(storage, itemKey);
    window.__jobBrowserStorageReplace = (itemKey, value) => original.setItem.call(storage, itemKey, value);
    Object.defineProperty(window, 'localStorage', { configurable: true, get() {
      if (window.__jobBrowserStorageFault.fault === 'window') throw new Error('Private controlled storage getter failure');
      return storage;
    } });
    for (const method of Object.keys(original)) Storage.prototype[method] = function (itemKey, ...args) {
      const selected = window.__jobBrowserStorageFault;
      if (this === storage && itemKey === selected.key && selected.fault === method) throw new Error('Private controlled storage failure');
      return original[method].call(this, itemKey, ...args);
    };
  }, { key, raw, fault, seedKey });
}

export const readRawLocalStorage = (page, key) => page.evaluate(key => window.__jobBrowserStorageRaw(key), key);
export const replaceRawLocalStorage = (page, key, raw) => page.evaluate(({ key, raw }) => window.__jobBrowserStorageReplace(key, raw), { key, raw });
export const setLocalStorageFault = (page, fault) => page.evaluate(fault => { window.__jobBrowserStorageFault.fault = fault; }, fault);
