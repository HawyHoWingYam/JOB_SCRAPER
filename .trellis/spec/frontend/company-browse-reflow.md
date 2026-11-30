# Company browse and detail reflow

## Scope and interfaces

CompaniesPage.css owns Company list/control/card/pagination presentation.
CompanyDetailModal renders one location line. Reuse current native controls,
PaginationControl, Company run projection and useModalDialog. The existing
public list parameters are status=pending|ready|all, page, page_size and optional
q; presentation does not add fuzzy search, retained Job counts or editing.
Name search sends plain text unchanged by SQL escaping. The API owns literal
case-insensitive substring matching, including percent/underscore/backslash;
see [Company name search](../backend/company-name-search.md). Retain distinct
Company UUIDs even when names repeat, and existing draft/applied-query ownership.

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
- Search input, Status select, Mode select and Run size explicitly use local
  `font-size:var(--text-sm)`. Browser native form values do not inherit the body
  font size just because their font family is shared; measured defaults13.3333px
  stayed fixed at200% root text before this rule. All four must measure14/28px.
  Preserve42px search/select and40px quantity minimums, bounded widths and native
  editing/select behavior. Do not reduce font size to fit selected option text.
- Mode's visible options are `Generate missing` and `Regenerate`; unchanged values
  remain generate_missing/regenerate_existing. Full saved-description eligibility
  and ordering stays in visible, associated mode help; Regenerate action and
  confirmation names remain complete. At320200%, the earlier238px `Regenerate
  existing` text exceeded225px available width. Shorten the redundant caption
  while preserving meaning; do not add a custom widget or infer new selection.
- Pagination base rules are imported by PaginationControl from its own shared
  stylesheet; do not redefine them globally in lazy Company or Job page styles.
  Follow pagination-reflow.md. Overrides are scoped under .companies-page. At narrow widths its
  controls stack in source order; Jump input remains flexible beside Go. Preserve
  native Enter/clamping/Previous/Next semantics and whole applied page context.
  Preserve the accepted API `total` alongside the page rows and pass it to
  PaginationControl; Company summaries must show the matching result total
  rather than the current page row count.
- Keep status labels readable with bounded/wrapped pills; colour alone does not
  communicate current execution state. Saved-description readiness and per-run
  failed/running states remain separate, as in company-run-outcomes.md.
- Terminal `.companies-run-outcome .companies-progress-header strong` uses local
  --text-lg18/36px and line-height1.4, independently from24/48px numeric progress
  and hero metrics. Full Completed With Failures wraps between complete words;
  do not reuse numeric emphasis for that multiword status or abbreviate it.
  `.companies-progress` bounds padding with min(--space-4,3vw); remove duplicate
  outcome padding that would restore32px on each side at320200%. Outcome text
  uses break-word as a fallback for long unbroken evidence. Verify actual known
  words with native Range line/bounds checks; equal scroll/client widths alone
  missed Completed splitting at48px with32px padding in a271px panel.
- Company summary cards must render `company.industry` and `company.location` in
  separate, explicitly named fields. Use `Industry unavailable` and
  `Location unavailable` independently when either value is missing; never place
  a location value in the industry slot or infer one field from the other.
- Company detail shows company.location or Location unavailable once, then current
  technical ID/status/AI Description/latest failure. No replacement category or
  inferred Company Industry/Job-count information is introduced.
- Native dialog keeps Close/Tab/Escape/background/return ownership from
  modal-interaction.md. At640px and below Company Close is a44px normal-flow
  block aligned to the end, followed by the full-width title. Remove the shared
  title's right padding only inside that Company narrow layout. Reserving Close
  width on every title line split ordinary Company at320200 while the whole
  container still passed an overflow check. Preserve native24/48px heading size
  and anywhere fallback for truly long unbroken names; do not shrink or clip.
  Desktop retains shared absolute Close clearance. Detail is read-only;
  opening/closing retains unapplied search, applied status/page/results.
