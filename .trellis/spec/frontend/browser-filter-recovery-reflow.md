# Job Browser filter compatibility, local search and reflow

## 1. Scope and trigger

Apply to `FilterPanel`, `FilterSelectorCard` and JobBrowser-owned filter styles.
The actual product uses contextual Source Classification and Employment facets;
Skills enter through Dashboard drilldown or route/applied-scope state. There is
no independent Skills page to redesign. Keep layered search authority in
[Job Browser Search](../backend/job-browser-search.md).

## 2. Signatures

```javascript
FilterPanel({ filters, filterOptions, onFilterChange, isLoading,
  isFacetsLoading, facetsError, onRetryFacets, expanded, onToggle, ... })
CheckboxFacetSelector({ title, options, selectedIds, onChange, disabled })
HierarchyFacetSelector({ title, options, selectedIds, onChange, disabled,
  groupBySource })
countPendingQueryChanges(appliedQuery, draftQuery) -> number
queriesAreEqual(left, right) -> boolean
```

Actual `POST /api/jobs/search/facets` Employment options use
`{id: "full_time", label: "Full-time", count: 1761, ...}`. The schema has no
`code` member: `JobSearchFacets._employment_type_options()` supplies
`id=item.code`. Legacy `GET /api/jobs/filters` metadata uses `{code,label,order}`.

## 3. Contracts

- Normalize Employment identity at the existing FilterPanel seam: explicit
  metadata `code`, otherwise facet `id`. Use the same governed identity for
  checkbox selection, removal and submitted `employment_type_codes`. Preserve
  labels/counts and legacy string translation; never submit a display label as
  a new direct code predicate or require a field absent from the real schema.
- Local selector search does not request Jobs/facets or apply a draft. A
  nonempty query with no matches shows a named status and says to clear/change
  the search. Clearing restores options and preserves selected IDs/expansion.
  Suppress successful-no-match feedback while selectors are disabled by pending
  or failed reads; the owner's read feedback remains authoritative.
- Search labels are visibly styled and associated through native labels.
  Selected-chip text stays complete. Source path slash delimiters get `<wbr>`
  opportunities without changing text, accessible names, IDs or selection rules.
- Bound filter children/padding, use rem-based adaptive grids and preserve
  ordinary words. Native fields/selects/buttons use 14/28px at 100%/200% root
  text with at least 44px height; selected removal text also uses that token.
  Expand buttons reserve 44px. At up to 600px, hierarchy rows stack and checkbox
  text flows beside the first line then uses the full width on following lines;
  bounded indentation preserves visible hierarchy and label/checkbox behavior.
- Parent selection replaces redundant descendants; covered descendants stay
  disabled. A zero-count unselected option is disabled; a selected zero-count
  option remains removable. Stable Source-qualified identities stay intact.
- Collapse keeps mounted drafts/local searches. New search explicitly applies
  and clears the draft, while server-normalized `applied_scope` becomes result/
  facet authority. Facet retry uses that committed scope/mode and retains later
  draft edits. Empty strings may normalize to `null`; compare the appropriate
  submitted or server-owned representation, not a fabricated fixture identity.
- `handleRetryFacets(event)` guards result loading/controller and facet loading/
  controller before any focus/read side effect. A focused retry reuses
  `focusDraftFrom(event.currentTarget)` before its error button disappears.
  Unfocused activation retains the deliberate owner. Description stays editable;
  only committed-scope/applied-mode facet POST is retried, without result/CSV/
  session/history changes. Do not guard ordinary fetchFacets globally: accepted
  result changes must still supersede counts. A same-tick new result request owns
  its eventual facet refresh; an old Retry cannot issue prior-scope counts first.
- Unapplied counts use every supported EMPTY_QUERY field after existing query
  normalization, including location/region/district, salary0 and compatibility
  Skill/Technology/category lists. Ignore unknown metadata and compare ordered
  arrays with the same value comparator as queriesAreEqual. Each posting-date,
  experience and salary endpoint pair counts as one logical change, whether one
  or both endpoints differ. JobBrowser's Search draft status and FilterPanel's
  pending chip consume that same count; mode changes are added by JobBrowser.
  Resetting an edited location/zero-salary scope must show2 changes rather than
  No unapplied changes. Reset/collapse/discard remain local and applied results,
  session, facets and export keep their last accepted complete scope.

