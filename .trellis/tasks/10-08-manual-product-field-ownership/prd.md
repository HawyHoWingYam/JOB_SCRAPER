# Preserve Manual fields across product reads

## Evidence / user value

Recommendation3/11/19 and the preceding Detail delivery require saved field values
to remain readable. Root traced real code: similarity recommendations include
Manual types from assignments but their schema rejects types when Source projection
is unavailable; AI-ranked targets omit types. Manual Entry intentionally has no
Source projection. Search drops numeric salary from its card contract and Browser
renders no salary. Pending Manual experience is stored but detail hides it behind
AI enrichment; a not_specified level also hides real numeric bounds in the shared
formatter. Scouts could not run because of the thread limit; root audit only.

## Requirements

- Both real Related result paths expose target origin and correct Employment Types,
  retain Source availability truth, and allow Manual types without a fake projection.
  Genuine Source-unavailable types still fail contract validation.
- Browser returns persisted structured salary and displays it using the same
  formatting contract as detail: zero, actual currency, genuine text/units and
  one-sided bounds. Missing pay stays explicit; no invented period.
- Pending Manual numeric experience is readable as manually entered facts before
  AI has run. Explicit numeric bounds take precedence over not_specified level;
  retain existing source AI gates and enrichment's operator-bound protections.
- Preserve ranking/order/reasons/scores, search/parser/retrieval/CSV contracts,
  mutation recovery, saved edit/Browser scope and keyboard/narrow behavior.
- Reproduce public PG failures and verify create/read/filter/export/edit/Related
  review/reload across actual database/API/browser, no writes during pure reads.

## Acceptance

- [x] Actual PG/public Related similarity failure and AI missing types reproduced.
- [x] Numeric salary and Manual experience have causal frontend/API regressions.
- [x] Public flows, exact read-only snapshots, filters/CSV/edit and narrow browser pass.
- [x] Full applicable gates, source/health/owner preservation, owned cleanup and root review pass.
- [x] Specs, local commits, child archive, parent coverage and journal recorded.

Standing autonomous user authorization covers choices/task/implementation/commits.
No security work, push, issue closure or parent/goal completion. No DB schema change,
new provenance/evaluation/cost system, provider call or model/cache requirement.