- Company detail's scroll container uses6px scroll-padding-block and buttons
  scroll-margin-block so native focus/scroll reveals their4px outline+offset.
  Actual400% short-height Retry previously had a fully hittable box but clipped
  lower focus paint. Check the complete painted vertical extent against scroll
  clip bounds; keep original fonts, target sizes, keyboard and saved state.

## Validation matrix

| Trigger | Required result |
| --- | --- |
|1366/760/320;100%/200% text | Main scroll width equals client width; card/control/text bounds fit |
| Native Search/Status/Mode/Run size | Actual value font14/28px; all option text fits after padding/arrow allowance |
| Search by Enter | Explicit current q, page1; no hidden application on draft entry |
| Next / native Jump Enter | Actual page2/page1 public results and current page summary |
| Detail open→Tab/ShiftTab→Escape | Current saved facts, one location, focused Close then opener, retained draft/status/page |
| Narrow enlarged Company title | Whole ordinary words, title below44px Close, pointer hit, native24/48px; long-token fallback without overflow |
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

`companyControlTextScaling.spec.js` opts in via COMPANY_CONTROL_TEXT_API to four
consecutive fresh default3-Company canaries: dev desktop/narrow then loaded
desktop/narrow. Its12 readonly flows cover1366/760/320 at100/200% on both owners,
reusing a cohort only while all44 table digests remain equal. Assert measured
native value font, selected option text widths with padding/arrow allowance,
native Mode keyboard typeahead, spinbutton increment/decrement, real query/status/
zero/read refresh, dialog Tab/Escape/opener and later draft retention. Commands0,
page errors0, applied query unchanged by later draft. Source/mount/served hashes
must agree for loaded evidence. Rerun original3 command consumers and the4 actual
global scope flows separately on unchanged default cohorts; readonly tests do
not prove generation/retry intent by themselves. Chromium native select keyboard
behavior is platform-specific; use observed typeahead rather than assuming End/
Home commits a selection. Never relax assertion deadlines to hide that difference.

Company lifecycle contracts read JOB_INTELLIGENCE_TEST_DATABASE_URL, guard the
_test suffix before connect/DDL, create PostgreSQL vector/pg_trgm extensions and
drop test tables during fixture teardown. Empty contract DB tables after passing
are expected teardown, not proof that these contracts used SQLite or were skipped.

Run full frontend/lint/build and relevant PG lifecycle contracts, inspect real
narrow default/enlarged/forced renders, compare explicit shared Company/run/item/
settings/outbox readonly snapshots, preserve other runtime owners and clean exact
owned resources. Scoped Chromium/text sizing is not whole-product WCAG/AT/zoom
conformance. No real provider call is needed to validate this presentation.

companyListIdentityRecovery.spec.js also checks actual ready Company headings
with expectWholeWords over the existing six layouts/devbuild owners, plus the
exact font and modal overflow. A controlled long-name delivery changes only
displayed name on an actual row; its real source/Description stays intact. Native
Close remains focused when background focus is attempted, sole-control ShiftTab
wraps, scrolling saved content then Tab reveals Close, pointer Close returns to
the exact card and later draft remains. The ordinary-word original320200failure
must be retained separately from legitimate unbroken-token fallback.

`companyRunHeadingReflow.spec.js` opts in via COMPANY_RUN_HEADING_API to four
consecutive populated canaries, reused only in read-only phases. Twelve flows on
dev/served loaded1366/760/320 x100/200% assert every known header/summary/mode word
stays on one line and inside its text box, terminal18/36px and summary14/28px,
warning tone and complete label. Native list/item503, GET retry, actual query,
saved description/failure, later draft and modal Close→Copy diagnostic ID→Retry
company list→Close keyboard cycle preserve all44 table digests and0commands.
Read-error dialogs have additional controls; do not assume Tab returns directly
to Close. Narrow200% additionally checks forced colors and detail return.
Original populated item-scope flows assert running100% remains24/48px; global
Generate/Regenerate consumers assert Completed18/36px in one line and retain
their original frozen membership and exact payload checks.