## 4. Validation and error matrix

| Input/state | Required behavior |
|---|---|
| Actual ID-only Employment facet | Render governed option; submit ID in code array |
| Legacy code-object / string option | Preserve existing compatibility |
| Selected option count becomes zero | Checked and removable; other zero options disabled |
| Local search has no matching options | Named no-match status; selection and draft retained |
| Current facets loading/failed | Controls disabled; no successful-no-match claim |
| Clear query / collapse-reopen | Restore options/selection/expansion; no server request |
| Narrow enlarged selected/deep paths | Complete words/chips without main/local clipping |
| Range invalid | Existing visible error; explicit submission remains disabled |
| Applied Jobs succeed, facets fail | Retain committed result; retry only facets/current scope |
| Focused facet Retry / repeat503 | Synchronous owned Description handoff; editable later draft; exact committed counts read |
| Same-tick repeated Retry or new result | Reject duplicate/obsolete recovery before another count read |
| Edit layer removes classification | Preserve layer ID/Employment code and apply explicitly |
| Reset edited location/salary0 filters |2 logical changes; no read/application; prior results/CSV retained |

## 5. Posting date presets and range recovery

`FilterPanel` owns native refs for Date From/To and experience bounds.
`JobBrowser` passes `validationError` plus `validationFields` from
`getDateValidationDetails(query)`; `getDateValidationError(query)` remains the
message-only compatibility wrapper. Nonempty date endpoints must be canonical
YYYY-MM-DD days from 0001-01-01 through 9999-12-31. The shared
`utils/calendarDate.parseCalendarDate` validates real Gregorian days without
rolling impossible dates into the next month or reinterpreting years1–99.
Malformed endpoints take precedence over range order and mark only the invalid
date fields, including editable criteria restored from local named searches.
Both native inputs use the shared minimum/maximum; native date inputs otherwise
accept year10000, which the existing API cannot parse. Preserve the draft for
explicit correction, rather than silently clearing or clamping it.
Reversed valid dates mark both endpoints.
Invalid non-negative-integer experience values mark only malformed fields; a
reversed experience range marks both. Date errors retain precedence, and
repairing them exposes any next experience error without applying the draft.

- “Edit dates” focuses Date From and is not a selected preset. It does not call
  the preset handler, alter dates, submit or change applied scope.
- Presets use the browser's local calendar date. Last 7 days includes today and
  the six preceding dates. Both submitted calendar-date endpoints are inclusive;
  these controls do not infer a source or UTC conversion.
- Date fields always describe `posting-window-help`; when the active error is a
  date range, their `aria-describedby` also includes the shared error ID.
  Experience fields reference that error only while it is their current invalid
  range. Clear both `aria-invalid` and stale error associations on repair.
- “Correct range” stays available when Filters is collapsed. Activating it opens
  the existing disclosure and focuses the first invalid field only while the
  button or document body still owns focus; deliberate focus elsewhere wins.
- Keep native input constraints, error precedence, applied-scope/export/session
  ownership, and API/search semantics. Adjacent help must say preset edits remain
  unapplied until an explicit search.

Tests cover structured validation plus its compatibility wrapper, click/Enter
focus with no mutation, exact invalid-field association, collapsed expansion/
focus handoff, repair revealing the next error, and no search/session change
during correction. The explicit actual-read Browser scenario uses
`BROWSER_RANGE_READ_API` and permits only GET plus `POST /api/jobs/search`,
`/api/jobs/search/facets`, and `/api/jobs/search/export`. Its `route.fetch()`
targets that configured API base; controlled 503 changes only browser delivery.
Verify real CSV scope, row count and contents across 1366/760/320 CSS-pixel
widths at 100/200% root text, including 320px forced colors/reduced motion. The
backend inclusive-date fixture uses an isolated SQLite database, never the
shared live database.

```javascript
// Correct: preserve ordinary date help and associate the active range error.
aria-describedby="posting-window-help job-browser-range-error"
// Wrong: replace required help or keep stale errors attached after repair.
aria-describedby="job-browser-range-error"
```

## 6. Good, base and bad cases

