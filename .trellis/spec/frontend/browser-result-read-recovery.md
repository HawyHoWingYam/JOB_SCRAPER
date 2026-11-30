# Browser result read recovery

## 1. Scope / trigger

JobBrowser owns successful rows/counts/page/activeScope/applied mode and separate
requested read options. Apply when changing search loading, errors, retries,
layer transitions, page correction or result focus. Reuse the shared bounded
client and existing Browser scope/summary/session helpers.

## 2. Signatures

`fetchJobs({scope, page, pageSize, commitScope=false, clearDraft=false,
refreshFacets=commitScope, persistSession=true, syncRoute=true,
requestedRetrievalMode=retrievalMode,
submittedDraft=normalizeLayerForSubmit(draftLayer), submittedHistoryDraft=null,
onSuccess=null})`

POST `/api/jobs/search` submits scope/retrieval_mode/page/page_size and
`include_facets:false`. Existing pure search semantics and response fields are
unchanged. `SearchBar.errorMessageId` optionally associates its native input with
the actual expression alert using aria-invalid and aria-describedby.

`decodeJobBrowserResults(result)` returns the original accepted response, or
throws `Job results response is unavailable.` for unusable identity, count,
pagination, result-bound or applied-scope evidence.

`decodeJobBrowserFacetResponse(result)` returns the original accepted facet
response, or throws `Filter counts response is unavailable.` for an unusable
facet envelope. It runs for the independent contextual-facet POST before
`filterOptions` ownership changes.

## 3. Contracts

- Null lastResultReadAt means no current successful read: display unknown `—`
  metrics and disabled Export results, without claiming zero or successful empty.
  Only a current non-aborted successful response records the ISO timestamp.
- Keep one visible `Job result updates` status mounted before the first read,
  outside the busy result region, with polite and atomic live properties. Store
  its text in `resultAnnouncement`: initial loading or retained-result updating
  at read start, accepted exhaustive/ranked count and normalized page on current
  success, and genuine zero only after a successful empty read. Set completion
  after response validation and all strict-descending correction reads. Current
  failure clears this text so the existing alert/422 field association owns the
  error. Never write announcement text in finally or obsolete settlement paths.
  Draft/mode edits, independent facets, copy, detail and CSV activity cannot
  rewrite this read status. Keep the same DOM node across reads within a mount.
- Named loading, freshness/time and empty-result details remain readable with
  explicit live=off; they do not compete with the independent read status. Keep
  existing export/facet/error ownership. WAI-ARIA permits deferring owned updates
  while aria-busy=true, and ARIA22 recommends an existing status container before
  its message changes. DOM and Chromium AX proof alone does not establish actual
  assistive-technology listening or comprehensive announcement acceptance.
- Keep successful cards and pagination mounted while another read is pending or
  fails. Name the busy results region and loading status. Explicitly label the
  last loaded read and its counts/page/applied layers; requested scope/mode/page
  has a separate named region and never relabels retained data as current.
- Save submitted options at read start. Retry job results repeats those options,
  with the original success action and draft snapshot, not the current draft.
  Retain the latest generation/controller checks and shared15-second per-read
  deadline; retries are explicit and never replay commands or exports.
- Retry uses `handleRetryJobResults(event)`: reject loading/current-controller
  duplicate activations, then reuse `focusDraftFrom(event.currentTarget)` before
  starting `fetchJobs(resultRequest)`. Clearing the old error unmounts Retry, so
  hand off synchronously only when that precise trigger owns focus. Description
  remains readOnly/busy during the read; later deliberate focus/navigation stays
  in place. A programmatic retry with another control focused must not steal it.
  Do not reconstruct options from the current draft or guard fetchJobs globally.
