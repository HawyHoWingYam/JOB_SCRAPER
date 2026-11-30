# Editable field boundaries

## Scope and interface

Use this contract when editing shared native form styles or page-specific
input/select/textarea overrides. Empty Settings model fields measured only
1.2344627589839328:1 border/adjacent contrast; their fill was1.0565545655757866:1.
Browser's `.highlight-select` override measured1.7264182778814945:1.

```css
--color-input-border: #788596;
--color-input-border-hover: #a0aab9;
input:where(:not([type="checkbox"]):not([type="radio"])), select, textarea {
  border-color: var(--color-input-border);
}
```

Keep decorative `--color-border` separate. Premium controls, Manual fields and
Task wizard overrides use the shared field token. `.highlight-select` uses the
opaque existing accent. Don't brighten every panel to identify an editable area.

## Contracts

- Named enabled form boundaries meet the3:1 adjacent-background evaluation
  target in default, hover and keyboard focus. Normal field text meets4.5:1.
  Compare unrounded computed colors with ancestor surfaces composited in order;
  translucent border painting also includes the field fill beneath it.
- Keep the shared input rule low-specificity. Unwrapped chained `:not` selectors
  outrank Manual's class-plus-focus rule, leaving its border unchanged on focus
  after that component removes the global outline. Keep the `input` type outside
  `:where` so this rule ties and follows the original native input rule, while
  remaining weaker than component classes. Wrapping the entire selector has
  zero specificity and loses to the original input border. Preserve the visible
  blue focused border. A passing default border is not proof of focus.
- Native keyboard focus has either a contrasting unobscured outline or a
  visibly changed contrasting border. Preserve current field values and all
  selected values in multiple-select controls through default/hover/Tab states.
- Retain native forced-color adjustment and inactive-control exceptions. This
  rule doesn't customize native checkbox/radio states. Evaluate meaningful
  component-identification information, not every decorative/labelled-button
  boundary. A sufficiently visible labelled button need not have a3:1 border.
- Manual's12px SVG chevron has a fixed `#a7afbc` stroke. Its forced-color white
  surface measured2.2102343644370213:1 arrow contrast. In forced colors restore
  `appearance:auto; background-image:none` for `.add-job-select`; keep native
  adjustment, dimensions, values and multiple selection. Normal SVG arrows
  retain their current right12px inset and36px text padding. The scoped test
  supports this confined decoration explicitly; arbitrary field images remain
  unsupported. A blanket background-image:none assertion misclassified it.
- CSS changes no field validation, readonly/disabled lock, payload/key, draft,
  applied scope, test/save/dispatch or focus-return ownership. Existing dimensions
  and native editing remain; single-line native content can scroll internally.

## Validation matrix and evidence boundaries

`editableFieldContrast.spec.js` names AI Settings, pacing, Companies, AI filters,
Task wizard, Manual create/edit and Job Browser fields. It reads four border
edges, text, ancestor layers, focus changes/outline clearance, all selected values,
viewport/main bounds and center hit testing at1366/760/320 and100%/200% root text,
plus320200 forced colors. Its API responses and receipts are controlled. Exact
explicit Manual POST/PATCH/key, editable Search draft/return and reviewed-only
Task settings are asserted independently of visual measurements.

Use `trackedRouteOwner` for these controlled handlers, including adapters for
existing fixtures. Let pending fetch/fulfill work finish before unrouteAll; a
raw unrouteAll(wait) during cancelled reads caused a120s pilot teardown timeout.
Declare all actual reads (including Company's current-run null response) and
stop mounted polling with about:blank after recording the completed flow,
before tracked cleanup. Explicitly accept the failed Manual draft's own exit
guard after evidence is recorded; direct cross-document exit can stall dirty
failure teardown. Changing only the route owner did not fix that pilot.
Keep original causal logs and distinguish harness failures from product defects.

The task-owned fresh runner exercises unchanged `freshNonAIJourney.spec.js` on
individually new PostgreSQL test databases. It proves actual bootstrap/core
routes, explicit create/edit, browse/detail/return/reload/CSV, all-table read-phase
equality and cleanup, without external workers/providers or production startup
orchestration. Controlled geometry doesn't substitute for this backend evidence.

Screenshots and computed colors are scoped Chromium evidence. Root-text200% is
not browser zoom; these tests do not establish real AT, touch/soft-keyboard or
whole-product WCAG conformance. Keep U038–U041/R10 broader acceptance open.

## Examples

Good: readable neutral field borders over actual rendered dark surfaces, with
Manual's existing blue focus retained. Base: system colors and native editing.
Bad: change the subdued panel token globally, or let a more-specific shared rule
erase a component's focus border while a contrast-only test still passes.

[W3C non-text contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)
defines required identification cues, adjacent surfaces and inactive exceptions.
The standard is an evaluation target, not a conformance claim from these tests.
