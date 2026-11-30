# Company list read recovery

## Scope and interfaces

CompaniesPage owns requested appliedQuery/statusFilter/page and one successful
listSnapshot containing items/query/status/page/total/totalPages. Search input remains
an unapplied draft. CompanyDetailModal receives listReadError/isRefreshingList/
onRetryList separately from saved Description and latest run-item failure.

## Contracts

- Only a successful current apiFetchJson read commits the complete snapshot.
  Failed or pending reads retain its rows, counts, criteria and page. Keep the
  existing bounded request/controller identity and unmount/replacement aborts;
  late success, error or finally cannot affect newer data/loading.
- Keep a named `Company list updates` polite/atomic status mounted before the
  first read, outside busy Company results. Relocate existing initial/retained
  pending wording into it without duplicate inside-busy copy. Store pending and
  completion independently from listSnapshot: loadCompanies must not gain a
  snapshot dependency that creates an effect/refetch loop. Accepted final reads
  report actual count/page or genuine zero after decoder/current checks and
  page correction; current catch clears the text for existing alerts. Finally,
  intermediate corrections, obsolete settlement and drafts/run-item metrics
  cannot write completion. Existing terminal-run transitions may legitimately
  refresh the list under their current hook ownership.
- Keep normalized list errors as message/requestId together. Main list and
  currently open detail render the same ID through shared RequestDiagnostic;
  an inert background alert does not replace inside-dialog feedback. The modal
  uses requestErrorMessage to retain legacy string compatibility. Missing IDs
  render no diagnostic fragment; copying is local clipboard work, never a GET
  or command. Starting/succeeding current list reads clears its old error.
- Key diagnostic rendering by request ID so a different failure cannot inherit
  Copied feedback. Preserve the dialog instance, saved description and separate
  latest-generation-failure alert through list error/copy/recovery.
- Null initial snapshot means unknown counts (`—`), not zero. A successful empty
  response means zero. If another request fails after an empty success, explain
  that the last loaded search was empty; do not label the new search successful.
- Always label the shown query/status/page. When requested criteria/page differ,
  label them independently; keep the draft unchanged and disable pagination of
  the mismatched retained cohort. Retry reads the requested applied scope, never
  silently applies the current input draft or navigates the prior cohort.
- Keep current page-shrink correction: reject the intermediate out-of-range
  payload, set the corrected requested page and refetch before committing rows.
  Retain the prior snapshot while that corrective read is pending or fails.
- Refresh companies / Retry company list perform GET only and remain independent
  from run/item reads and generation. An active run may disable authoring controls
  while explicit list recovery remains available. Command success cannot clear
  a list-read failure; the next actual read starts pending feedback, then either
  commits data or records its own failure. Never replay a POST as read recovery.
- The persistent outer list refresh button remains natively focusable during its
  read, using aria-disabled/isLoading and aria-busy/isLoading plus loading copy.
  handleRefreshCompanies checks isLoading and listControllerRef.current before
  calling loadCompanies: same-tick activations must not abort or replace the
  accepted current read. Search/status/page changes keep their own replaceable
  loader path. Preserve focused element naturally; deliberate Tab/modal/route
  departure wins, without a late focus() on settlement. Local busy styling keeps
  readable text and cursor wait rather than native-disabled opacity/focus loss.
- Keep cards mounted during refresh, with a named busy result region. Keep a
  selected detail mounted through pending/failure when its retained Company is
  still present. Expose pending/stale feedback and retry inside the native dialog;
  background-only alerts are inaccessible to its modal reader. Successful data
  refresh updates details; successful exclusion may close them normally.
- Pass the same read state to retained Company Detail through optional
  `listReadAnnouncement`. When supplied, keep an independent persistent named
  polite/atomic paragraph inside the native dialog for pending/accepted final
  completion, with no busy ancestor. Native inertness excludes the background
  status. Existing recovery subtree/buttons/classes/error IDs stay intact;
  avoid a second live pending notice or duplicate pending text. Clear the
  paragraph on failure for the existing alert. Standalone legacy callers
  omitting the prop retain their previous pending status behavior.
- Inside Company Detail, render one stable list-read recovery subtree while
  listReadError or isRefreshingList exists. Pending names the real refresh and
  retains last loaded details; the persistent paragraph owns status when its
  optional prop is supplied, otherwise the legacy subtree uses role=status.
  Omit the cleared old error/ID.
  Its same button remains native focusable with aria-disabled/busy and pending
  text, guarding isRefreshingList in the modal. Pass the page's
  handleRefreshCompanies as onRetryList so synchronous listControllerRef also
  rejects same-tick activation without abort/replacement. Failure retains that
  button/keyboard position and renders the new diagnostic; success removes the
  subtree and shared useModalDialog selects Close only when focus became unusable.
  Deliberate internal focus and Escape/close win over later settlement. No local
  retry flag, retained old diagnostic, new focus restoration or replayed command.
