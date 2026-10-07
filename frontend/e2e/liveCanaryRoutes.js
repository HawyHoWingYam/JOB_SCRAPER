// Deliver the actual canary response at the original browser URL. Changing a
// request's URL with route.continue can make tracing reload a POST response as
// GET when Chromium reports an empty body. Keep method/body/headers and bytes.
export async function forwardCanaryApi(page, target) {
  await page.route(/^https?:\/\/[^/]+\/api\//, async route => {
    const original = new URL(route.request().url());
    const response = await route.fetch({
      url: `${target}${original.pathname}${original.search}`,
      maxRetries: 0,
    });
    await route.fulfill({ response });
  });
}
