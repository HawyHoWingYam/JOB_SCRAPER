# Job Detail Evidence and Field States

## 1. Scope / Trigger

Apply when changing the Job Detail section order, field copy, provenance,
section navigation, refresh or Manual field ownership. Keep the related hop and
bounded request contracts in `related-job-detail-navigation.md` and
`page-loading.md`; use the backend Job Intelligence product read contract.

## 2. Interface

`JobDetailModal` receives a root Job ID and reads the current public detail and
recommendations. Named section targets are Posting details, Job Description,
Skills, AI Insights, Company AI description and Related Jobs. Refresh job details
uses the existing current-detail/recommendation retry lifecycle.

## 3. Contracts

- Keep posting/Manual facts and Job Description before generated sections.
  Label saved posting, Manual input, governed Skills, saved AI output and shared
  generated Company description distinctly. These labels describe ownership;
  they do not add unverified model, cost, receipt or evaluation metadata.
- Read governed Skills only from an explicitly available composed `skill_state`.
  Never revive legacy `job.skills` when the state is unavailable or missing.
  Available empty enriched Skills say No governed skills recorded for this job:
  internal unresolved mentions may exist and remain hidden. Pending enrichment
  retains Awaiting AI enrichment output. Stale saved Skills/summary remain visible.
- Explicit Source availability determines whether its empty collections are
  evidence of absence. Missing/unavailable state says unavailable with a refresh
  path; it cannot establish no classification/label/type evidence.
- Related target origin is explicit in both AI-ranked and similarity payloads.
  Manual types remain readable despite unavailable Source attributes; preserve
  Source-unavailable guards for non-Manual targets. Do not infer origin from job_id.
- Pending Manual numeric experience belongs in Role Evidence as Entered experience.
  AI has not run and cannot be its availability gate. Shared experience formatting
  prioritizes actual numeric bounds over a not_specified level; existing enrichment
  already protects operator-authored bounds. Do not fabricate mixed provenance.
- Manual Employment Types are operator-owned assignments, independent of Source
  projection availability. Manual Entry intentionally has no Source projection;
  classification paths and Source employment labels are Not applicable to Manual
  Entry, rather than failures that a retry would resolve.
- Browser and detail reuse `utils/salaryDisplay.js`; cards receive numeric bounds
  and currency from the shared lexical/ranked producer.
- Preserve genuine salary text and units. Otherwise display finite structured
  numeric bounds, including zero, with their actual currency and one-sided limits.
  Do not invent a monthly/annual period. Missing salary/Description/location have
  field-specific copy; a missing Manual Description points to Edit Manual Job.
- Jump controls are native buttons. Scroll/focus the named `tabIndex=-1` section
  within the dialog without reads, mutations or route changes. Keep all sections
  visible in one page, with wrapping long content and a visible focus indicator.
- Explicit refresh repeats bounded current reads, preserves the hop path and
  Browser owner, and never repairs, saves or enriches. Keep the last accepted
  detail and Related Jobs evidence visible while that same-Job refresh is
  pending or fails; only a successful current GET replaces it. Navigation to a
  different Job still clears the old evidence before reading the new identity.
  Disable and guard refresh while editing; section jumps preserve the Manual
  draft. Existing Retry job details, Back and Close remain reachable after a
  transport failure.
- Preserve the shared API client's diagnostic request ID for detail and Related
  Jobs transport failures. Render `RequestDiagnostic` beside the original
  message when an ID is available, and clear it when the corresponding read or
  replacement navigation succeeds.
- Related Jobs keeps its visible loading copy in a polite `role="status"`
  live region while the recommendations read is pending, then replaces that
  status with the settled list, empty state or retryable error without changing
  the request lifecycle.
- Valid `posted_date` values keep their relative scan text but render as semantic
  `<time>` elements with a normalized ISO `dateTime`, visible absolute date/time,
  and explicit `Asia/Hong_Kong` timezone context from `formatControlDateTime`.
  Use the same representation for the primary detail and Related Jobs. Missing
  or invalid values stay `Posted date unavailable` and must not create a
  malformed `<time>` value. Do not label `created_at` as collected or
  `ai_enriched_at` as analyzed unless those product semantics are explicitly
  contracted.

