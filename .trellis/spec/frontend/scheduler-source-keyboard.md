# Scheduler Source tab keyboard interaction

## Scope and signatures

`BoardSourceTabs({sourceSites, summaries, selectedSource, labels, idPrefix, onSelect})`
owns the Source tablist's local focus/orientation. `TaskControlBoardPage` owns
the hash, read lifecycle, unique IDs and source-specific operations panel.
`boardReducer.sourceSites` contains only identities from an accepted Board read.

## Contracts

- Manual activation: direction keys, Home/End only move focus. Native Enter,
  Space and pointer click activate a different Source through the existing route.
  Reactivating the selected Source does nothing; it cannot retry or duplicate a
  read. Keep the explicit read recovery button for that operation.
- At viewport width<=900px the existing CSS stacks tabs. Match that query with
  `aria-orientation=vertical` and Up/Down; wider tabs use horizontal Left/Right.
  Both axes wrap. Live media changes update orientation without focusing a tab,
  changing selection/hash or making any request. Preserve the other axis's
  default browser scrolling. Composition/229 and modified keys are not consumed.
- Only one Source has tabindex0. While inside, it follows the focused tab; upon
  leaving reset the entry to the selected Source without a focus call. Tab exits
  to the current focusable panel; Shift+Tab returns to the selected tab.
- Stable Source keys survive new-Source loading/failure. `sourceChanged` retains
  only accepted identities while clearing old operations, summaries, errors and
  command state. Missing current summary is visibly `Summary unavailable`; do
  not cache old counts as current or render old Source operations under a new name.
- Same-Source refresh retains the existing Board snapshot and stale/error
  wording. Request version/current-flight/abort guards remain the read owner.
  Only accepted current responses can replace Source identities/order.
- Each tab has a unique ID and aria-controls to an existing panel. Inactive
  panels are hidden and empty; the current panel is labelled by its selected tab
  and contains read status/recovery and operations. Keep its DOM/read button
  stable so retries and deliberate focus departure survive later settlement.
  Do not add a response-settlement focus effect.
- Preserve backend action authority, dialogs, review/dispatch tokens, wizard
  drafts, selected forced-color underline and independent focus outline.

## Validation matrix

| Trigger | Expected result |
| --- | --- |
| Direction/Home/End | Focus changes, selection/hash/GET count do not |
| Enter/Space on another Source | One existing Source route/read; same button remains focused |
| New Source pending/failure | Existing Source controls, no old operations/current-count invention |
| Explicit GET retry | Current Source data recovers; focused retry remains mounted |
| Tab away before success/failure | Chosen focus remains; response does not reclaim it |
| Older Source response/finally | Existing current-flight/version guard ignores it |
| Resize across900px | Orientation/keys change; selection, draft and focus remain |
| Reload/history | Route owns selection; no implicit command or focus theft |

## Tests and evidence limits

`TaskControlBoardPage.test.jsx` covers roving entry/exit, wrap/Home/End, current
panel references, held success/failure/retry, deliberate departure, composition,
229/modifiers, other-axis defaults, media cleanup and existing stale responses.
`boardReducer.test.js` proves only identities survive a Source change and an
obsolete response cannot replace them.

`e2e/schedulerSourceKeyboard.spec.js` uses guarded isolated PostgreSQL and actual
Board GETs; only delivery delay/503 is controlled. Native dev/build journeys at
1366/760/320px and100/200% root text assert focus identity, visible outlines,
44px targets, hit/viewport bounds, direction-key request absence, both native
activation keys, held read/failure/GET recovery, history/reload, live orientation,
zero commands/page errors and exact44-table full-row equality. Narrow enlarged
flows also cover light/dark forced colors across the two owners. Original
Scheduler read recovery, authoring and selected-control consumers remain gates.

These are Chromium/input/API consumer checks. Root text size is not browser
zoom; emulation is not real OS palettes, screen reader listening, mobile touch
or a whole WCAG conformance result. Keep U038–U041 and R10 full-scope proof open.

## Wrong and correct

Wrong: map the entire tablist solely from `board.value` that is cleared by
sourceChanged, or activate a network request on every arrow. Correct: retain
accepted identities with stable keys, move focus locally and activate explicitly.

The [W3C Tabs pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/) defines
the relationships and key behavior; its
[manual activation example](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/examples/tabs-manual/)
explains why delayed panels use explicit activation.
