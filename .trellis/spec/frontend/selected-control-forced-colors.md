# Selected controls in forced colors

## Scope

Current-page navigation, Scheduler Source tabs and Wizard pressed choices need
visible state identification after the native user palette replaces author colors.
Retain `aria-current`, `aria-selected` and `aria-pressed`; semantic state alone
does not give sighted operators a visible selected cue.

## Current contracts

- Sidebar's existing3px `.active-indicator` uses a real3px solid border as well
  as its original background. Native forced colors painted the original marker
  and its composed parent white at1:1; the border becomes visible system text.
  Preserve its width/height, placement, layout, rail-only reveal and focus owner.
- Under `@media (forced-colors: active)`, underline the selected Source tab's
  `strong` label and Wizard `button[aria-pressed="true"]`, offset `.2em`.
  Use `text-decoration-color:ButtonText` to name the native button palette color.
  The Source helper metric remains ordinary text. Underlines change no target
  dimensions and remain distinct from the independent keyboard-focus outline.
- Keep `forced-color-adjust:auto`. Author selected/unselected backgrounds and
  borders were identical after actual Chromium adjustment. Don't force the
  original dark palette back or use a background-only selection marker.
- Preserve labels, current Source/hash, draft binding, storage/reload, review
  fingerprints and command ownership. Preference changes never authorize a
  save/dispatch. Native Enter/Space still activates the existing button handler.
- These CSS rules cover the declared surfaces. Other current-step/control/state
  indicators require their own rendered evidence before a complete inventory claim.

```css
.active-indicator { border-left: 3px solid var(--color-primary); }
@media (forced-colors: active) {
  .board-source-tabs button[aria-selected="true"] strong,
  .task-control-wizard button[aria-pressed="true"] {
    text-decoration: underline;
    text-decoration-color: ButtonText;
    text-underline-offset: .2em;
  }
}
```

Good: an actual system-colored identifying border/text cue, with independent
focus. Base: current native state/handler and dark author palette. Bad: retain
only a background rectangle or infer visible selection from ARIA alone.

## Verification

`e2e/selectedControlForcedColors.spec.js` records current Scheduler, all three
Source selections, listing/detail intent and all/selected scope. Development and
build run1366/760/320px ×100/200% root text ×normal/light-forced/dark-forced colors:
36 workflows and288 selected/unselected pairs. Measurements compose ancestor surfaces,
read marker borders/text-decoration, text contrast, native focus outline and
target/viewport bounds. Source/intent/scope switch through keyboard activation;
preference changes and reload preserve the draft without mutation. Review,
one explicit Automation save/refetch and one explicit plan consumption/receipt
retain exact configuration/fingerprint/token. These APIs are controlled fixtures.

Original field/Scheduler/keyboard consumers and an owned actual fresh PostgreSQL
Manual/non-AI journey supply separate regression evidence. Fresh bootstrap replaces
production background startup; no collection/model/provider worker is exercised.
Root text sizing is not browser zoom. Chromium forced-color emulation is not a
real OS palette, actual screen reader, mobile keyboard/touch or WCAG conformance.
Keep U038–U041/R10 and human/production proof residuals open.

## Causal and harness boundaries

The first original case captured actual invisible cues, then failed a driver's
incorrect assumption that toggling back to listing implied all-category scope.
Select All explicitly; do not change product defaults to satisfy a driver.
The second original case completed review/save/dispatch and failed only the
seven named cue assertions. Retain both records and distinguish their failures.
The current cue matrix passes with original interaction assertions intact.

Chromium exposed the initial underline's author color through
`getComputedStyle(...).textDecorationColor` while forced painting used black.
The new direct color check therefore falsely failed light-theme cases; retained
screenshots show black text/lines. Specify the existing system `ButtonText`
color explicitly so computed measurement and native painting use the same
declared palette. Don't infer a rendered contrast defect from an unadjusted
computed color alone. The interrupted expanded run and its two120s failing-case
teardown timeouts are retained. Explicitly handle owned exit dialogs and bound
about:blank teardown; successful final workflows require no weakened assertions.

Use tracked route ownership and record receipts before leaving for about:blank
to stop mounted polling. Screenshots must show the named cue; a route change can
reset main scroll even when its selected tab remains in the DOM.

[W3C CSS forced-color adjustment](https://www.w3.org/TR/css-color-adjust-1/#forced-colors-properties)
describes replaced color properties. [W3C use of color](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html)
explains additional shape/text cues; neither reference proves conformance here.
