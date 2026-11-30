# Browser draft action focus

## 1. Scope / trigger

Apply when changing SearchBar, draft clear/discard, replace/refine/edit submission,
applied-layer actions or their pending focus. Native loaded1366/320 previously lost focus to BODY on
clear text, pending New search and after settlement. Pending native disabling and
removing focused controls break the keyboard continuation point.

## 2. Signatures

`SearchBar({value,onChange,onSubmit,isLoading,placeholder,errorMessageId})` owns
its input ref and local clear handler. JobBrowser owns `focusDraftFrom(trigger)`,
`draftFocusRecoveryRef`, `appliedLayersRef`, settlement
`rememberSearchActionFocus()` and existing `fetchJobs(...onSuccess)`;
no API/schema/session signature changes.

## 3. Contracts

- Description Enter must respect [composition-owned input keys](./keyboard-composition.md)
  before replace/edit submission; character confirmation never applies a draft.

- Clear draft text clears only Description text and focuses its own input before
  removing the button, only when the trigger owns focus. No search, layer change,
  mode change, export, session/hash mutation or structured-filter reset occurs.
- Pending Description uses native readOnly and aria-busy, retaining focus and
  selection. Guard Enter while busy; do not make a second result request or edit
  native text. Preserve existing field-associated expression errors.
- New search/Narrow/Apply/Discard and applied Edit/Remove/Clear use guarded
  aria-disabled/aria-busy while busy, retaining native keyboard focus.
  Genuine invalid range/unavailable mode/empty target remains native disabled
  outside the flight. Result controller checks synchronously reject duplicate
  click/Enter/Space even before a render. Do not globally guard fetchJobs: route
  and paging lifecycles must still supersede obsolete requests.
- At successful/error response acceptance, record the actual currently focused
  draft or applied-layer action after generation/hash/abort checks and before
  state/own hash writes. When loading settles, a layout effect returns to Description only if
  that recorded control became disabled/disconnected and focus remains on it or
  BODY. This includes deliberate pending Tab to Narrow/Discard, not just the
  original submitter. Surviving controls, input Enter and deliberate Filters stay
  focused; a failed Discard/Remove/Clear remains usable and keeps focus. Explicit
  clear/discard
  has its own synchronous handoff before removal.
- Focused result Retry also reuses `focusDraftFrom` before its error owner
  disappears at read start. Guard same-tick/loading/controller duplicates.
  Keep the exact captured resultRequest and original callback, plus later drafts;
  no handoff from an unfocused trigger or unconditional post-response focus.
- Independent counts/availability Retry also uses that same owned synchronous
  handoff before its error owner disappears. These reads leave Description
  editable, preserve the applied rows/scope/mode and later drafts, and never
  replay results/exports/commands. Facets guard both result and facet controller/
  loading; capability retry guards capabilitiesLoading/capabilitiesPendingRef.
  The capability effect sets its pending ref on start and clears it only in a
  non-cancelled success/failure. Synchronous accepted activation sets it before
  incrementing revision, so same-tick activation stays one effect-owned GET.
  Existing controller/cancelled cleanup ignores obsolete response/ref changes;
  deliberate later focus and Company navigation remain in place.
- New search stays mounted. Narrow can become disabled; Apply and New search
  use distinct React keys for distinct actions. Reusing one physical button while
  changing Apply into New search hides the logical owner removal. Record before
  successful scope/hash synchronization: an accepted search may legitimately
  update its own URL, so a second old-hash check after that write is incorrect.
- Deliberate Tab to Filters, other focus and accepted navigation retain their
  owners. Existing generation/hash/abort checks gate response acceptance; an
  old departed response cannot focus the draft or reclaim navigation.
- Pending failure retains the initiating control, input value, prior rows and
  scope. Existing explicit result retry retains original submitted options and
  later draft semantics. Do not add automatic retries or reinterpret results.
- Clear target is44×44px with matching input clearance; draft actions min44px.
  Pending local solid colors and native outline remain visible at enlarged text,
  system colors and reduced motion. Keep whole words and bounded main/document.
