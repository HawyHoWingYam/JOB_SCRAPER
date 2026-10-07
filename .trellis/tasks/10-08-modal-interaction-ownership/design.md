# Modal interaction design

Use native dialog.showModal for browser-owned background inertness and actual
accessibility-tree isolation, preserving existing full-screen overlay classes and
inner scrolling content. Add shared useModalDialog for lifecycle, initial focus,
Tab containment including static section/empty states, scoped Escape/cancel and
connected opener/owner fallback. Native alone does not hold focus on empty dialogs
in the measured Chromium probe; retain explicit keyboard containment.

The shared module receives a native dialog ref, initial focus ref, owner request-
close callback and optional owner restore-focus callback. A private per-document
stack limits listeners to the active dialog. Latest callbacks update without
reopening. Only the owner decides closure; dirty/pending guards remain intact.
Lifecycle cleanup closes native modal, removes listeners/stack membership and
returns focus only when that modal owned it. No guessed cross-page selectors.

Keep overlay click policies: Job/Company outside-content click consults owner;
confirmation backdrop does not cancel. The native dialog is the full-screen
overlay, labelled with existing visible titles, with original inner content.
Explicit native CSS resets avoid default dialog margins/max-size/color and closed
display leakage. No tabs/library/dependency/global routing rewrite.

JSDOM lacks showModal/close: narrowly shim only these lifecycle methods in the
test setup. Unit tests do not claim native inertness; actual Chromium tests verify
background focus/accessibility/input exclusion. Original Details/Manual browser
flows verify native backdrop, Escape/dirty refusal and real read/write semantics.
Owned public evidence canary additionally exposes actual Company read routes.
Task Control pending/failure tests use explicit controlled HTTP fixtures, not
real cancellation/archive/delete. Keep actual and controlled evidence distinct.

Reject a custom ancestor-sibling inert tree: native browser modal lifecycle owns
dynamic background and top-layer behavior. Keep existing owner state and saved
command semantics; no product backend/schema/provider/security change.

Root owns all choices/edits/final review. Roll out frontend-ui only after checks;
capture all12 owner IDs/images/start times beforehand and retain other11. Restore
only task-owned temporary resources; do not reset shared data or caches.