## 4. Validation / Error Matrix

| State | Required result |
|---|---|
| Enriched, available empty Skills with internal candidate evidence | Governed-empty copy; no claim that extraction found no technical evidence |
| Missing/unavailable governed state with legacy skills | Unavailable; no legacy fallback |
| Source projection missing | Unavailable, with explicit bounded refresh |
| Source projection available but empty | Precise empty classification/label/type states |
| Manual types exist without Source projection | Preserve types; Source-only fields not applicable |
| salary_range absent; numeric 0–10000 USD | USD 0–10,000; no invented period |
| Saved Source salary text includes per month | Preserve exact text and units |
| Manual edit active | Jump keeps draft; refresh disabled |
| Refresh transport failure | Recoverable retry/Back/Close; original message plus copyable diagnostic ID when supplied; no writes |
| Related recommendations pending | `Loading related jobs...` is exposed as a polite status |
| Valid posted date | Relative copy and absolute timezone-aware `<time>` remain visible |
| Missing/invalid posted date | Neutral unavailable copy; no malformed `<time>` |

## 5. Good / Base / Bad

- Good: Description precedes generated interpretation, and stale Python remains
  visible beside its existing stale warning.
- Base: saved Source Description is absent; show the explicit missing state.
- Bad: infer no technical extraction from an empty governed Skills collection.
- Bad: overwrite Manual types with an unavailable Source projection's empty list.
- Bad: use `salary_min || ...`, losing a genuine numeric zero.

## 6. Verification

- `JobDetailEvidence.test.jsx` covers provenance/order, missing/unavailable/empty
  states, Manual numeric salary/types, keyboard jumps without requests or routes,
  GET-only refresh and edit protection. Existing dialog/Browser tests retain
  navigation, cancellation, deadlines, focus, stale-result ownership and
  related-recommendation status semantics while the similar-jobs read is pending.
- `test_job_detail_evidence_lifecycle.py` uses a parsed guarded empty `_test`
  PostgreSQL DB and real public create/GET/PATCH. Regress Manual field composition,
  hidden internal candidate mentions, stale saved outputs, unavailable vs empty
  Source evidence and exact read-only row snapshots.
- `jobDetailEvidence.spec.js` uses `job_detail_evidence_smoke_api.py` with
  `MANUAL_PRODUCT_EVIDENCE=1` on both canary and Playwright, plus
  `VITE_PROXY_TARGET` pointing to the owned API. Fixed vectors exercise similarity
  metadata without a model/quality claim. It verifies actual
  public detail/search/similar/Manual routes, persisted controlled evidence states,
  and a controlled transport outage. Verify desktop/narrow, keyboard, real save,
  Related Back, draft retention, read recovery and 320px long multilingual reflow.
  Compare exact rows in sixteen affected tables around read-only windows. No
  provider/model/Redis worker is required; seeded mutation outbox rows stay local
  to the owned DB and are not published. Separate intentional writes from reads.

## 7. Wrong / Correct

```jsx
// Wrong: unavailable governed evidence silently revives retired fields.
const skills = job.skill_state?.skills || job.skills;
// Correct: only explicitly available composed governed evidence is authority.
const available = job.job_intelligence_availability?.skills?.available === true
  && Array.isArray(job.skill_state?.skills);
```

## Scenario: recover incompatible successful Job Detail reads

### 1. Scope / Trigger

Apply to detail/similar GET acceptance. A200 status does not establish that the
body is a usable current Job or recommendation list. Do not apply this GET
boundary to Manual save acknowledgement/recovery.

### 2. Signatures

```javascript
apiFetchJsonResponse(url, options) // -> { data, requestId }
decodeJobDetail(data, currentJobId, requestId) // -> original compatible body
decodeJobRecommendations(data, currentJobId, requestId) // -> original envelope
```

### 3. Contracts

- Run decoders only after the existing private effect active/abort guard, before
  state commits. Keep independent15s/10s reads and existing navigation cleanup.
- Detail requires an object with exactly the requested nonblank string id and a
  string title. Validate supplied unsafe consumed text/collection values; a
  supplied Manual-editable flag must be boolean and an editable Job needs a
  usable Company identity. Do not validate UUID syntax in the presentation layer.