- A successful committing read writes actual applied_scope to scope/session;
  explicit user submissions also synchronize their successful scope to the hash.
  Automatic route reads set syncRoute:false and retain it in exact retry options,
  preserving the incoming history entry even for saved Source/Skill criteria.
  The internal hash acknowledgement is consumed at the next observed route,
  including a mismatched external route; never retain it to suppress a later Back.
  A retry must finish the original edit/remove/clear transition. Clear the draft
  only if its normalized value still equals the submitted snapshot; later edits
  stay unapplied. Restored-history New search also captures the normalized draft/
  complete snapshot {base,scope,layer,mode} in submittedHistoryDraft; retain it
  in resultRequest and use restoredDraftsAreEqual for both editor/base clearing.
  Any later layer/selection/mode/base change retains complete criteria, even
  after returning to the submitted editor or to equal normalized values with
  a new base identity. Normal non-history actions keep their existing contract.
  Page reads retain applied mode/scope, drafts and facet ownership.
- Successful zero is known zero. During a later pending/failing read label that
  retained empty cohort as Last loaded search found no jobs. Initial failure has
  no successful-empty panel. Invalid422 expressions remain field-associated with
  retained rows/draft and no blind retry; edit and apply a new expression.
- Empty guidance uses accepted activeScope/applied mode/result kind, never the
  later draft. Only fresh successful zero for empty scope + Keyword lexical +
  exhaustive kind establishes no saved jobs available to browse. Offer native
  #add-job/#scheduler links through existing App hash/Manual guards and explain
  that AI setup is optional. Filtered zero names the applied search; ranked or
  non-Keyword zero cannot establish an empty saved corpus and suggests choosing
  Keyword then explicitly submitting. Edit search draft scrolls/focuses the
  existing Description input without changing criteria, session/hash or reads.
  Pending/failure retains the previous empty heading and updating/retry wording,
  with no newly confirmed first-use or draft-edit action. Preserve initial
  unknown, disabled zero export, exact retry and later draft ownership.
- Preserve strict descending page correction and obsolete success/error/finally
  suppression. Timestamp, action callbacks and requested status follow the same
  generation as data; old responses cannot announce current freshness.
- After the current request/hash/abort check and before page correction or any
  result success side effect, require an object response with a jobs array of
  object rows whose internal id values are nonblank strings and unique across
  the page. Reject the whole page through existing result recovery on failure.
  Do not repair, deduplicate or substitute legacy job_id, title or Company name:
  card keys, detail targets and opener refs all share Job.id. Keep opaque exact
  strings, original row objects/order/metadata and valid empty pages. Missing or
  duplicate identity must not commit counts, scope/session/history/hash/facets,
  freshness or callbacks; retained cards and mounted detail keep their ownership.
- The same decoder requires nonnegative safe integer `total`/`total_pages`.
  Total must cover the supplied rows; zero total has zero pages and positive
  total has at least one page. Preserve empty out-of-range pages for the existing
  strict-descent correction; do not repair malformed counts through coercion.
  Supplied `page`, `page_size` and `export_max_rows` are positive safe integers;
  supplied `result_kind` is `exhaustive` or `ranked`. Optional non-null
  `result_limit` is positive and `ranked_candidate_count` is nonnegative, both
  safe integers. Omitted legacy presentation fields remain compatible.
- Supplied page_size also bounds the number of returned rows and determines
  total_pages=ceil(total/page_size), computed with exact integer arithmetic in
  the frontend decoder. A nonempty supplied page cannot exceed total_pages.
  Ranked total cannot exceed supplied non-null result_limit or candidate count.
  Validate these relationships before strict-descent correction/any commit;
  individually valid integer fields can still hide navigation or contradict
  export scope. Reject the complete response without repairing its metadata.
  Null/omitted legacy ranking fields remain compatible, exhaustive empty-query
  fallback is exempt from ranked relationships, and sparse/empty out-of-range
  pages remain supported. Do not require a full expected row count or compare
  request echoes: a valid offset response is not a frozen corpus snapshot.
- A non-null applied scope must pass the existing `isStoredJobBrowserScope`
  complete shape guard, including unique layer IDs and supported filter shapes.
  Null/omitted scope retains the captured request fallback. Preserve original
  objects, extra metadata and server field order; never normalize a broken scope
  into different criteria. Validate all metadata before page correction or any
  success side effect, so counts, cards, freshness, storage/history/hash, facets
  and callbacks keep the same accepted authority. Derived page counts use only
  the supplied response page_size; no echo-equality comparison against the request.
