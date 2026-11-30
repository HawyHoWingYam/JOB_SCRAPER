# Manual create and edit layout

## Ownership

ManualJobForm is shared by AddJobPage and JobDetailModal's Manual editor.
AddJobPage.css owns fields/modes/feedback/actions; App.css owns the narrow main
wrapper and native detail dialog overlay/content spacing. Apply this contract
when changing either consumer or inherited form/dialog layout.

## Contracts

- Company-mode fieldset must have min-width0 and wrap. Its native min-content
  width otherwise keeps two radios wider than an enlarged narrow form. Labels
  may wrap, radio controls must retain their size and keyboard/label behavior.
- Optional rows use an adaptive grid: repeat(auto-fit,minmax(min(100%,12rem),1fr)).
  The rem floor tracks text size; the100% cap permits one narrow column. Child
  fields/grid tracks and native controls need min-width0 and full available width.
  Preserve original DOM/Tab order and native date/number/multiple-select inputs.
- Field boundaries use the shared input token, with the component's original
  focused blue border retained. Forced-color selects restore native appearance
  instead of the fixed SVG chevron. Follow
  [editable field boundaries](./editable-field-boundaries.md) for actual
  composited contrast, focus/selection and create/edit evidence.
- Existing-token padding is bounded by viewport width on Manual hero/form,
  narrow main wrapper and dialog overlay/content. Nested enlarged rem padding
  must not consume the input viewport. Do not use negative offsets, hidden
  overflow or smaller text to mask clipping. Desktop default token spacing stays.
- Native field padding is bounded; date padding preserves readable date parts
  and its calendar control. Single-line input values may scroll within their
  native control, but fields/labels/pages/panels must not require horizontal scroll.
- Form and dialog text wrap anywhere for long Company names, URLs, rejection
  reasons and numeric/title segments. Constrain feedback flex children, keep
  decorative icons from shrinking, and wrap save/cancel/result actions.
- Detail titles reserve the Close button's actual width plus its right inset.
  Smaller dialog padding must not let a wrapped text line sit under Close at
  either100% or200% text. Measure text/button intersections, not just overflow.
- Preserve exact values on resize/font/mode/disclosure changes, field locks,
  lookup ownership, validation/duplicate/recovery state, dirty guards and command
  identity. Layout never applies a draft or sends a command.
- The submit/replay action transitions only background, border and text colours.
  Do not use `transition: all`: root text resizing otherwise animates its font and
  padding while the surrounding form changes immediately. Control geometry can
  still move after it was scrolled into view. Keep layout changes immediate and
  retain the existing colour feedback/reduced-motion policy.
- Company autocomplete uses one focused combobox input with a stable listbox
  relationship. Suggestions are single `role="option"` targets (no nested
  interactive control inside an option); ArrowUp/ArrowDown update
  `aria-activedescendant`, Enter and pointer selection use the same chooser, and
  pointer selection preserves input focus. Keep the listbox mounted but hidden
  when no suggestions are available so `aria-controls` remains stable.
- Company arrows/Enter respect [composition-owned input keys](./keyboard-composition.md)
  before moving/selecting suggestions; IME confirmation never selects or saves.
- Native modal containment/return remains in modal-interaction.md; submitted and
  unsent saves remain in manual-job-save-recovery.md. Reduced motion still stops
  decorative effects while keeping pending/status feedback visible.

## Local field validation and correction

Manual authoring requests
`/jobs/filters?include_source_classifications=false&include_all_employment_types=true`
for both initial lookup and exact read retry. The complete registry is available
even before any Job uses a type. Do not infer authoring choices from retained
Browser facet membership, add client seeds or discard hidden selected codes.
The existing response validation, named error/accepted-empty guidance, submitted
command recovery and request cancellation contracts still apply. Fresh native
verification is in `freshNonAIJourney.spec.js`; empty/malformed controlled
catalog recovery remains covered by the existing tests.

