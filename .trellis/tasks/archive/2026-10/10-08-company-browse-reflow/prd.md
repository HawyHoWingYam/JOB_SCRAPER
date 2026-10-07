# Company browsing and detail reflow

## Goal and evidence

Improve the real Company browse→filter/page→inspect→return journey under the
active autonomous goal and accepted851-line recommendations7.3/7.4/15.1/15.4.
Root measured loaded3000 public Companies reads: main scroll/client widths
1265/1138 at1366px200%,897/760 at760px200%,396/320 at320px100%,459/320 at320px200%.
The existing card minimum300px, unshrinkable card/status/filter content, inherited
rem padding/field widths and pagination group overflow the view. Both modal-company
and modal-location render the same location/unavailable text at CompanyDetailModal.jsx:28–29.
The detail is read-only; current names/status/ID/Description/failure semantics are authoritative.

## Requirements

- Named search/status/mode/run-size/web-search/refresh controls, cards, status labels
  and pagination fit1366/760/320 at100%/200% text; text remains readable and focus
  and hit targets remain visible without requiring horizontal content scrolling.
- Search stays explicit; status filtering and pagination keep their current API
  semantics. Inspect/close preserves query drafts, applied status/page/results;
  no generation/retry/refresh mutation is added by presentation.
- Show the actual location or unavailable message once in Company detail, retaining
  saved Description, technical ID, status and latest-failure context.
- Existing actual description generation, failed/capability rejection/retry/new-ID
  ownership and partial-read recovery remain complete workflows.
- Use scoped Company CSS rather than changing shared pagination/other routes.
  Preserve native modal keyboard/background/close/return behavior.
- Verify actual shared and owned API/PG reads, appropriate frontend/backend gates,
  final loaded sources/health, preserved other owners/data and exact owned cleanup.
  Record local commits, parent coverage, child archive/issue and session progress.

## Acceptance

- [x] Original loaded overflow/duplicate failures are reproduced with causal evidence.
- [x] Real browse/filter/page/modal/return and native narrow enlarged fields/actions
  pass at all named sizes; current saved facts and returned context remain intact.
- [x] Existing real Company generation/retry/partial-outcome/read recovery pass;
  controlled provider/read-failure scope is stated precisely.
- [x] Full frontend/relevant backend/loaded gates, root review/spec/runtime and scoped
  cleanup pass; local work/archive/issue/parent/journal records are complete.

Standing user authority covers root choices, planning/start, code/tests/local commits.
Security excluded; no shared writes, provider calls, speculative Company counts/
industry or new Company editing feature. Ten unrelated tasks preserved.
Read-only scout attempt rejected by cumulative thread limit; root performs bounded exploration.