- After the current facet request/controller check and before
  `setFilterOptions`, require `sources`, `employment_types`, and
  `source_classifications` arrays. Every option must retain an exact nonblank
  string `id` and `label`, a nonnegative safe-integer `count`, and a unique ID
  within its family. Consumed optional hierarchy fields keep their server types:
  `order` is a safe integer when present; `parent_id`, `level`, `source`, and
  `path` are null or strings; and `is_selectable` is boolean. Preserve exact
  strings, array order and unknown metadata. Reject the whole facet response
  through the independent facet error/retry path, retain accepted options and
  Job results, and never repair, deduplicate or commit partial controls.
- Snapshot the actual window hash at result request start and require that hash
  still owns the response, as well as its generation and non-aborted controller.
  Suspense can retain the outgoing Browser while another lazy view loads, before
  unmount cleanup. A late response must not write rows/session/hash, start facets
  or run success callbacks after navigation, including a new Jobs filter route.
  Current successful requests still synchronize their committed scope normally.
- Pending/failure keeps native card openers. Modal close returns to a retained
  opener. If subsequent successful data removes the focused opener, focus the
  Browser heading before unmounting it. Do not steal focus from a mounted dialog
  or another control. Export retains its existing last-success scope contract.
- Result-only notice styles wrap native text, bound padding and preserve ordinary
  words. Retry is at least44px high, uses rem font sizing and fits enlarged text.

## 4. Validation / error matrix

| Read outcome | Required display / action |
| --- | --- |
| Initial pending or503/timeout | Unknown counts; named loading or exact submitted read retry |
| Missing/blank/non-string/duplicate Job.id in200 | Reject whole page; initial unknown or whole prior snapshot retained; exact captured POST retry |
| Malformed counts/pages/kind/bounds or applied scope in200 | Reject before all success side effects; retain complete snapshot and exact POST retry |
| Valid zero, legacy optional metadata or empty out-of-range page | Preserve empty/captured fallback and strict-descent correction semantics |
| Missing/blank/non-string/duplicate facet option identity or metadata in200 | Reject whole facet response; retain accepted options/Jobs and retry only the facet POST |
| Replacement pending/failure | Mounted prior rows/page/scope; separate submitted criteria |
| Retry after later draft edits | Identical submitted request; actual result commit; later draft retained |
| Focused Retry starts / repeats | Owned Description handoff before error removal; one read even for same-tick duplicate clicks |
| Successful zero then failure | Known0; retained empty explanation; requested search not applied |
| Expression422 | Field-associated actual error and draft; prior data retained; edit rather than retry |
| Page shrink / superseding route | Original guarded correction; obsolete data/error/freshness ignored |
| Current pending/success/failure | Persistent outside-busy polite/atomic status; final accepted count/page or zero; clear on failure |
| Intermediate correction or obsolete settlement | No intermediate/obsolete completion and no announcement write from finally |
| Draft/mode/facet/detail/CSV activity | Result announcement retains current read authority; no incidental rewrite |
| Navigate while next lazy view loads | Outgoing result cannot reclaim the accepted URL or commit scope/session |
| Retained opener removed on success | Focus stable Browser heading before removal |

## 5. Good / base / bad cases

Good: Python search fails, user drafts Kubernetes, Retry searches Python while
Kubernetes remains unapplied. Base: failed page2 retains page1 and Retry requests
page2 using the applied Keyword mode. Bad: render Matched jobs0 before any200,
hide old cards during every read, or retry from the latest draft.

## 6. Required validation

JobBrowser.test.jsx covers initial unknown, actual zero, DOM card identity,
retained timestamps, exact retry with later draft, successful edit/remove/clear transitions,
expression association and existing route/shrink/export/unmount/modal contracts.
Deferred result tests also change the actual URL before component cleanup;
browserCardReadability.spec.js holds the Add Job lazy module and releases the old
result to verify native navigation and form entry rather than hiding the race
with an extra wait for Browser rows.
It also covers malformed facet HTTP200 replacement, retained accepted options,
independent exact facet retry and the absence of a duplicate Job read.
Keep all original Browser/filter/query and full frontend consumers passing.