ManualJobForm owns four existing checks, in order: trimmed title is required;
Company must be selected or have a trimmed new name; non-null salary minimum
must not exceed maximum; non-null experience minimum must not exceed maximum.
Keep their messages and predicates. This presentation contract adds no required
fields, native constraints, server field guesses or command retry policy.

A failed explicit submit stores one local `{field, inputId, message}` object,
separate from server/storage `formError` and lookup errors. Render its single
`role="alert"` beside the matching title/Company/range, with a stable form-owned
ID. Add `aria-invalid="true"` and `aria-describedby` to the owning control;
both range ends describe the same error. Existing Company search composes the
local ID with its current lookup error or accepted-empty status ID.

After that error DOM commits, a layout effect opens optional details for either
range and focuses the first correction through the owning form's elements.
Every failed explicit submit creates a new object so repeating the same failure
focuses again. Read settlement and unrelated draft edits retain that object and
must not reclaim focus. Do not focus disabled submitted-command/recovery fields.

Editing the owning title/name/search/range endpoint clears only that local error;
Company selection or mode change also clears its local error. Unrelated edits
retain it, including salary currency changes and new-Company website/location.
Valid submission, command restoration and accepted recovery checking clear local
feedback. Server rejection remains form-wide: an ordinary edit must not erase it
or infer an invalid field from server text. Keep exact payload/key, duplicate
approval, storage gating, field locks and explicit unconfirmed replay unchanged.

Wrong: reuse one string for local and server errors, or focus during Company read
settlement. Correct: associate local feedback with the field and focus only from
the failed explicit-submit object, then preserve deliberate navigation.

## Lookup error diagnostics

ManualJobForm keeps Company search and Employment Types read errors separately
as normalized message/requestId pairs, using normalizeRequestError and the shared
RequestDiagnostic. Their named alerts remain next to and described by the owning
field. Keep selectable wrapping IDs and native44px copy targets; key each
diagnostic by requestId so replacing a failure resets its Copied state.

Employment retry repeats
`/jobs/filters?include_source_classifications=false&include_all_employment_types=true`.
Pending retry retains its prior error/diagnostic and disables duplicate retry;
success clears only that lookup's error and retains draft facts/selected codes.
Before accepting HTTP200, require an `employment_types` array whose rows have
distinct nonblank string `code` and nonblank string `label`. Preserve arbitrary
codes, labels, server order and unused metadata; do not require unused `order`
or introduce a client code allowlist. Missing/null/non-array or unusable rows
fail the entire read with `Employment types response is unavailable. Retry the
lookup.` through the existing normalized error/retry seam. Filtering bad rows
silently can hide catalog failure; rendering null/object-label rows can crash.

An accepted array[] renders `role="status"` named `Employment types options`,
described by the select, with `No employment type options are currently available.
Existing selections are retained.` Loading/failure suppresses that successful
empty state; error IDs replace the empty description. Do not erase selected
codes merely because options are unavailable or empty. Those codes remain in
the draft and exact explicitly submitted payload; a catalog failure alone does
not block save. Server command validation remains authoritative. Ordinary lookup
recovery leaves independent Company/local errors and all facts intact.

Company search owns one query-scoped snapshot and scheduled/in-flight ref. Keep
its300ms typing debounce, bounded10-row GET with status=all/page1 and combobox
selection contract. Send the existing trimmed plain name without SQL escaping;
the API owns [literal Company substring matching](../backend/company-name-search.md)
for percent/underscore/backslash. Selection and the eventual existing-Company
save carry the actual persisted UUID; repeated names do not collapse identities.
Before accepting a successful lookup, require an `items` array whose rows have
distinct exact nonblank string `id`/`name` values and null/string `location`.
Reject a repeated exact ID at its second row through the existing normalized
Company search error and GET retry. Keep row order, opaque strings and unknown
metadata; do not deduplicate, merge or choose the first duplicate.
Changing input, choosing a Company or switching Company
mode invalidates the ref/controller and removes old suggestions/active option
before React effects settle. Never let an old suggestion remain selectable while
the replacement query is debouncing. Effect cleanup also cancels an explicit
retry; cancelled/obsolete success/error/finally cannot enter a newer scope.

