# Composition-owned input keys

## Scope and signature

Custom text/number input keydown actions use
`isComposingKeyEvent(event)` from `utils/keyboardComposition.js` before changing
application state or calling preventDefault. It accepts React synthetic or native
keyboard events; inspect `event.nativeEvent || event`.
Shared modal document keydown uses the same predicate; native cancel association
and bounded suppression follow [modal interaction](./modal-interaction.md).

## Contract

Return immediately for native isComposing or keyCode229. React's synthetic
keyboard event does not expose every native composition property directly.
Composition start/end can surround keydown in either order, so isComposing alone
misses229 boundary events. See [MDN's IME keydown guidance](https://developer.mozilla.org/en-US/docs/Web/API/Element/keydown_event#keydown_events_with_ime).

SearchBar must not invoke replace/edit while confirming composed text. Manual
Company combobox must not change its active descendant or choose a suggestion
while moving/confirming IME candidates. Pagination must not clamp/dispatch a
composition-owned Enter. Do not prevent default for these keys: preserve native
IME processing. Do not defer an Enter or automatically submit at compositionend.
The next ordinary explicit key retains existing application semantics.
For modal Escape, skipping custom keydown alone does not cover browser cancel.
Prevent that separate cancel's default dismissal through the bounded modal owner
while preserving native IME key processing and later explicit closure.

Keep onChange, Company300ms debounce/current-query cancellation, native form
submission, pending/readOnly, focus, storage/save and request ownership intact.
This guard adds no composition state or timer. It does not pause lookup reads.

## Validation matrix

| Event | Application behavior |
| --- | --- |
| isComposing=true | No custom key action or preventDefault |
| isComposing=false/keyCode229 | Same, including composition boundary |
| Ordinary Enter | Existing search/save-layer or paging action |
| Ordinary Company arrows/Enter | Existing active option and selection |
| Busy/readOnly input | Existing flight guard/field locks |

## Tests

JobBrowser.test covers replace/edit exact Chinese final text, preserved applied
layer/session/history/hash during composition and one subsequent submitted read.
ManualCompanySearchRecovery.test covers POST/PATCH Company arrows, retained active
option, no premature choice/save, native focus and ordinary continuation.
PaginationControl.test covers retained out-of-range draft until explicit clamp.

imeKeyboardOwnership.spec uses explicit IME_NATIVE_API at owned8027 and trusted
Chromium CDP imeSetComposition/dispatchKeyEvent. Development and fresh production
build check1366/760/320 at100%/200%, including narrow system colours/reduced motion.
Assert actual isComposing/229/trusted/defaultPrevented values, Chinese search/edit,
session reload, applied paging/CSV, one explicit POST/PATCH with distinct Company
selection and keys, saved reread and full-row digest parity. Scope option queries
to the Company listbox: native select options also have role=option. Capture/reset
event buffers at logical stage boundaries; SPA links preserve the page buffer.
GET Job Detail has flat company_name/company_id, not a nested company object.

Protocol composition is not proof of OS IME candidate UI, Safari/Firefox or AT.
Numeric inputs are verified for229 boundary behavior, not universal composition
support. Native implicit form submission remains browser-owned.

## Wrong and correct

Wrong: `if (event.key === 'Enter') onSubmit()` or only checking React
`event.isComposing`. Correct: early shared native-event composition check, then
the unchanged custom key action. Good: confirm Chinese text, then explicitly
press Enter to search. Bad: use a timeout to guess whether Enter confirmed text.
