# Readable primary navigation

## 1. Scope and trigger

Sidebar owns the nine existing App destination buttons and their visual scroll
context. App still owns accepted hashes, same-view context and Manual exit guards.
Apply this contract when changing navigation labels, placement, shell height or
current-page reveal. Keep keyboard-content-entry and modal-interaction contracts.
App's accepted cross-view main reset is separately owned by
[navigation-content-landing](./navigation-content-landing.md), after content
commits. Sidebar rail reveal still leaves main scroll and focus untouched.

## 2. Interface

```jsx
<Sidebar activeView={activeView} setActiveView={navigateToView} />
<nav ref={navigationRef} aria-label="Main navigation"
     aria-describedby="navigation-scroll-help">
  <button ref={isActive ? currentPageRef : undefined}
          type="button" aria-current={isActive ? 'page' : undefined}>
    <Icon aria-hidden="true" /><span>{item.label}</span>
  </button>
</nav>
```

Settings belongs to the same navigation landmark and receives the same current
page marker. Exactly one existing route is current; no extra focusable drawer,
shortcut, duplicate menu or new router is introduced.

The current-page marker's3px real border follows
[selected controls in forced colors](./selected-control-forced-colors.md).
Its original background alone disappeared at1:1 on the forced white surface;
keep native adjustment, marker geometry and independent focus outlines.

## 3. Contracts

- Preserve all nine explicit page names in visible text at1366/760/320 and
 100%/200% root text. Full names wrap at words, never hide on narrow screens or
 rely on hover. Decorative icons are not additional accessible names.
- Desktop navigation scrolls vertically with zero minima and non-shrinking
 buttons; no horizontal clipping of ordinary words. Settings can use an auto
 spacer while fitting into the same stream. Narrow navigation is one full-width
 horizontal rail with readable text/buttons, a visible scroll hint and all nine
 routes. Partial neighboring buttons indicate continuation; the selected/reached
 target's text and hit area must fit fully in the rail.
- All navigation targets are at least44px as this local usability target, with
 inherited14/28px text, bounded spacing and focus outlines. This measurement does
 not establish general WCAG/touch/assistive-technology conformance.
- Sidebar's actual narrow height determines the remaining flex main height.
 The column main uses height:auto/min-height:0, not a fixed76px subtraction.
 Brand/status remain desktop information; narrow space prioritizes named routes.
 Preserve the main scroll owner and skip link.
 Document and main container bounds must fit the viewport. Measure inner-view
 scrollWidth separately: a fitting shell does not prove all content reflows.
 Original and loaded320px200% Job Browser pagination459/Crawl status chips338
 were separate content gaps. Their repair is owned by pagination-reflow.md;
 navigation checks alone do not prove that content contract.
- Current-page layout effect reveals a live connected current target. A scoped
 ResizeObserver handles navigation/target dimensions changing on viewport/text
 reflow. Disconnect on replacement/unmount; obsolete callbacks cannot scroll.
 User rail scrolling does not trigger an observer; leave that scrolling intact,
 including when the user focuses another destination but declines its exit guard.
 Accepted route/reload/Back/reflow changes reveal the selected route.
- Change only navigation.scrollLeft/scrollTop, using target/rail bounds and its
 actual computed padding. Never call scrollIntoView for shell reveal: actual
 Chromium tests showed it changes the next Tab starting point, bypassing the
 first skip link even without assigning focus. Keep current focus, main scroll,
 hashes/history/criteria/drafts and requests untouched by reveal.
- Native focus/Tab can reveal another navigation button. Selecting it uses the
 original callback; a refused Manual exit keeps route/current marker/exact draft
 and does not send a command. Do not force the rail back while a user intentionally
 inspects other entries, or add page-wide autofocus competing with forms/dialogs.
- Native modal background inertness still excludes the entire shell. The menu
 reveal observer must not take focus out of the dialog or alter close/return.

## 4. Validation matrix

| State | Required behavior |
| --- | --- |
| Direct late-route entry/reload/Back | Correct current marker and selected target revealed |
| Viewport/root text changes | Full current label/target; no route/focus/request changes |
| Ordinary user rail scroll | Preserve explicit scroll until actual route/reflow changes |
| First Tab after reveal, including lazy content | Visible skip link first; Enter reaches stable main |
| Keyboard/touch activation | Named native button reaches existing route once |
| Dirty Manual decline | Exact draft/accepted hash/current marker retained, no mutation |
| Native Company modal | Shell cannot steal focus; Escape returns to its opener |
| Failed reads/forced colors/reduced motion | Names, current marker, native focus and destinations remain usable |

## 5. Cases

Good: direct AI entry reveals the whole AI label at320px200%; Tab still starts at
Skip to main content. Base: all nine native buttons navigate with keyboard/touch.
Bad: hiding every label at640px or scrolling the selected element via
scrollIntoView and thereby changing sequential keyboard entry.

## 6. Required tests

Sidebar.test.jsx verifies all nine semantic destinations/current Settings and
live rail-only reveal, no focus/navigation, resize ownership and observer cleanup.
App tests retain skip/dirty guards and original route callback semantics.
primaryNavigation.spec.js uses actual public read-only PostgreSQL/API data for
six-size all-nine names/routes, native keyboard/touch, direct entry/reload/Back,
word Range/center hit/44px target/full clip bounds and document/shell bounds
(inner content widths recorded separately), viewport/text reflow with no new
request or draft loss, ordinary rail scroll and actual unsent Manual decline/
accept plus native saved Company detail/return. Its forced-color/reduced-motion
case controls reads as503; it is not successful backend/provider evidence.

For public navigation, keep actual original request URLs and use route.continue
with method/path guards: GET plus exact read-only POST /jobs/search and
/jobs/search/facets. These POSTs are existing query endpoints. Do not relay an
old response after rapid route cancellation: local failure traces proved that
attempt can address an already handled request. This same-origin public pattern
does not replace liveCanaryRoutes.js for owned canaries/POST commands.

Original controlled keyboardMainContent case must still pass after shell changes,
including lazy loading/all-nine unavailable reads. Verify full frontend/lint/build,
actual loaded frontend, exact read-only row digests and unchanged original runtime
owners. Screenshots and geometry supplement scoped Chromium evidence.

## 7. Wrong versus correct

```javascript
// Wrong: changes Chromium's sequential-focus starting point.
currentButton.scrollIntoView();
// Correct: reveal only the navigation's viewport without moving focus/ancestors.
if (item.right > visibleRight) navigation.scrollLeft += item.right - visibleRight;
```