Retry company search repeats the exact trimmed failed query immediately and
preserves its error/diagnostic while pending. Its synchronous owner ref guards
duplicate activation even before render. Keep the button focusable with guarded
aria-disabled/busy and44px minimum target; outer fieldset/save/recovery locks still
apply. On accepted success, move focus to the Company input only if that retry
button still owns focus. Deliberate Tab/field/mode/route departure wins. A timeout
releases the flight, retains query/error and permits another explicit GET.

Only a valid array of named string-ID Company rows may become accepted options.
Malformed/missing items are recoverable read failures, not successful empty
results. A valid empty result renders a named field-associated Company search
results status with its exact query and another-name/New Company guidance. It
does not claim the saved Company corpus is empty. Query/mode/selection changes
clear this feedback. Neither error nor empty guidance creates a Company or saves
a Job; users still explicitly choose Company mode and submit.
Copying an ID sends no HTTP and never replays a save. Keep mutation/storage/
duplicate-review errors under manual-job-save-recovery.md; lookup diagnostics
do not change any create/PATCH payload or command identity.

The [W3C reflow explanation](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)
describes320 CSS px without lost functionality/two-directional scrolling for
ordinary content. [Text resizing](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html)
addresses enlarged text. Tests here measure particular Chromium forms at320px
and root200% text; they do not establish full browser zoom or WCAG/AT conformance.

## Verification

- ManualValidationRecovery.test.jsx uses the real form/client to verify all four
  checks and both Company modes, repeated failed-submit focus, range disclosure,
  first-error order, own versus unrelated corrections and exact retained valid
  POST/PATCH facts. Combine lookup/local descriptions, retain deliberate focus
  when held suggestions settle, clear on keyboard selection, and verify definitive
  rejection plus lost-response/remount/exact-key explicit replay. A local failure
  dispatches and stores no save.
- manualValidationTextResize.spec.js uses actual create/503/remount state with
  controlled API responses. Flush the action's14px size, set root text200% and
  read its font/padding in the same browser evaluation: require28px/16px
  immediately, then run unchanged viewport/form bounds and hit-testing. Resizing
  and remount issue no new command; explicit retry repeats exact payload/key.
  This covers a known transient resize mechanism, not every possible cause of an
  intermittent late geometry observation.
- ManualLookupDiagnostics.test.jsx uses the real form/request client for header
  IDs, independent failures, replacement copy-state reset, held GET retry,
  retained draft/codes, obsolete success/failure and generated timeout IDs.
  Owned clocks unmount the form before real timers are restored; hung fetch
  fixtures must reject on their actual AbortSignal to model browser cancellation.
- ManualEmploymentCatalogRecovery.test.jsx covers missing/null/non-array and
  unusable/duplicate rows in create/PATCH edit with a test-only render boundary
  that exposes a crash rather than masking it. Assert named associated retry,
  held duplicate guard/no successful-empty claim, retained facts/codes and exact
  valid command. Accept arbitrary named codes/server ordering without unused
  metadata. Valid[] keeps hidden codes on save; catalog failure keeps explicit
  lost-response/remount/key replay, independent Company/local errors, obsolete
  old-edit success/error cancellation and actual15s timeout/empty recovery.
- ManualCompanySearchRecovery.test.jsx verifies identical GET retry in create/
  PATCH edit, same-tick duplicate guard, held error/ID, accepted native focus and
  deliberate departure, no-match/debounce scope, synchronous old-option removal,
  obsolete retry success/error/unmount, malformed/duplicate-identity response,
  independent taxonomy
  error, actual timeout and locked unconfirmed save/remount without lookup replay.
