import { test as base } from '@playwright/test';

export function trackedRouteOwner(page) {
  const pending = new Set();
  return {
    async route(url, handler, options) {
      await page.route(url, (route, request) => {
        const flight = Promise.resolve().then(() => handler(route, request));
        pending.add(flight);
        return flight.finally(() => pending.delete(flight));
      }, options);
    },
    async remove() {
      // Keep handlers registered until their own fetch/fulfill work settles.
      // Removing first lets Playwright auto-continue other active routes.
      while (pending.size) await Promise.all([...pending]);
      await page.unrouteAll({ behavior: 'wait' });
    },
  };
}

export const test = base.extend({
  routes: async ({ page }, use) => {
    const routes = trackedRouteOwner(page);
    await use(routes);
    await routes.remove();
  },
});
