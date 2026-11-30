# OfferToday Keyword CSV Review and Reflow

## 1. Scope / Trigger

Apply when changing the keyword catalog, CSV review, confirmation feedback or
native controls in `OfferTodayKeywordPacksPage`. Backend CSV authority remains
in [OfferToday production contracts](../backend/offertoday-production-crawl.md).

## 2. Signatures

```text
GET  /api/offertoday-keyword-packs
GET  /api/offertoday-keyword-packs/csv
POST /api/offertoday-keyword-packs/csv/preview {csv_content}
POST /api/offertoday-keyword-packs/csv/confirm {confirmation_token,csv_hash}
decodeOfferTodayKeywordCatalog(payload) -> original payload | OfferTodayKeywordPayloadError
decodeOfferTodayKeywordPreview(payload) -> original payload | OfferTodayKeywordPayloadError
```

Preview diff rows contain `row`, `classification_id`, `keyword`,
`normalized_keyword`, `enabled`, `notes`, and `action` (`add`, `update`,
`disable`, `unchanged`). Confirmation returns added/updated/disabled counts,
CSV hash and resulting enabled counts; there is no `applied` boolean.

## 3. Contracts

- Decode catalog and preview responses after checking their current request
  owner, before either payload enters state. The local
  `offertodayKeywordResponses` module throws with `kind` and a concrete `path`;
  use the existing normalized error presentation rather than treating a
  malformed HTTP 200 as an empty catalog or a usable proposal.
- Catalog requires an object envelope and an `items` array. Each row requires
  a unique nonblank `id`, nonblank classification ID/label, keyword text and an
  actual boolean `enabled`. Supplied notes/timestamps/normalized keyword and
  fingerprint fields accept text or null; supplied runtime counts accept
  nonnegative safe integers and duplicate rates accept finite numbers or null.
  Supplied enabled-count maps require nonblank keys and nonnegative safe integer
  values. Preserve valid empty catalogs, legacy omitted metadata and unknown
  fields; return the original object without coercion, filtering or mutation.
- Preview requires a boolean `valid` and an array `diff` whenever `valid=true`.
  Supplied diff rows require nonnegative safe integer line numbers, nonblank
  classification/keyword/normalized-keyword identity, unique classification
  plus normalized-keyword pairs, a known action and an actual boolean enabled
  value. Supplied diagnostics require object rows with readable code/message;
  row zero is valid for file-level issues. Stale-label warnings additionally
  require the two label strings consumed by the review. Supplied workload
  counts are nonnegative safe integers; the workload delta is a signed safe
  integer. Supplied count maps retain their object shape and integer values.
- A valid preview with changed rows also requires nonblank confirmation token
  and CSV hash plus the resulting enabled-count map. No-op and legacy invalid
  previews may omit whole optional metadata groups. These presentation checks
  preserve extra metadata and leave token/hash authority with the backend and
  existing receipt verification. Malformed previews stay absent and require a
  new explicit upload; recovery cannot trigger confirmation or download.
- Render proposed authored values from the server review before an explicit
  confirm. Do not invent old values from the current catalog. Keep full notes
  as text, including newlines and commas.
- `diff.length` is reviewed rows, not changes. Exclude `unchanged` from the
  change count; show those rows in a native details disclosure. A no-change
  preview disables confirm and sends no command.
- Render server enabled counts/workload delta without generating dispatch
  targets. Explain omitted-row preservation and runtime-owned evidence columns.
- Preview may persist review authorization, but must not mutate catalog rows
  or the mutation audit log. Confirmation sends the exact token/hash once;
  never opt into automatic command retries.
- Known `KEYWORD_CSV_REVIEW_STALE` invalidates token usability, retains proposed
  text, invalidates pre-command catalog reads and requires a new explicit upload.
  Invalid preview errors remain readable.