## Wrong versus correct

Wrong: keep flex-basis:12rem and flex-wrap:wrap after switching the row to column;
its children grow vertically and wrap into new horizontal columns.

## Scenario: saved generated-description update evidence

### 1. Scope / trigger

CompanyDetailModal displays the saved Company description and its update time,
separately from list freshness, Company metadata and latest run outcomes.

### 2. Signatures

`company.ai_description_updated_at: ISO datetime | null` already comes from the
accepted list row. `hasCompanyAIDescription(company)` decides usable saved content;
`getDateEvidencePresentation(value)` supplies validated dateTime/absolute evidence.
No additional detail request or API field is needed.

### 3. Contracts

- With usable saved content, render `Saved description updated:` and a semantic
  time carrying the exact supplied string and complete absolute date/clock/zone.
  Explicit offsets use the established HKT minute display; naive clocks state
  timezone not supplied. Reuse validation rather than Date's rollover parsing.
- Missing/invalid time renders `Saved description update time unavailable.`
  No usable saved content means no saved-time label. Never substitute Company
  created_at/updated_at, latest run completion or client read time.
- Retain saved content/time through queued/running/failed replacement and pending/
  failed list reads. Successful accepted list refresh supplies matching new content
  and time; existing modal identity, native focus and independent retry remain.
- `.company-description-updated` uses wrapping native --text-sm text with local
  secondary color. No clipping, color-only state, tooltip-only time or relative
  timer. This field records saved output update, not source verification or expiry.

### 4. Validation / error matrix

| Condition | Result |
| --- | --- |
| Saved content and valid offset timestamp | Exact time datetime plus HKT absolute display |
| Valid naive clock | Preserve clock, explicitly unknown timezone |
| Missing/invalid/impossible timestamp | Time unavailable; no time element |
| Empty/BOM/whitespace content with supplied timestamp | Existing missing-content explanation; no saved-time claim |
| Failed regeneration or list delivery | Prior content/time retained; separate failure/retry |
| Successful replacement and accepted reread | Its own new supplied timestamp |

### 5. Good / base / bad

Good: failed regeneration leaves the saved description and earlier update time
visible. Base: legacy saved content with null time states time unavailable.
Bad: label Company metadata updated_at as AI generation time, or change the saved
time when a list GET finishes.

### 6. Required tests

CompanyDetailModal component cases cover supplied offsets, naive/date-only values,
missing/invalid/impossible input, empty content, misleading metadata timestamps,
retained failed/pending reads and new matching evidence without focus loss.
`companyDescriptionUpdateEvidence.spec.js` opts in via COMPANY_DESCRIPTION_TIME_API
to four consecutive fresh owned canary ports: dev desktop/narrow then loaded
desktop/narrow. Each requires an empty Company cohort and creates one Company.
The existing generation command selects globally; a Company list query is not a
run-selection filter. Assert actual create/generate/failed regeneration/replacement,
saved time matching public GET, native modal recovery/return/draft, 14/28px full
text and unchanged44-table read-window digests. Production API/PostgreSQL/services
remain real; external LLM output and selected503 delivery are controlled.
The wrapper company_description_update_smoke_api adds only read-only digest state;
base Company fixture's optional company_seeds keeps its original3-row default.
Run original success/capability-rejection/retry/partial consumers on that default.

### 7. Wrong / correct

Wrong: `new Date(company.updated_at)` presented as last AI generation.
Correct: validate only `company.ai_description_updated_at` through the shared
evidence utility, retain absence and display it with its saved content.
Correct: reset the column's wrapping/child basis and verify actual scroll/text
bounds, then complete real query/paging/modal/return and generation consumers.
