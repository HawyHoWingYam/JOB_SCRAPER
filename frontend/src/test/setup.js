import '@testing-library/jest-dom/vitest';

// JSDOM does not implement native top-layer/inert behavior. Shim lifecycle only;
// actual browser regressions prove background isolation and empty-dialog focus.
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
}

function createMemoryStorage() {
  const values = new Map();
  return {
    get length() {
      return values.size;
    },
    clear() {
      values.clear();
    },
    getItem(key) {
      return values.has(String(key)) ? values.get(String(key)) : null;
    },
    key(index) {
      return Array.from(values.keys())[index] ?? null;
    },
    removeItem(key) {
      values.delete(String(key));
    },
    setItem(key, value) {
      values.set(String(key), String(value));
    },
  };
}

// Node 26 exposes an experimental process-level webstorage global, while
// jsdom exposes a proxy-backed Storage object. Use one plain in-memory object
// for both access paths so tests can deterministically inject get/set/remove
// failures and still exercise the component's actual window ownership path.
Object.defineProperty(window, 'localStorage', {
  configurable: true,
  value: createMemoryStorage(),
});
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: window.localStorage,
});
