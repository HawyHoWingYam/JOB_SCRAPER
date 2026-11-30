# Shared pagination and narrow control reflow

## Scope and interface

PaginationControl.jsx owns Previous / numeric Jump / Go / Next, draft clamping,
loading and optional single-page hiding. Its imported PaginationControl.css owns
shared base presentation for JobBrowser and CompaniesPage. Keep the existing
page/totalPages/totalItems/summaryText/isLoading/onPageChange interface and
native numeric/Enter semantics. CSS changes do not change query or route state.

## Contracts

- Base .pagination/.pagination-controls/.pagination-jump definitions belong in
  PaginationControl.css, not duplicated global rules in lazy page styles. Loading
  Companies then Jobs or the reverse must produce the same shared pager layout.
  Company overrides remain under .companies-page; its unrelated run pager stays.
- At1366/760/320 and100%/200% root text, all controls/summary fit their own region,
  main scrollWidth does not exceed clientWidth, ordinary words remain intact and
  complete labels are visible. Do not use hidden overflow or smaller text as a
  repair. Bound pager padding by3vw and jump gap by8px; allow zero minima/wrapping.
- At760px and below the pager summary and control group stack. At640px and below
  controls stack in native source order with nowrap on that column. Jump input
  remains flexible beside Go; it inherits14/28px via --text-sm and grows with rem
  width. Native controls are at least44px as this local usability target.
- Preserve numeric input label/min/max/inputMode, Enter/Go clamping, same-page
  no-op, Previous/Next boundary and loading disabling. Do not add automatic search
  or reinterpret a draft mode when paging current successful results.
- Custom Enter respects [composition-owned input keys](./keyboard-composition.md)
  before clamping or dispatch;229 boundary input remains a draft.
- Job paging uses committed applied_scope/retrieval_mode/page_size and requests
  include_facets=false. Server-returned applied_scope is canonical: initial raw
  empty strings become null fields on successful application. Compare page
  requests/results with that canonical authority, not raw initial draft syntax.
- Company paging retains applied q/status/page/successful rows and unapplied
  draft, and native detail/Close/return semantics from company-browse-reflow.md.
- Crawl .crawl-task-chip uses min-width:0/max-width:100%, normal whitespace and
  wrapping inside its existing card. Keep full normalized metrics and known
  ordinary words; preserve task status/identity/filter/detail/audit/lifecycle.

## Validation matrix

| Trigger | Required evidence |
| --- | --- |
| Six viewport/text layouts | Main and pager/chip bounds, text Range/known-word lines |
| Paging despite unapplied text/mode | Exact canonical applied scope/mode/size, rows/summary, no facets refresh |
| Jump Enter/Go beyond last page | Explicit clamped last page/value; Next disabled; same-page Go no read |
| Company→Jobs→Company lazy loads | Same native pager layout and actual Next/Jump in forced colors |
| Actual saved Crawl tasks | Current labels, filter, direct identity, audit and return/refresh via reads |
| Controlled helper/continuation | Original explicit commands, pending/error/retry and reviewed draft unchanged |

## Required tests

narrowControlReflow.spec.js uses explicit public8000 read-only opt-in. Continue
original browser requests with guards: GET plus exact read-query POST jobs/search
and jobs/search/facets; no actual shared mutation. Measure full label Range and
known-word lines, owner/main width, native font, focus and center hits, then actual
query paging/draft/summary and saved task audit/filter/return. Its shared-style
case checks forced colors/reduced motion and lazy order. Reuse original public
Company browse/Crawl read tests and controlled recovery/continuation separately.

Existing PaginationControl5/Job/Company/Crawl component regressions, fullfrontend,
lint/build and actual loaded sources/proxy must pass. Compare explicit actual
PostgreSQL read-only full-row digests and original runtime owners, clean owned
Vite/config and retain scoped screenshots. This is Chromium/root-text evidence,
not whole-product WCAG/AT/browser-zoom conformity or full backend-suite evidence.

## Wrong versus correct

Wrong: duplicate global .pagination rules in both lazy pages and leave one nowrap
row wider than the narrow content, or compare raw request draft to normalized
server applied_scope and call null normalization a changed query.
Correct: one component-imported stylesheet with source-order narrow controls,
bounded flexible input, and page assertions against canonical applied_scope.