- manualLookupDiagnostics.spec.js controls all API responses for create/edit
  workflows at1366/760/320 and100%/200% root text. Verify field association,
  keyboard copy without HTTP, exact IDs/44px targets/range wrapping, independent
  recovery and one explicit POST/PATCH with retained facts. Company same-query
  retry remains guarded with held error/ID and exact query, then shows accepted
  empty guidance; create returns focus and edit deliberate Tab stays. A subsequent
  query clears empty feedback before selection. Edit returns focus
  and unapplied Browser context.320200 also uses forced colors/reduced motion.
  The same journeys now correct missing title and both Company modes, compose
  accepted-empty/local descriptions, clear on keyboard selection, and reveal
  collapsed reversed salary/experience ranges. Repeat invalid submit, assert the
  focused input is within the viewport and both range ends describe the error;
  unrelated Description edits remain intact through the one final command.
  After a held503 retry, deliver HTTP200 with a null catalog row: require a
  recoverable error (no old diagnostic ID or successful empty status), retain
  Company/local title errors, then explicitly retry under a new gate to valid
  options. No lookup creates/replays a Job. Original header-ID checks remain.
  Native startup may include a cancelled StrictMode read: use deliberate failure
  revisions and count explicit retries relative to settled startup, rather than
  treating raw request2 as the first user retry. Clipboard delivery is captured
  by an owned browser stub; controlled receipts are not database/provider proof.
- manualEmploymentCatalog.spec.js covers native create/edit accepted-empty reads
  at320px200% forced colours/reduced motion. Require named field-associated
  guidance/no options/no error, unchanged geometry, preserved facts and exactly
  one explicit POST/PATCH/key. Edit retains its invisible selected code and returns
  native focus/unapplied Browser context; create preserves intentional no codes.
- manualFormGeometry.js measures every visible native control's viewport/form
  bounds and center hit-testing after vertical scrolling, ordinary text line
  rectangles, form/owner scrollWidth and horizontal position. Allow1px rounding
  for subpixel scroll positions; never waive actual clipping. Native option
  layout inside a select is excluded from text Range checks.
  Center each control vertically with instant scrollIntoView and inline-nearest
  alignment before measuring. Chromium's scrollIntoViewIfNeeded edge alignment
  left an enlarged Description textarea bottom at901.421875 in a900px viewport;
  centering moves that same unchanged control to278.421875–622.421875. Keep the
  bounds/hit-test assertions and1px tolerance; changing tolerance hides the
  observation problem instead of checking whether the control can be revealed.
- manualFormReflow.spec.js covers1366/760/320 at100%/200% with real28px inputs at
  enlargement, both Company modes, long suggestions/selection, optional facts and
  exact retained values. Controlled validation/duplicate/approved-unconfirmed
  reload/replay verifies long alerts, readonly fields and no automatic command.
  Its owned actual saved edit checks real nineteen-table snapshots, cancel refusal
  and native Tab return without mutations.
- manualReflowWorkflow.spec.js uses guarded actual Manual API/PG/UUID Redis/model
  worker at320px200% for all create/edit facts, date/calendar screenshots,
  native guard refusal, saved/reread fields, current document, three retrieval
  modes and real CSV. Existing recovery test runs first on its fresh owned DB;
  the new case uses relative counts. After rename, focus-return assertions must
  use the updated card name while verifying the same logical Job.
  It checks title-line/Close nonintersection at320px100%/200% and after save;
  a deterministic numeric title segment preserves the original overlap trigger.
- Reuse original desktop/narrow response-loss/dirty exits, Detail/Company/pending
  confirmation/modal/keyboard/motion cases because shared App spacing changed.
  Loaded runs enable reduce, verify served CSS and preserve other runtime owners.
- Inspect screenshots for date/control/label readability. DOM bounds alone do
  not show native input text or prove screen-reader behavior. Bigger Browser and
  other-view text-reflow audits remain separate; these forms do not prove them.

## Diagnosing overflow

Checking only documentElement.scrollWidth misses app-main scroll/clipping. Check
the actual scroll owner. Element border rectangles can all fit while long text
extends past them; inspect Range rectangles or screenshot/text wrapping. Actual
Manual titles exposed this: content scrollWidth377/client286, caused by a single
enlarged title segment even though all child element rectangles fit.