- Catalog reads, command feedback and CSV downloads have independent state and
  controller identities. Clear only the relevant stream's error. Retain rows
  and filter during refresh/failure, label possibly stale data, and distinguish
  initial unknown data from a successfully read empty catalog.
- Each error owner retains normalized {message, requestId} or null. Named
  catalog, download and review/confirmation alerts render the human message and
  shared RequestDiagnostic, keyed by request ID to reset old copy feedback.
  Preserve the supplied ID with the curated stale/unknown confirmation and
  60-second download timeout messages. Without an ID, show no placeholder or
  copy action. Clipboard copy starts no request and never makes a token usable;
  GET recovery clears only its read error, leaving a command diagnostic intact.
- Validate confirmation receipt hash, non-negative integer action counts and
  the complete resulting enabled counts against the review. Accepted writes
  clear preview and start an independently owned GET. Read failure preserves
  the accepted notice and provides GET-only recovery; never replay a command.
- Network, timeout, 5xx and unverifiable receipts are unknown outcomes, because
  the transaction may have committed. Retain proposals, disable old token use,
  abort pre-command reads and pending CSV downloads, and offer explicit GET
  inspection before a fresh upload. Never infer rollback or applied success.
- CSV uses the shared Blob client with a 60-second acquisition/body deadline,
  structured errors and caller cancellation. Show pending/cancel/explicit retry;
  success says CSV prepared and browser download requested, without claiming
  disk save. Accepted or unknown confirmation invalidates an older pending CSV.
- Cleanup invalidates refs before aborting all three streams. Only a current,
  non-aborted controller can commit success/error/finally or save a Blob. Check
  command identity after File.text before issuing preview. Late obsolete reads
  and downloads cannot clear a newer pending request.
- CSV downloads additionally use shared watchRequestRoute for the actual hash
  captured at start. It invalidates/aborts the current download on departure while
  a lazy destination retains outgoing DOM, and checks pre-notification success/
  error acceptance. Its dispose rechecks that gap and removes the exact listener;
  abort cleanup also removes it when a fake ignored-abort body stays pending.
  Navigation clears only download state quietly. Explicit Cancel and accepted/
  unknown confirmation cancellation keep their existing notices; catalog/filter/
  preview state remains independent. Returning cannot revive an old CSV or let
  its finally clear a newer download. App dirty guards and transport remain intact.
- Use the server `row` field, including in tests: quoted embedded newlines mean
  physical CSV line numbers differ from an array index plus two.
  Diagnostic row zero identifies a file-level problem and displays `CSV file`;
  a positive supplied line displays `Row N`. A compatible diagnostic with no
  line displays `CSV review`. Apply this prefix to errors and ordinary warnings
  as well as stale-label explanations. Do not use truthiness for row zero or
  render `Row ?`/`Row undefined`; keep the original message/code and warning order.
- Zero page/panel grid minima and bounded native file/filter controls keep
  1366/760/320px at 100%/200% root text size within available width. Native input
  values and file selector button use inherited rem text (14/28px).
- The catalog is a named, focusable horizontal scroll region. The table owns
  its genuine two-dimensional width. Normal table words stay intact; arbitrary
  long notes may wrap. A page-level `overflow-wrap:anywhere` must be overridden
  on the table, or width checks can pass while readable words are fragmented.

## 4. Validation & Error Matrix

