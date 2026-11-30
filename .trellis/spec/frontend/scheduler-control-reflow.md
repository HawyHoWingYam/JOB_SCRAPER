# Scheduler control reflow

## Scope and ownership

Apply this contract to the Scheduler board and Task Control wizard, including
expanded Automations, all authoring stages, server reviews and result receipts.
The board/wizard authority contracts remain in
[Board UI](./task-control-board-ui.md) and
[Wizard UI](./task-control-wizard-ui.md).

`App` owns the visible `main#main-content` and skip-link destination. The wizard
uses `<section className="wizard-main" aria-label="Task setup and review">`.
Keep its existing step/result heading refs and focus effects. The
[HTML main element contract](https://html.spec.whatwg.org/multipage/grouping-content.html#the-main-element)
allows at most one visible main; a nested main also creates ambiguous main-role
selection in browser tests.

## Responsive presentation

- Bound flex/grid children with `min-width: 0` and `max-width: 100%`, including
  headers, actions, fieldsets and scope rows. Bound nested horizontal padding
  with `min(1rem, 3vw)` so enlarged text retains useful content width.
- Progress, intent/field grids and summary/review pairs use rem-based auto-fit
  minima bounded by `100%`. Columns collapse when enlarged text needs room.
- Ordinary labels and summary values use normal word wrapping. Technical
  fingerprints/references may use `overflow-wrap: anywhere`; do not apply that
  rule to ordinary category names or schedule values.
- Native text inputs, selects and textareas explicitly use inherited font
  family, `var(--text-sm)`, a 1.5 line height, a bounded width and a 44px minimum
  height. The token renders at 14px with normal root text and 28px at 200%.
  Native button labels also scale and retain a 44px minimum height. Checkbox
  and radio hit areas remain their existing containing labels.
- At widths up to 600px, wizard actions follow normal document flow. Preserve
  step/result focus without a sticky action bar covering the long form. Keep
  all fields, button text and live summary content.
- Apply the same normal-flow actions at viewport heights up to600px. Actual
  browser200% produces640×450: a width-only rule left the sticky action footer
  covering a natively scrolled/focused Edit configuration control. Keep the
  footer in flow for short viewports without adding JS resize/focus behavior.

## Interaction and server contracts

CSS and landmark repairs must preserve Source-qualified classification IDs,
OfferToday's one-root selection, server-owned workload/readiness, exact drafts
after reload, return Source, existing keyboard/history behavior and result
focus. Do not change request construction, cron/timezone, lifecycle states,
confirmation tokens, fingerprints, busy guards or command ownership.

The actual-data browser harness allows GET reads and only
`POST /api/automations/reviews`. The existing Automation review service produces
a preview/fingerprint without writing an Automation. No dispatch, create,
update, pause or resume is permitted against the public service in this harness.
The controlled fixture exercises those command interfaces separately.

## Validation matrix

| Condition | Required result |
|---|---|
| 1366/760/320px at 100% or 200% root text | No main/local text overflow or split ordinary words |
| Native text/select/button controls | 14/28px text; at least 44px high |
| Board or any wizard stage/result | Exactly one visible main |
| Each actual Source, selected scope, reload | Exact Source-qualified scope and configuration retained in server review |
| Keyboard Edit configuration / successful receipt | Existing step/result heading receives focus |
| Controlled save / dispatch | Exact reviewed configuration or token/fingerprint; one dispatch and correct Task link |
| Failed/stale review or busy/cancelled command | Existing recovery and command fences retained |

## Cases and common mistakes

- Good: a long real category label wraps between words within its scope row at
  320px/200%, while the native value remains 28px.
- Base: desktop keeps the existing board and authoring content in responsive
  columns; ordinary Sources and server facts retain their exact meaning.
- Bad: a fixed column or intrinsic flex width pushes the main to 363/377px;
  arbitrary word breaking masks the layout problem; a native select stays at
  its browser-default 13.333px despite enlarged root text.
- OfferToday radios appear only after selecting `Choose one major category`.
  Tests must perform that user choice rather than assume the initial null
  scope already renders root radios.

## Required verification

`frontend/e2e/schedulerControlReflow.spec.js` runs six actual-data and six
controlled cases over the six layouts. Each actual-data case traverses all
three Sources through Board, intent, selected scope, configuration/reload,
review, keyboard editing and return. Each controlled case covers expanded
configuration, reviewed edit/save, receipt, Run now confirmation, accepted
receipt and exact Task handoff.

`SCHEDULER_CONTROL_READ_API` explicitly enables the public read/review journey.
`SCHEDULER_CONTROL_EVIDENCE_DIR` optionally saves phase geometry/screenshots and
actual delivered JSON. Existing `scheduler/workflow.spec.js` supplies five
additional controlled browser journeys. Run the same 17 distinct cases against
development and the currently loaded frontend; repeated runs are corroboration.
Keep browser presentation/controlled commands separate from actual database
write or worker coverage. Root-text enlargement is not browser zoom or a
screen-reader audit.

Run relevant Task Control component tests, the full frontend suite, lint and
build. Verify mounted/served sources and the API proxy, shared data and original
runtime owners; remove only owned temporary test configuration/server resources.

## Wrong and correct

```css
/* Wrong: narrow labels are split and native values do not enlarge. */
.wizard-summary dd { overflow-wrap: anywhere; }
.control-field select { font-size: 13px; }

/* Correct: pairs collapse before ordinary words need to break. */
.wizard-summary dl div {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 7rem), 1fr));
}
.wizard-summary dd { overflow-wrap: normal; }
.control-field select { font-size: var(--text-sm); min-width: 0; }
```
