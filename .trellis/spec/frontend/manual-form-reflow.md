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
- Native modal containment/return remains in modal-interaction.md; submitted and
  unsent saves remain in manual-job-save-recovery.md. Reduced motion still stops
  decorative effects while keeping pending/status feedback visible.

The [W3C reflow explanation](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)
describes320 CSS px without lost functionality/two-directional scrolling for
ordinary content. [Text resizing](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html)
addresses enlarged text. Tests here measure particular Chromium forms at320px
and root200% text; they do not establish full browser zoom or WCAG/AT conformance.

## Verification

- manualFormGeometry.js measures every visible native control's viewport/form
  bounds and center hit-testing after vertical scrolling, ordinary text line
  rectangles, form/owner scrollWidth and horizontal position. Allow1px rounding
  for subpixel scroll positions; never waive actual clipping. Native option
  layout inside a select is excluded from text Range checks.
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