- Applied-layer Edit, Remove and Clear buttons also use a 44px minimum height
  with vertical padding. Let the heading and Clear button wrap to separate rows
  when they cannot share the header. Enlarged labels must fit the button and
  preserve whole words; normal and disabled pending geometry use the same rule.
  Keep names, order and existing edit/remove/clear state owners. Pending applied
  buttons remain native focusable with aria-disabled/aria-busy and wait cursor;
  all three handlers reject isLoading or an owned result controller, including
  same-tick repeated activations. Do not use native pending disabled on them.
  A removed currently focused layer action hands off to Description; a surviving
  adjacent layer action or deliberate external focus stays in place. Capture
  before accepted scope/hash writes, never refocus unconditionally after await.

## 4. Validation / error matrix

| Trigger | Required outcome |
| --- | --- |
| Clear/discard | Input focused; no read; applied scope/mode unchanged |
| Pending New search / Enter | Original focus/readOnly; exact one read |
| Successful narrow/apply/remove/clear | Correct scope/client IDs; owned input handoff only for unavailable current action |
| Deliberate Tab / departed late result | Current deliberate/destination focus retained |
|503 or expression422 | Draft/prior results retained; usable owner; actual expression association |

## 5. Good / base / bad

Good: Apply finishes and its own focused trigger hands off to Description. Base:
New search remains focused through failure. Bad: disable the active input/button,
remove a focused Discard trigger, or focus Description unconditionally after an
await when the user deliberately moved to Filters.

## 6. Required tests

JobBrowser.test.jsx covers clear/discard without reads, held New search/Enter
success/failure, duplicate activation, exact refine/edit IDs, adjacent controls,
accepted Source hash transitions and deliberate focus.
browserDraftActionFocus.spec.js uses explicit BROWSER_DRAFT_READ_API and optional
BROWSER_DRAFT_EVIDENCE_DIR. Real public PostgreSQL/API responses are unchanged
except selected delay/503 delivery; actual parser422 remains real. Verify six
width/text layouts plus320200 system colors/reduced motion, native click/Enter/
Space/Tab, adjacent success/failure, Source route ownership, readonly edits,
correct actual counts, retained rows and late departure.
Use the tracked route fixture; release all gates in finally. Run original Browser
result/filter/card/navigation consumers on development and loaded frontend, and
verify full-row/runtime/source parity and owned resource cleanup. This is scoped
native Chromium evidence, not whole-product AT/OS-zoom conformance.

`literalDescriptionSearch.spec.js` additionally measures the applied header and
all layer controls after restoration, editing, pending removal and removal.
Use its guarded owned API fixture for dev/build × three modes × six layouts;
check native 14/28px fonts, 44px minimum height, text/owner/main bounds, whole words,
center hits and enabled outlines. Hold the actual removal response only after
fetching it; release the gate in finally. Retain same-ID edit, later draft,
real detail/Escape/focus return, exact-scope CSV, explicit removal/clear and
empty-scope reload behavior. Compare all 44 full-row table digests before/after.

`browserLayerActionFocus.spec.js` uses `LAYER_FOCUS_API` and
`LAYER_FOCUS_EVIDENCE_DIR` for an owned
PostgreSQL fixture. Record actual activeElement before assertions or any geometry
helper changes focus. Dev/build ×three modes ×six layouts covers held Remove/
Clear200/503, duplicate Enter/Space/pointer/Edit guards, input/draft/scope/session,
details/Escape/return, CSV12/13 and reload. Narrow enlarged cases cover actual
Tab/Shift+Tab to removed/surviving adjacent buttons, deliberate Filters, accepted
Source hash, last-layer removal and late departure to real Company reads.
Release all gates in finally and use tracked route teardown; compare all44 full-
row tables and fresh owned resource/source/journal checks. Run the existing
literal Description/geometry workflow alongside it. Component tests exercise
same-tick controller guards and actual settlement focus independently of native
disabled behavior that JSDOM cannot faithfully reproduce.

## 7. Wrong / correct

Wrong: `disabled={isLoading}` on the focused input, capturing only the submitter
or unguarded delayed `input.focus()`. Correct: native readOnly and guarded Enter,
guarded buttons, current-response actual-focus snapshot and layout recovery only
when that precise control became unavailable. Clear/discard locally uses
`if (document.activeElement === trigger) input.focus()` before trigger removal.