`JobBrowserReadAnnouncement.test.jsx` covers outside-busy persistence, truthful
pending/count/page/zero messages, exact retry with later draft/mode preserved,
independent facet failure, repeated4->3->2 correction without intermediate
completion and obsolete success/failure/finally during a replacement read.
`browserReadAnnouncementOwnership.spec.js` uses actual owned public/internal
HTTP/PostgreSQL with controlled encoding/declared delivery damage. Dev/build,
three modes and six width/root-text layouts inspect the same read-status DOM
node and actual Chromium AX live/atomic/busy properties at initial/retained
pending, failure/retry, quiet draft/export/detail, page2, zero/remove and final
page999 correction. Retain original exact requests/CSV/full44-table equality
and cleanup assertions. DOM/AX checks do not establish speech, production model
quality, native device zoom or whole U039/R10 acceptance.

`jobBrowserResponses.test.js` checks immutable opaque identities, equal labels/
legacy IDs with distinct internal IDs, invalid row/envelope identities and valid
empty/out-of-range pages. `JobBrowserIdentityRecovery.test.jsx` checks unavailable
initial pages, exact retries with later drafts, retained card DOM/session bytes,
and obsolete invalid responses after actual hash navigation.
Metadata cases additionally cover scalar/count domains, coherent empty evidence,
known result kinds, optional ranking/export bounds, full/legacy/null-scope
responses and complete supported scope validation without mutation. Page tests
retain card DOM, session/history/hash, facets and a later draft after rejected
count/page/scope metadata; only an exact successful retry commits new criteria.
Typed but contradictory page/rank cases additionally reject wrong derived page
count, over-capacity/nonempty-past-last pages and total above supplied ranked
limit/candidates. Preserve immutable sparse/legacy/null-bound/exhaustive
fallback/correctable-zero/out-of-range cases and max-safe-integer arithmetic.
Backend JobSearchResponse enforces these self-consistent relationships and
the public retrieval gateway uses the existing invalid-response502 mapping.
`browserResultBoundConsistency.spec.js` relays actual child247 owned PostgreSQL
public/internal HTTP with declared selected damage. Dev/build ×three modes ×
six width/root-text layouts verify initial unknown, retained DOM/time/session/
history/counts/full CSV, exact retry with later text/mode draft, actual upstream
invalid-response502, page2/detail return, true zero/remove and real empty page999
strict correction on reload.44-table fingerprints remain unchanged. Only
query encoding/delivery faults are controlled; no model-quality/native-AT or
production performance claim. Keep owned resource cleanup/historical failures.
`browserShrinkingPageMatrix.spec.js` exercises actual changing PostgreSQL totals
on an exactly admitted73-Job dated cohort. Declared fixture transitions49/25/0
occur before production public/internal reads; never replace response counts or
page arrays to claim a native shrinking-corpus proof. Verify4->3->2 strict descent,
held actual page2 then503, retained page3/73 DOM/time/scope/session/history and
server-confirmed25-row CSV, original-page retry4->2 with later draft/mode intact,
native detail/page reload and genuine zero normalized to page1 without extra read.
Only admitted is_deleted flags may change after seed; preserve updated_at and
all other cohort fields, outside Jobs and43other table digests per transition.
Reset in test finally and API shutdown; final44table equality is required.
Keep query encoding/delivery controls separate from actual corpus/HTTP mechanics.
Root-text/dev-build/layout evidence does not establish production relevance,
read snapshot isolation, native AT/zoom or the complete source-unit acceptance.
The new native parser uses asynchronous execFile, explicit stdin.end and a10s
helper deadline. A sampled sync Python helper waiting for stdin EOF blocked the
Node worker's own timer/exit loop; do not interpret that harness stall as a
product outage or suppress its CSV assertions. Native launchers must pack only
their own logs after their writers exit; recursively packing all task logs can
truncate independent concurrent backend evidence. Preserve historical incomplete
logs and obtain one complete distinct-label rerun before accepting test counts.
`e2e/browserResultMetadataRecovery.spec.js` uses controlled dev/build HTTP delivery
at six viewport/text layouts to exercise initial unknown, malformed counts/scope,
retained freshness/card DOM, exact retry, later drafts, malformed page2/retry,
native detail return, retained/final applied-scope CSV bytes and page2 reload.
Its interception matches URL paths starting `/api/`. This is frontend delivery
evidence, not native database, provider, ranking-quality or manual-QA evidence.
`jobBrowserFacetResponses.test.js` checks valid empty/zero families, exact opaque
IDs, future metadata, duplicate family IDs and invalid consumed option fields.

