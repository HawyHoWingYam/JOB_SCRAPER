# Direct keyboard access to main content

## 1. Scope and trigger

App owns one skip link before repeated Sidebar navigation and one stable main
landmark across lazy views. Use this contract when changing shell focus, Sidebar
placement or URL-fragment routing. Main previously required ten Tab presses to
reach the first Browser control on desktop/narrow layouts.
Accepted cross-view content landing resets only main scroll after lazy content
commits; it does not assign focus. See [navigation-content-landing](./navigation-content-landing.md).

## 2. Interface

```jsx
<a href="#main-content" className="app-skip-link" onClick={skipWithinView}>
  Skip to main content
</a>
<main ref={mainRef} id="main-content" tabIndex={-1} className="app-main">
  {/* Existing view and Suspense content */}
</main>
```

The App link/main ref are unconditional. Native anchor keyboard activation invokes
the same click handler; there is no document shortcut or guessed child selector.

## 3. Contracts

- The link is the first sequential focus target; CSS reveals it when focused.
  Do not use hidden/display-none/inert/tabindex=-1 to conceal the link.
- Prevent the anchor's default fragment update: App owns fragments as routes.
  Focus the existing main with preventScroll and set main.scrollTop=0. Do not
  call navigation, history/hash APIs, draft guards or a data operation.
- Sidebar reveal must update only its scrollLeft/scrollTop. Actual Chromium
  scrollIntoView changed the next Tab starting point and skipped this first link
  despite leaving activeElement unchanged; see primary-navigation.md.
- Main remains the target while content is loading, empty, failed or replaced.
  Its tabindex=-1 permits intentional focus without inserting an extra ordinary
  Tab stop. The next Tab reaches main's first enabled control when available.
- Main focus is explicit operator intent. Do not add page-wide route autofocus
  that competes with owner-specific form/section/dialog focus.
- Keep accepted route/history, applied criteria/mode, unapplied search/form values,
  registered dirty guards and unconfirmed save commands intact. Real navigation
  afterwards still consults guards; skipping within the view does not.
- Fixed focus-visible link uses bounded width, wrapping and existing palette.
  It appears above Sidebar, with an unobscured outline; main's outline is inset
  within its scroll viewport. Transition is none; forced colors retain native
  adjustment. Verify 320px and 200% text without assuming CSS placement proves it.
- Native modal top-layer/background inertness excludes this outer link. Never
  bypass the active dialog by focusing main or inventing a global skip shortcut.

## 4. Validation matrix

| Action or state | Required result |
| --- | --- |
| First Tab on a loaded page | Visible named link, before nine Sidebar buttons |
| Enter on link | Main focused; URL/history and requests unchanged |
| Main scrolled down | Main scrollTop resets to0 without a view change |
| Dirty unsent Manual form | Values/guard retained; skip raises no confirmation |
| Subsequent real navigation refused | Exact draft and accepted route remain |
| Lazy view pending or reads unavailable | Stable main remains reachable |
| Sidebar route replacement | Same link targets the current main |
| Modal open | Link cannot take focus out of dialog |
| Narrow/enlarged/forced colors | Link, text and focus outline remain visible |

## 5. Cases

Good: keyboard Tab/Enter focuses existing main and Tab proceeds into content.
Base: main is focused during Suspense and remains after Dashboard settles.
Bad: navigating to #main-content through App's router, thereby replacing the
active view or raising an unrelated unsent-draft discard prompt.

## 6. Required tests

- App.test.jsx uses actual Sidebar/Manual input for first entry, ordinary Tab
  continuation, route/history/request stability, scroll reset, dirty guard and
  stable current main after a route change.
- keyboardMainContent.spec.js verifies actual guarded PG/API Browser route/draft,
  nineteen-table read snapshots, native modal exclusion, unsent Manual lookup/
  optional-field preservation and a subsequent real refused discard prompt.
- Its controlled loading case holds the real lazy Dashboard module, makes page
  reads explicitly unavailable, verifies focus after settling and repeats entry
  across all nine Sidebar views. This is shell coverage, not successful backend
  workflow coverage for those controlled pages.
- That loading gate matches development `/src/components/Dashboard.jsx` and
  compiled `/assets/Dashboard-*.js` requests. A production build can split this
  view into multiple chunks; all matching requests await one shared promise.
  Assert an actual interception before testing the loading main, then release
  the same gate after focus entry and in cleanup. Matching only the JSX URL
  never holds the production module; assigning one resolver per chunk can leave
  earlier imports permanently pending. Both dev/build consumers must pass.
- Verify actual bounds/hit-testing/outline at1366/760/320, default and200% text,
  forced colors/reduced motion. Measure the link's actual computed text and outline
  contrast; do not report blanket page contrast or WCAG/screen-reader conformance.
- Reuse contrastColors.js for opaque sRGB ratios; composite rgba outlines over
  their adjacent surface before calculating. The shared helper explicitly rejects
  unsupported colors. See [Crawl recovery presentation](./crawl-recovery-presentation.md).
- Reuse original Detail/modal and actual Manual response-loss/unsent/save/worker/
  search/CSV consumers. Loaded tests route API traffic to owned canaries. Preserve
  shared data/runtime owners and remove exact owned resources.
- Wait for active canary route handlers in afterEach with page.unrouteAll and
  behavior:wait before Playwright closes the dirty Manual view. A debounced GET
  can still be relaying at teardown; do not swallow its errors or change product
  requests. See [Playwright route cleanup](https://playwright.dev/docs/api/class-page#page-unroute-all).

## 7. Wrong versus correct

Wrong: set location.hash to the skip target or call navigateToHash.
Correct: prevent default anchor routing and focus/scroll the current main ref.

The [W3C bypass-link technique](https://www.w3.org/WAI/WCAG22/Techniques/general/G1)
describes a first focusable link, meaningful name, visible focus and direct main
focus. Always-visible is preferred; focus-visible is supported. This technique
and measured Chromium evidence do not establish general WCAG conformance.