- Optional nullable/missing evidence remains compatible with existing unavailable
  presentation; extra keys and unknown string origins survive unchanged. Do not
  mirror every backend field or reinterpret numeric/date formatter contracts.
- Recommendations require source_job_id equal to the current Job, a string
  result_source, and an actual array of objects with usable unique IDs/string
  titles and safe consumed optional fields/types. [] is a genuine empty result;
  omitted/null/non-array lists and foreign source identities are read failures.
- Detail evidence arrays use the exact identities consumed by rendering keys:
  `employment_types[].code`, `source_classification_paths[].id` and
  `source_employment_labels[].id` must be unique within their supplied array.
  Duplicate identities are an invalid complete response; preserve opaque exact
  strings and allow repeated human labels when the identities differ. Never
  deduplicate or merge the delivered evidence.
- Unknown string ranking is compatible and neutral, with no score badge. AI and
  similarity retain their existing source-specific labels/reasons/score rules.
- Fail with fixed readable recovery copy and `ApiRequestError.code=INVALID_RESPONSE`,
  the original response/sent requestId and no invented HTTP status. Error owners
  use shared RequestDiagnostic; copy starts no request and success retry clears it.
- Retry remains explicit current GET-only, repeats both reads and leaves Browser
  scope/draft/hash and Manual command ownership intact. Recovery controls have a
  scoped44px minimum height and wrap within the dialog at enlarged narrow text.

### 4. Validation & Error Matrix

| Delivery | Outcome |
| --- | --- |
| Null/unreadable JSON or foreign detail identity | Recoverable detail alert; no foreign title/editor |
| Missing/foreign-source/duplicate-ID recommendations | Independent related alert; no fabricated empty list or ambiguous actions |
| Genuine [] | No related jobs available |
| Optional/null evidence or extra metadata | Preserve original compatible body and neutral field fallback |
| Unknown string ranking | Neutral source copy; no similarity badge |
| Obsolete success/failure after replacement | Ignore before domain decode; no old diagnostic/focus/editor |
| Successful explicit retry | Current detail/list; clear owning diagnostic; GETs only |

### 5. Good / Base / Bad

- Good: a successful but unreadable body keeps the read's diagnostic and retry.
- Base: current empty recommendations remain a valid empty result.
- Bad: accept200/null as a blank dialog, use missing recommendations as [], or
  display/edit a body whose internal Job identity differs from the requested one.

### 6. Tests Required

- `jobDetailResponses.test.js` covers consumed-field/identity/unique-list rules,
  compatible null/missing/extra/unknown values, same-body return and original ID.
- `JobDetailResponseRecovery.test.jsx` runs actual component/shared client over
  controlled fetch: null/foreign/unreadable detail, missing/foreign/duplicate
  recommendations, copied original ID with no requests, current GET recovery,
  neutral unknown ranking and old resolve/reject after root replacement.
- API client tests cover success header/sent-ID fallback, unchanged plainJSON,
  parse failure, body timeout/caller abort and existing HTTP/explicit retry policy.
- `jobDetailResponseRecovery.spec.js` reads production API bodies over a fresh
  guarded owned PG before selected controlled200 deliveries. Native Clipboard
  write/read equality, exactly two current GETs per explicit retry, unchanged19-table
  snapshots, Browser draft/hash/opener and recovery geometry run on dev/current
  build at1366/760/320. Narrow uses200% root text/forced colors/reduced motion;
  this is not a claim about browser zoom, assistive technology or fault frequency.
  Keep original actual `jobDetailEvidence.spec.js` read/save/navigation/search/CSV
  flows separate from controlled fault delivery and clean exact owned resources.

### 7. Wrong / Correct

```javascript
// Wrong: status/absence manufacture current detail or a successful empty list.
setJob(data);
setRelatedJobs(data.recommendations || []);
// Correct: after current/abort guards, accept the consumed current read contract.
setJob(decodeJobDetail(data, activeJobId, requestId));
const result = decodeJobRecommendations(data, activeJobId, requestId);
setRelatedJobs(result.recommendations);
```