- Good: actual facet `id=full_time` renders Full-time, and the final real Jobs
  response contains that governed code on every returned Job.
- Base: legacy filter metadata still uses `code`, and a legacy string continues
  through the existing recognized-label adapter.
- Bad: unit fixtures add both `code` and `id` to every facet, hiding the actual
  empty Employment selector; or arbitrary word breaking/ellipsis hides narrow
  classification content while document scrollWidth appears correct.

## 7. Required tests

- Query utility regressions cover every supported scalar/list/bound field,
  either direction, grouped ranges, normalized equivalence, zero versus absent,
  ordered arrays, mixed complete criteria and unknown metadata. Component
  reset/collapse/discard/application checks keep both indicators consistent.
  `browserDraftCount.spec.js` requires DRAFT_COUNT_NATIVE_API and uses an empty
  owned PostgreSQL fixture. Initial location/HKD0 scope returns27 Jobs; resetting
  both filters explicitly returns28, including one Kowloon/HKD500 posting.
  Verify read-free2-change reset/discard,27-row unapplied CSV, controlled actual
  API200/delivery503, exact retry with a later draft,28-row CSV, page/detail/return,
  later24-row search/CSV and reload. Dev/build six layouts compare all44 full-row
  table digests. These checks do not certify every filter's backend semantics.
- `browserCalendarValidation.spec.js` with `CALENDAR_NATIVE_API` uses a guarded
  empty PostgreSQL database and actual production search/facet/detail/CSV routes.
  Its owned fixture carries28 Jobs: both representable timestamp extremes, a
  leap-day final microsecond,24 ordinary dated rows and one undated row. Verify
  invalid-year blocking, exact field focus, preservation through correction,
  bounded27-row CSV despite later draft edits, pagination/detail/reload, accepted
  same-day extreme/leap reads and malformed named-criteria restoration/repair.
  Development and production run1366/760/320 at100/200% root text;320200 also
  uses forced colors/reduced motion. Compare full-row digests for all44 tables.
  These reads do not test providers, semantic ranking, OS/browser zoom or AT.
- FilterPanel regressions use ID-only real facet shape, exact code submission,
  selected-zero removal, both no-match query recoveries and disabled-read
  suppression. JobBrowser test facet builders retain the actual ID-only shape.
- `browserFilterReflow.spec.js` explicitly enables actual public data with
  `BROWSER_FILTER_READ_API`; optional `BROWSER_FILTER_EVIDENCE_DIR` records actual
  request/response payloads, geometry and screenshots. Only GET and pure Jobs/
  facets POST reads are allowed; mutations are blocked.
- Six layouts (1366/760/320 × 100%/200%) cover real expanded roots/children,
  descendant/parent selection, complete removal chips, search recovery, native
  date/experience interaction, collapse, range errors, actual application with
  controlled facet delivery503, keyboard facet-only retry, retained later draft,
  reload and explicit same-ID layer editing to positive Employment results.
- Distinguish actual PostgreSQL/API read data from controlled failure delivery
  and the original fixture workflows. Retain Browser timeout/search/detail/
  Dashboard Skill/Company race and first-result/disclosure regression coverage.
  Verify loaded sources/proxy, shared rows/original runtime owners and cleanup.
  Root-text checks do not prove browser zoom, screen readers or full WCAG.
- Independent retry cases in `browserLayerActionFocus.spec.js` reuse its actual
  fixture and path-specific initial/held delivery controls. Dev/build ×three
  applied modes ×six layouts exercises repeated503 then200, native editable
  Description, collapsed/expanded filters, exact captured counts, retained
  Jobs/session/draft mode, detail/Escape/return, CSV1 and reload. Narrow enlarged
  cases record activeElement before assertions for deliberate Tab, late Company
  departure and unfocused programmatic retry. Keep all152 prior native cases
  and44-table parity; release gates in finally. Component regressions separately
  prove same-tick guards and preserve the actual fixture's original article names.

## 8. Wrong and correct

```javascript
// Wrong: real facet options have no `code`, so every item is dropped.
if (typeof option.code !== 'string') return null;

// Correct: one compatibility seam preserves governed identity.
const code = option.code ?? option.id;
return { id: code, code, label: option.label, count: option.count };
```
