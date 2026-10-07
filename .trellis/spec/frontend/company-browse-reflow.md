# Company browse and detail reflow

## Scope and interfaces

CompaniesPage.css owns Company list/control/card/pagination presentation.
CompanyDetailModal renders one location line. Reuse current native controls,
PaginationControl, Company run projection and useModalDialog. The existing
public list parameters are status=pending|ready|all, page, page_size and optional
q; presentation does not add fuzzy search, retained Job counts or editing.

## Executable layout contracts

- Company cards use repeat(auto-fill,minmax(min(100%,19rem),1fr)): narrow containers
  fit, while enlarged fonts raise the minimum and reduce columns. Do not retain
  a fixed300px minimum inside a294px content container.
- Hero/cards bound padding by3vw; native field padding is bounded separately.
  Give hero/search/action/card children min-width0. Wrap real names/locations and
  labels; keep native enlarged fonts and controls rather than hiding overflow.
- Filter rows wrap in row layout; labels/selects/run-size stay within their own
  available width. At640px and below switch filter/card groups to column and reset
  flex-wrap:nowrap and flex:0 1 auto for their row-basis children. Keeping both a
  large row flex-basis and column wrapping created new sideways columns after the
  first fix, despite a correct flex-direction:column declaration.
- Pagination overrides are scoped under .companies-page. At narrow widths its
  controls stack in source order; Jump input remains flexible beside Go. Preserve
  native Enter/clamping/Previous/Next semantics and whole applied page context.
- Keep status labels readable with bounded/wrapped pills; colour alone does not
  communicate current execution state. Saved-description readiness and per-run
  failed/running states remain separate, as in company-run-outcomes.md.
- Company detail shows company.location or Location unavailable once, then current
  technical ID/status/AI Description/latest failure. No replacement category or
  inferred Company Industry/Job-count information is introduced.
- Native dialog keeps Close/Tab/Escape/background/return ownership from
  modal-interaction.md. Long titles wrap with existing Close clearance. Detail is
  read-only; opening/closing retains unapplied search, applied status/page/results.

## Validation matrix

| Trigger | Required result |
| --- | --- |
|1366/760/320;100%/200% text | Main scroll width equals client width; card/control/text bounds fit |
| Search by Enter | Explicit current q, page1; no hidden application on draft entry |
| Next / native Jump Enter | Actual page2/page1 public results and current page summary |
| Detail open→Tab/ShiftTab→Escape | Current saved facts, one location, focused Close then opener, retained draft/status/page |
| Owned partial failure at320200 | Retained saved Description and actual failure/readable status, including forced colors |
| Generate / rejected409 / retry / partial | Existing exact command/new-ID/provider/retained-data contracts remain |

## Required evidence

companyBrowseReflow.spec.js uses actual public8000 GETs through loaded frontend
proxy backend-api:8000 for all25-card page/query/detail-return flows at three
widths and both text sizes. Assert every browser API request is GET; continue
its original lifecycle. The owned saved-failure case and original loaded read
recovery relay actual owned API responses at the browser's original URL; direct
API requests use explicit owned target URLs. Match the selected proxy and source
hashes before claiming loaded-owner evidence.

Original companyDescriptionWorkflow.spec.js relative API requests require its
owned Vite proxy for the three real generation/retry/partial flows. Do not run
those relative test-control requests against the shared frontend8000 proxy.
Only external LLM output and selected delivery failures are controlled; production
PostgreSQL/API/services and persisted run/item/Description assertions are real.

Company lifecycle contracts read JOB_INTELLIGENCE_TEST_DATABASE_URL, guard the
_test suffix before connect/DDL, create PostgreSQL vector/pg_trgm extensions and
drop test tables during fixture teardown. Empty contract DB tables after passing
are expected teardown, not proof that these contracts used SQLite or were skipped.

Run full frontend/lint/build and relevant PG lifecycle contracts, inspect real
narrow default/enlarged/forced renders, compare explicit shared Company/run/item/
settings/outbox readonly snapshots, preserve other runtime owners and clean exact
owned resources. Scoped Chromium/text sizing is not whole-product WCAG/AT/zoom
conformance. No real provider call is needed to validate this presentation.

## Wrong versus correct

Wrong: keep flex-basis:12rem and flex-wrap:wrap after switching the row to column;
its children grow vertically and wrap into new horizontal columns.
Correct: reset the column's wrapping/child basis and verify actual scroll/text
bounds, then complete real query/paging/modal/return and generation consumers.