- Saved-description readiness and run/item outcomes remain separate. Reuse
  useModalDialog for focus, inert background and opener/fallback return; a read
  rerender must not reopen the dialog or discard its selected identity.
- Company-only styles wrap scope/error/control text, bound notice padding and
  preserve native control fonts. Retry text/outline fits 320px at200% and forced
  colors; keep full words rather than clipping a label.

## Validation

CompanyReadAnnouncement.test.jsx covers persistent outside-busy initial/retained
pending, final count/page/zero/singular completion, current failure/invalid
response, exact retry with later draft, independent run reads, repeated4->3->2
page correction without intermediate completion, obsolete success/failure/finally,
same retained native detail status through failure/retry and legacy prop omission.
companyReadAnnouncementOwnership.spec.js uses the exact-owned Company fixture,
actual PostgreSQL/public HTTP and declared malformed/delayed delivery at six
width/root-text layouts on dev/build. Check216named DOM/Chromium AX observations
and48modal background exclusions across12final flows, unchanged native dialog/
retry identity/Tab/Close/Escape/opener, saved actual Unicode description, exact
GET scope/later drafts, page2/status/zero/obsolete response and44-table equality.
The full AX tree can omit ignored background nodes: query the exact DOM node's
partial AX tree for activeModalDialog, while requiring exactly one exposed named
status in the full tree. Preserve original Company response-recovery journeys.
DOM/AX evidence establishes structure, not actual screen-reader listening,
native device zoom, other engines or comprehensive U039/R10 acceptance.

CompanyListReadRecovery.test.jsx covers pending retention, failure/retry GETs,
initial unknown versus true zero, old-empty versus changed failed search, page
and query/status ownership, inside-dialog background failure/retry/current data,
active-run independent recovery and obsolete200/503 while newer loading remains.
CompaniesPage.test.jsx additionally preserves run/polling/shrink contracts and
requires list-read failure to survive a successful run POST.
CompanyReadDiagnostics.test.jsx additionally verifies exact header-backed IDs,
copy without API work, same open-dialog identity and independent retained
generation failure, requested scope versus later draft, absent/legacy error
fallbacks and obsolete run-ID isolation.

companyListReadRecovery.spec.js uses actual public PostgreSQL/API rows and
controlled delivery503 at1366/760/320200%: retained first page, failed next-page,
changed status/query, explicit requested retry with unapplied draft retained,
current saved detail, successful zero and initial unavailable recovery. Its
owned-canary case holds a real terminal run GET while opening saved details,
then holds/fails the resulting real list response. Native dialog identity,
inside retry, Tab/background focus exclusion, Escape/opener and exact saved
Company/run/items/provider-call snapshots hold at1366100%,760200%,320200% and
forced colors. All recovery browser requests are GET.

Run the original Company PG lifecycle and generation/capability rejection/retry/
partial browser consumers, current browse reflow and run-read recovery. Match
loaded owner sources/proxy, compare scoped shared READ ONLY snapshots, preserve
other runtime owners and clean exact guarded owned resources. Delivery failure
injection is not a real database/provider outage; Chromium/text sizing is scoped
evidence rather than whole-product accessibility or browser-zoom conformity.

companyReadDiagnostics.spec.js opts in through COMPANY_DIAGNOSTIC_API against
the prepared isolated Company outcome canary. It verifies list/run/item/discovery
and capability IDs, changed-ID copy feedback, GET recovery, retained draft/scope/
hash, same native detail/Tab/Escape/opener, selectable wrapping44px targets and
computed root text sizes at1366/760/320px and100%/200%. It compares complete
before/after API Company/run/item/list/provider-call snapshots to establish saved
state invariance; UI assertions cover displayed descriptions/outcomes/rows, not
every backend field or provider metadata. Clipboard and503 delivery are controlled.
Loaded-owner evidence also requires actual container/source-hash/proxy verification;
project names alone do not establish runtime ownership.

See [page loading](./page-loading.md), [run outcomes](./company-run-outcomes.md),
[browse reflow](./company-browse-reflow.md) and [native modal](./modal-interaction.md).