`browserResultIdentityRecovery.spec.js` requires BROWSER_RESULT_IDENTITY_API.
Use the owned evidence API's original five Jobs plus thirty identity-cohort Jobs
with fixed created_at values for stable page placement. At1366/760/320 and100/200%
on dev/build owners, relay actual PostgreSQL search/detail/CSV reads and damage
only selected HTTP200 deliveries. Verify initial unknown, pending malformed
replacement with mounted dialog/opener return, distinct same-label detail targets,
duplicate/missing page-two identity recovery, exact requests and later drafts,
exact all-page CSV job_id set, successful zero and same-tab scope reload. Compare
all44-table full-row digests; block unrelated commands and require no page errors.
Keep the original browserResultReadRecovery cases passing. Test-owned database
drop belongs in the launcher finally, including failed runs; preserve pilot logs
under distinct labels before reruns rather than overwriting failure evidence.

`browserEmptyRecovery.spec.js` requires BROWSER_EMPTY_API_BASE and four fresh
owned APIs at consecutive ports (desktop/narrow development, then loaded).
Each uses browser_empty_smoke_api.py with the existing evidence app's explicit
empty seed, parsed *_test/empty-schema guards, production Manual/search/detail/
CSV and19-table full-row snapshots. No reset/delete endpoint, worker, provider
or Redis is introduced. Native flows verify collection links, Manual dirty exit
refusal, one actual save, Browse/detail/close, failed submitted read/retry,
filtered-zero read-free keyboard draft focus and non-ASCII one-row CSV. Check
1366 normal/320200 root text, main/panel bounds and44px native links. Scheduler
route entry is separate from operation execution; the evidence app does not
claim successful live Scheduler backend operations. Ranked and retained-empty
pending/failure variants also have component regressions. Existing evidence-app
callers without the seed option must keep their original five-job default.

browserResultReadRecovery.spec.js requires explicit BROWSER_RESULT_READ_API and
optionally absolute BROWSER_RESULT_EVIDENCE_DIR. It relays actual public200
PostgreSQL/API data unchanged except selected delayed/503 delivery, blocks product
commands, and exercises initial recovery, retained DOM cards, submitted-condition
retry, page2 retry, real successful zero, edit-to-new-search and enlarged notice
geometry/native keyboard at1366/760/320 ×100/200%. Repeat the same cases on the
loaded owner and verify mounted/served sources and direct/proxy reads. Preserve
original runtime owners and scoped full-row digests. These are delivery failures,
not actual API outages or whole-product screen-reader/zoom certification.

## 7. Wrong / correct

Wrong: `isLoading ? spinner : cards`; Retry calls handleSearchAllJobs using the
current draft. Correct: keep cards mounted, show a named pending status separately,
and retry fetchJobs(resultRequest), including its submitted draft/success action.

See [page loading](./page-loading.md), [Browser search](../backend/job-browser-search.md)
and [filter recovery/reflow](./browser-filter-recovery-reflow.md). Draft clear,
readOnly pending input and guarded replace/refine/edit/discard focus follow
[Browser draft action focus](./browser-draft-action-focus.md); keep current-success
callback ownership when retrying original edit/narrow transitions.

The Result retry cases in `browserLayerActionFocus.spec.js` reuse its owned
read/delivery/snapshot harness. Dev/build ×three modes ×six layouts covers
Remove/Clear failure, repeated503 then200 retry, later text/mode drafts, original
callbacks/CSV/session and reload. Narrow enlarged cases cover initial recovery,
failed replacement, native Tab to Filters, late Company departure and an
unfocused programmatic trigger. Record activeElement before assertions; retain
all original100 native flows and44-table snapshots. Match captured body exactly,
keep gates released in finally, and verify owned resource/source/journal cleanup.