| Condition | Required behavior |
|---|---|
| Mixed add/update/disable/unchanged CSV | Accurate count and full proposed rows before confirm |
| Unchanged round trip | No catalog changes; disabled confirm; no audit mutation |
| Duplicate normalized CSV identity | Row error; disabled confirm; unchanged catalog |
| Catalog HTTP 200 with malformed containers/rows or duplicate IDs | Read error; retain accepted rows/filter and provide GET-only retry |
| Preview HTTP 200 with malformed rows/diagnostics or incomplete changed-row authority | Review error; no proposal/confirm; explicit upload recovery |
| Valid empty catalog, invalid legacy review or unchanged preview | Preserve compatible empty/invalid/no-op behavior |
| File-level CSV parse issue (`row=0`) | `CSV file: <server message>`; invalid review remains unconfirmable |
| Row issue after quoted embedded newlines | Use the supplied physical line; no array-index inference |
| Compatible error/warning omits row | `CSV review` prefix; no invented line number |
| Stale/consumed review | Server409; no mutation; fresh-upload guidance |
| Initial read fails while download starts | Read failure remains; no false empty catalog |
| Accepted confirmation followed by GET503 | Retain accepted outcome/rows/filter, stale label and GET-only retry |
| Lost/malformed confirmation receipt | Unknown outcome, retained proposals, unusable old token, explicit catalog check |
| Catalog and CSV errors coexist | Both supplied IDs remain independently copyable; recovering one retains the other |
| Copy an unknown confirmation diagnostic | Copy the supplied ID without replay; explicit catalog inspection is GET-only |
| Replacement diagnostic ID | Clear previous Copied feedback; preserve the new readable error and exact supplied ID |
| Download pending/cancelled/timed out | Visible pending/cancel/retry; obsolete CSV never downloads |
| Lazy navigation accepted before outgoing view unmounts | Abort the current CSV and suppress obsolete download/error feedback without a cancellation notice |
| Actual hash changes before response acceptance/event dispatch | Reject old success/error and invalidate its owner; returning cannot revive it |
| Pre-command read settles after accepted/unknown confirm | Ignore its success/error/finally; preserve newer catalog authority |
| Native controls at narrow enlarged text | Bounded controls, readable enlarged values, preserved keyboard picker/filter |
| Wide catalog columns | Named region scrolls by keyboard; main remains bounded |

## 5. Good / Base / Bad Cases

- Good: three changed rows and one unchanged row display three changes, with
  separate readable proposals and disclosure before one explicit confirmation.
- Base: download and upload unchanged CSV explain no changes and send no confirm.
- Bad: raw JSON counts and `diff.length` conceal proposals and overstate changes.
- Bad: an otherwise bounded table splits `Technology` across lines because it
  inherits page-wide arbitrary wrapping.

## 6. Tests Required

`OfferTodayKeywordPacksPage.test.jsx` covers proposed values/counts, no-op block,
stale-token recovery, current-label warnings and invalid feedback/inspection.
`OfferTodayKeywordRequests.test.jsx` covers independent errors, unknown/zero/
retained state, GET-only recovery, obsolete success/failure/finally, file-text
continuation, POST/read/download exit cancellation and unknown confirmations.
It also covers pre-notification departure/changed-keyword hash, persistent return
with old success/failure, a newer pending download, retained filter/read count and
exact listener cleanup. Browser export ownership tests exercise the same utility.
Diagnostic regressions additionally cover initial/retained catalog errors,
independent recovery in either order, replacement copy state, timeout wording,
preview/stale/known/unknown confirmation errors and absent IDs. Keep all earlier
request, token and navigation assertions.
`offertodayKeywordResponses.test.js` covers full/empty/legacy/unknown payloads,
exact identity retention without mutation, malformed paths, duplicate catalog
and proposal identities, real booleans, diagnostic row zero, signed workload
delta and required changed-row authority. Page tests reject initial/retained
malformed catalog and malformed preview responses, retaining rows/filter and
isolating confirmation/download from retry. `e2e/keywordResponseValidation.spec.js`
exercises controlled HTTP delivery in dev/build across 1366/760/320px at
100%/200% text, explicit retry/reupload/confirm-once/download/reload and no
rendering errors. Scope interception to URL path `/api/`; a glob `**/api/**`
also intercepts Vite `/src/api/*.js` modules and makes development evidence
invalid. These controlled deliveries do not establish PostgreSQL transactions
or provider behavior; retain the separate native canary evidence below.
`e2e/keywordCsvDiagnosticLocations.spec.js` covers file-level parse errors,
physical row7 after quoted multiline notes, invalid enabled values, stale-label
warnings, corrected upload, one native Enter confirmation, exact UTF-8 CSV and
reload in controlled dev/build deliveries across six layouts. Component tests
also cover omitted diagnostic rows and ordinary warning/code fallbacks.
An isolated execution of the unchanged `_parse_csv` AST verifies row-zero parse
issues and physical-line preservation without application/database imports;
this probe is parser evidence and does not establish a native API transaction.
`api/offertodayKeywordPacks.test.js` covers complete-body Blob deadlines,
structured errors, silent caller cancellation and matching/unverifiable receipts.
`e2e/offertodayKeywordReview.spec.js` requires explicit `KEYWORD_READONLY_API_URL`
for actual catalog reads and `KEYWORD_CANARY_API_URL` for actual writes. The
standalone canary refuses any name except `keyword_review_browser_test` before
app database import and requires an empty owned database at startup.