CompanyRefreshFocus.test.jsx covers same-tick list duplicates, current signal
remaining non-aborted, retained rows, success/failure focus and run/item/command
gates. Native companyRefreshFocus.spec.js opts in via COMPANY_REFRESH_FOCUS_API
to four consecutive populated APIs on dev/served loaded desktop/narrow200%.
Nine held list/run/item windows per flow verify success/failure/explicit retry,
Enter/Space guards, deliberate Tab, native busy/focus-visible outline and14/28px
controls; late run failure during saved detail leaves its Close focus intact,
then Escape restores the card. Narrow also exercises forced colors. All44-table
digests remain equal and browser commands/page errors0. Probe established both
native-disabled outer buttons previously moved focus to BODY during/after reads.
Inside-dialog retry ownership remains its separate modal recovery contract.

CompanyModalRetryFocus.test.jsx adds six causal old-code failures: exact pending
button retention through success/failure, same-tick current signal guard,
deliberate Close focus and Escape before settlement. Native
companyModalRetryFocus.spec.js opts in through COMPANY_MODAL_RETRY_API to four
owned populated API ports, dev/served loaded desktop/intermediate/narrow at
100/200% text. Verify controlled real GET failure/retry, exact applied parameters,
one list GET per activation, native Enter/Space/direct duplicates, pending two-
button Tab/ShiftTab cycle, failure button identity/current diagnostic, successful
Close fallback, deliberate Close, late closed-modal response and card return.
Assert saved content/failure/draft/scope and44-table read-window equality, full
pending words/font/control widths/focus outlines, narrow forced colors and
0browser commands/page errors. Baseline moves focus to Close during pending and
after failed retry; shared containment alone does not preserve recovery position.
During pending, attempts to focus the background search leave Retry focused;
Chromium's actual accessibility tree excludes Main navigation, with its ignored
reason activeModalDialog and one exposed dialog. After close, Main navigation
returns and no dialog remains exposed. DOM role selectors alone do not establish
  native-inert accessibility exclusion.

## Scenario: unusable successful list response

### 1. Scope / trigger

Apply when a Company list GET resolves as HTTP200 but its body cannot supply the
complete rendering and pagination snapshot. HTTP success alone is not acceptance.

### 2. Signatures

`decodeCompanyListResponse(payload) -> original payload` lives beside CompaniesPage.
`CompanyListPayloadError` carries a readable retry message and internal field
path. Existing `apiFetchJson` and `normalizeRequestError` own reads/errors.

### 3. Contracts

- Check the existing current-controller/signal first. Decode before page-shrink
  correction and before any setListSnapshot; obsolete malformed reads are inert.
- Require an object envelope, actual items array and nonnegative safe integer
  total/total_pages. No Number conversion, invalid-count zero or null-items [].
- Every row must be an object with nonblank string id/name. Rendered company_id,
  industry, location and ai_description may be omitted/null or string; objects,
  arrays, numbers and booleans are unusable. Do not drop rows or trim their data.
- Row ids must be unique within the delivered array. Reject a repeated exact id
  at its second occurrence's internal field path using CompanyListPayloadError.
  Duplicate keys can render a differently named card whose selectedCompanyId
  resolves to the first row and wrong saved Description. Never deduplicate/merge
  or accept partial rows; retain the previous complete snapshot and native saved
  detail through existing GET recovery. Equal names/optional company_id values
  with distinct opaque ids remain allowed; do not add UUID validation, trimming,
  coercion or case normalization. Count/row non-atomic allowance stays separate.
- Return original rows, order and additional fields. Omitted page/page_size
  stay compatible; supplied values must be positive safe integers. Require
  total=0 with total_pages=0, or positive total with positive total_pages. When
  page_size is supplied, require items.length<=page_size and exact integer
  ceil(total/page_size)=total_pages. Use BigInt after safe-integer validation
  so the numerator cannot round at Number.MAX_SAFE_INTEGER. Website/future
  metadata remain unconsumed. Requested page/PAGE_SIZE retain their existing
  ownership; no new request-echo equality. Date evidence stays unchanged.
- Do not require total equality with rows or enforce one SQL snapshot: the list
  endpoint reads rows and may separately count them. Count-derived pages and
  capacity are stable invariants, but total>=items.length, nonempty page<=pages
  and full expected page fill are not. Previously read rows with a later zero
  count remain compatible. Valid out-of-range empty responses retain existing
  corrective-page behavior. The Manual lookup decoder stays independent.
- Local decode failure has no invented request ID; ordinary HTTP/transport errors
  keep their real diagnostic. Existing alert/inside-detail GET retry retains all
  accepted data, shown criteria, later input and modal/focus ownership.

### 4. Validation and error matrix

