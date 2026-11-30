# Committed page content landing

## Scope

App owns the stable `#main-content` scroll container and accepted top-level view.
Use this contract when changing the shell, lazy page composition or navigation.
At 320px with 200% root text, Jobs bottom → an already loaded Companies page
previously retained `main.scrollTop=9391`, placing its heading outside the viewport.
An initial Suspense fallback could incidentally clear scroll and hide that defect.

## Interface and timing

Keep the existing main, Suspense and route/Manual guard callbacks. A local
`ViewContent({ view, mainRef, children })` inside Suspense returns its children
without another DOM node. Its layout effect runs after destination content commits:

```jsx
const committedViewRef = useRef(null);
useLayoutEffect(() => {
  if (committedViewRef.current === view) return;
  committedViewRef.current = view;
  if (mainRef.current) mainRef.current.scrollTop = 0;
}, [view, mainRef]);
```

The ref prevents unchanged content from resetting scroll if Suspense hides and
reveals it and replays layout effects. A shell effect outside Suspense can run
before a delayed page commits. Reset only the existing main's scroll property;
do not focus a guessed heading or call `scrollIntoView` on shell elements.

## Ownership and boundaries

- An accepted change to another top-level view starts that page at main top,
  including Sidebar, hash changes and Back/Forward. Preserve the main DOM node.
- Same-view selection/hash, reads, viewport/text reflow and detail open/close
  do not invoke this reset. They retain their existing page-specific behavior.
- Refused Manual navigation does not commit another view. Preserve exact draft,
  accepted hash and main scroll, and keep the single existing exit confirmation.
- This effect assigns no focus. Native navigation button focus, explicit skip
  entry, dialog return, Settings section focus and Wizard stage focus keep their
  existing owners. The inner layout reset runs before child passive focus effects.
- Sidebar reveal still changes only its rail scroll. It cannot reset main scroll
  or alter Chromium's sequential keyboard starting point; see primary-navigation.
- Browser remounts retain the latest accepted session scope/mode/page hint;
  explicit Source/Skill routes still start lexical/page1. Automatic restoration
  preserves the incoming URL/history; see browser-session-restoration. This
  landing owner introduces no cross-view draft/rows/scroll-history persistence.
- Keep accepted route/hash writes and page data requests in their original code.
  Do not use a route effect to replay searches or bypass a dirty form guard.
- The App shell owns a concise document title map for the nine top-level views.
  Update `document.title` from accepted `activeView` changes so direct entry,
  Sidebar navigation and Back/Forward expose the current destination in browser
  tabs and assistive-technology virtual buffers. Same-view query/hash changes,
  dialogs, filters and Settings sections retain the top-level title; title
  updates do not own focus, scroll, hashes or data requests. Keep the static
  HTML title as the product name for the pre-hydration/loading state.

## Validation

| Trigger | Required result |
| --- | --- |
| Warmed long list bottom → each of nine destinations | Main top, heading within actual main viewport, same main node |
| Delayed lazy module commits after intentional main focus | Destination top; focus stays in main and Tab enters content |
| Same-view Sidebar/hash or data/detail refresh | No global scroll/focus reset |
| Last-card detail refresh/Escape | Same connected card, opener focus, exact main scroll, page and unapplied draft; no search replay |
| Accepted Back/Forward across views | New committed page top; existing restored applied scope remains authoritative |
| Dirty Manual decline/accept | Decline keeps exact state; accept enters destination after one original prompt |
| Explicit Settings section / Wizard step navigation | Existing owner-specific focus and destination remain usable |
| Top-level route title | Each view has a non-generic product title; same-view state and dialogs retain it |

## Required evidence

`App.test.jsx` covers accepted Sidebar/hash transitions versus same-view and actual
Manual refusal/acceptance. The old code must fail scroll assertions before the fix.
`navigationContentLanding.spec.js` warms all nine real modules and checks native
keyboard navigation at 1366/760/320 × 100%/200% root text. Its public API guard
permits GET and exact pure POST `/api/jobs/search` and `/api/jobs/search/facets`;
it makes Similar Jobs unavailable in browser capabilities for this read-only audit.
Actual Full-time apply/page/detail GET refresh and history/Manual boundaries use
real public reads. Separate intercepted delayed-module cases verify commit/focus
behavior; they can incidentally pass old code and are not the causal regression.

Both cases use the test-only `routeLifecycle.js` fixture and register through
`routes.route`. Its owner waits for actual callback promises while handlers are
still registered, then calls unrouteAll(wait). Do not place an earlier afterEach
unroute ahead of this owner. Browser networkidle is insufficient: canceled reads
leave route.fetch/fulfill callbacks active after the browser is idle. With the
installed Playwright, removing handlers first clears the client route list; a
settled callback can trigger the internal empty-list interception update, whose
server removal continues another route before its later fulfill. This produces
Route already handled despite unique request IDs and valid client ownership.
Do not fix it by changing product cancellation, ignoring callback errors,
sleeping, disabling assertions or mutating node_modules. Drain held gates in the
test's finally before fixture teardown. Callback failures continue to fail tests.

`routeLifecycle.spec.js` proves this with two actual capability responses: cancel
the first browser read, hold both callback completions, start removal, settle the
first then second. The old cleanup throws the exact server error; the tracked
owner requires both real callback completions and the exact current response.
Desktop/narrow cases and the original combined Dashboard/AI/Skills/navigation
matrix must pass on development and loaded frontend. Repetitions do not increase
distinct coverage. Server ownership diagnostic traces establish cause, not a
production problem or a general claim about every Playwright release.
Before capturing an exact inspection scroll baseline, wait for the Employment
selector to be enabled after the independent facet read. Result completion alone
does not mean facets have finished. A disappearing pending facet paragraph can
change raw main scroll while native anchoring keeps the same card in place.

Run affected primary navigation, keyboard entry, Browser card/result recovery,
loading and Settings consumers on development and the loaded frontend. Verify
full frontend/lint/build, changed local/mounted/served sources, direct/proxy query
parity, named full-row digests, unchanged original owners and exact owned cleanup.
Screenshots and scoped Chromium geometry do not establish OS zoom, assistive
technology conformance or successful provider/write workflows.

## Common mistakes

Resetting in `navigateToView` is too early for lazy content and does not cover hash
history. Resetting after every hash/read discards same-view context. Focusing main
automatically competes with native button, section, form and dialog ownership.
Testing only first page visits misses cached-module scroll inheritance.