Verify actual download/edit/preview/catalog non-mutation/confirm/reload,
omitted/unchanged rows, runtime evidence, audit summary, consumed token and
409 replay. Verify invalid/no-op/stale recovery, six-size geometry, native
keyboard chooser/disclosure/scroll, intact table words, shared row digests and
cleanup. Opt-in skips and interrupted/harness-failed runs are not passing evidence.
`e2e/offertodayKeywordRecovery.spec.js` reuses that same actual owned PostgreSQL
canary for committed-confirm/read failure, native cancelled/retried/timed-out
CSV, obsolete reads, route exit and committed-but-lost/malformed/mismatched
receipt recovery. Only selected response delivery is held/failed/altered; data
and transactions come from the actual API. Account for StrictMode initial
reads by measuring the initial count, rather than assuming one mounted GET.

e2e/keywordDownloadNavigation.spec.js uses an explicit owned PostgreSQL harness,
actual catalog and completed CSV delivery plus held dev/build Add Job module.
It verifies outgoing DOM/Loading view, actual ERR_ABORTED, no obsolete feedback/
download, retained filter/catalog, Manual dirty refusal/explicit return, a fresh
exact four-row CSV with Chinese/quoted multiline notes, reload and full-row table
digests. Run24 cases (two outcomes ×six layouts ×dev/build); narrow200 includes
forced colors/reduced motion. Rerun the existing24 Browser cases when changing the
shared owner. API startup requires a parsed *_test URL and empty schema; browser
flows allow only reads and never invoke keyword preview/confirm. Cancellation
does not prove that server read work stopped.

e2e/keywordRequestDiagnostics.spec.js uses a guarded owned PostgreSQL harness
for24 dev/build cases: read and command flows across six layouts. Selected actual
HTTP200 deliveries become503 with supplied X-Request-ID headers. Read flows copy
replacement/coexisting IDs, independently recover and download/reload, retaining
all44 full-row table digests. Command flows persist a preview, explicitly upload
again and commit exactly one addition before losing its acknowledgement. Copy
and explicit GET inspection cannot replay confirmation; a downloaded no-op
review disables confirm. Verify three reviews, one consumed token and one audit,
with the other41 table digests unchanged. Test reset is setup only. Check native
keyboard/pointer clipboard, selectable wrapping IDs,44px bounded copy controls
and narrow200 forced colors/reduced motion; clean and recheck owned resources.

## 7. Wrong vs Correct

```javascript
// Wrong: unchanged reviewed rows are reported as changes.
const changeCount = preview.diff.length;
// Correct: render these proposed rows and disclose unchanged rows separately.
const changes = preview.diff.filter(row => row.action !== 'unchanged');

// Wrong: HTTP 200 alone does not establish a renderable catalog.
setCatalogRead({ data, pending: false, error: null, stale: false });
// Correct: after the current-owner check, reject the complete malformed payload.
setCatalogRead({
  data: decodeOfferTodayKeywordCatalog(data),
  pending: false, error: null, stale: false,
});
```