| Delivered response | Required behavior |
| --- | --- |
| Initial null items, malformed JSON or invalid envelope | Unknown counts, list unavailable, explicit GET retry |
| Invalid total/pages or damaged row after accepted success | Read error; retain complete rows/total/page and saved detail |
| Valid first row followed by null/unusable row | Reject whole response, never accept partial evidence |
| Two valid rows share one exact id | Reject whole response before page correction; retain accepted card/detail identity |
| Invalid page count on requested page2 | Error before corrective page mutation; retry original request |
| Positive total/zero pages or zero total/positive pages | Whole-list read error before correction or completion |
| Supplied page/size invalid, wrong derived pages, or rows exceed supplied size | Reject without coercion; exact requested GET retry retains prior snapshot |
| Omitted metadata, sparse page, or independent later count smaller than rows | Accept unchanged under existing requested-page ownership |
| Superseded malformed200 | No error/data/loading/corrective change |
| Valid nullable text/future fields/invalid date evidence | Accept unchanged; existing optional/time fallback applies |
| Real empty success or valid out-of-range empty | Existing zero/correction contracts apply |

### 5. Good / base / bad

Good: malformed saved-description refresh retains its original native dialog,
description and timestamp; current GET retry clears its error. Base: an accepted
empty search still shows zero. Bad: `payload.items || []` or an invalid total
converted to0 silently asserts a successful empty cohort.

### 6. Required tests

companyListResponse.test.js checks envelope/container/count/row boundaries,
nullable/omitted/blank optional strings, additional fields/order/identity, existing
date fallback and no cross-query count equality. CompanyListReadRecovery.test.jsx
checks old-code false-empty/count/correction/dialog failures, mixed row rejection,
initial/prior-zero, exact requested retry retaining later input and obsolete200.
CompanyRunOutcome uses an authentic required total fixture.

companyListPaginationMetadata.test.js covers supplied page/size domains, zero/
positive count-page pairing, exact max-safe ceiling and capacity; protect legacy
omission, sparse/out-of-range pages and separate later zero/smaller count with
previously read rows. CompanyPaginationMetadataRecovery.test.jsx rejects before
page2 correction and protects initialunknown, retained snapshot/later draft,
exact GET retry, same saved native detail and obsolete-read pending ownership.
companyPaginationMetadataRecovery.spec.js opts in through COMPANY_METADATA_API
to the exact-owned actual Company HTTP/PG fixture. Twelve cases at six root-text
layouts on dev/build cover each declared metadata damage, exact retry, genuine
zero, native detail/focus/opener and obsolete response. Require original Company
response and announcement journeys, zero commands/errors,44-table equality and
exact owned cleanup. This proves local read recovery, not one SQL snapshot,
actual AT speech/native device zoom or production performance.

Identity regressions additionally cover nonadjacent duplicates with conflicting
saved/source fields, same names/source identifiers with distinct exact ids,
initialunknown/current whole-list rejection, duplicate page2 with otherwise-valid
zero page count before correction, and same saved dialog/evidence through retry.
companyListIdentityRecovery.spec.js extends the owned real-PG read canary with
controlled duplicate-ID delivery, actual ordered rows, current detail/source/date,
GET-only retries/later draft, native dialog/opener and44-table equality at the
same six layouts/devbuild owners. Both it and the original response recovery
journey must pass; no backend schema/query/command or count-consistency change.

companyListResponseRecovery.spec.js opts in via COMPANY_LIST_RESPONSE_API against
a fresh owned PostgreSQL canary. Success rows/counts/status/query/pages are real;
only selected HTTP200 delivery is damaged. Development/build owners at1366/760/
320px and100/200% text cover initialunknown -> real25, complete retained list,
failed page2 -> real5, saved detail/time/native Tab/Enter/Escape/opener, later
draft -> truezero, and obsolete damaged read -> accepted new query. Compare all
44 complete table digests, exact ordered row IDs/totals, GET-only commands0,
page errors0 and main/modal bounds. Narrow200% includes forced colors/reduced
motion. Owned DB/API/config/ports must be cleaned. These are scoped Chromium
read-recovery tests, not an external provider or whole-product AT/zoom claim.

### 7. Wrong / correct

Wrong: commit raw JSON then guard its rendering or filter invalid rows.
Correct: check current ownership, decode the entire snapshot, then use existing
correction/commit. Existing catch retains prior data and exposes GET recovery.

The shared companyListResponseJourney retains45 original assertion lines and
six original width/root-text layouts. Its optional viewportSetup:false/afterOpen/
observe hooks serve companyReadZoom.spec.js, using actual automatic Chromium
100/200/400% page zoom on dev/build owned PG APIs. All44-table read digests remain
exact and browser commands0; selected damaged200/held/503 delivery is controlled.
Supplementary retained-detail clipboard/GET retry and native AX open/release,
long saved description/time/title, Close reveal/opener and later draft retention
follow [browser zoom verification](./browser-zoom-verification.md). Keep composite
card visible-hit geometry distinct from complete native action bounds.
