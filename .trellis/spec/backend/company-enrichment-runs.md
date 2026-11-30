# Company Enrichment Run and Krill Web Search Contracts

## 1. Scope / Trigger

Use this contract when changing custom LLM transports, AI profile tests,
Company runtime capabilities, Company Enrichment run creation/execution, or the
Companies Web Search control.

The configured Krill profile has two operation-specific contracts. Ordinary
Job and Company generation uses OpenAI-compatible Chat Completions. Explicit
Company Web Search uses OpenAI-compatible Responses with the native search
tool. Adapter support alone is not evidence that the configured relay accepts
search; availability requires a successful probe for the current profile
fingerprint.

Job Enrichment never requests or exposes Web Search.

Company generation SQL/Session/provider ownership follows
[Company generation dispatch](./company-generation-dispatch.md).

## 2. Signatures

Provider format and operations:

```text
custom_api_format = "openai_chat_completions"
POST {custom_base_url}/chat/completions
POST {custom_base_url}/responses

LLMClient.generate(prompt, web_search=False) -> str
LLMClient.generate_json(prompt, web_search=False) -> dict
LLMClient.probe_web_search(prompt) -> {ok, output_types}
```

Company run API and service:

```http
POST /api/companies/enrichment-runs/{run_id}/retry-failed
```

```http
POST /api/companies/enrichment-runs
Content-Type: application/json

{
  "mode": "generate_missing",
  "requested_limit": 50,
  "regenerate_confirmed": false,
  "web_search_enabled": false
}
```

```python
CompanyEnrichmentRunService.create_pending_run(
    *,
    mode: Literal["generate_missing", "regenerate_existing"],
    requested_limit: int,
    company_ids: list[UUID] | None = None,
    web_search_enabled: bool = False,
) -> CompanyEnrichmentRun | None

CompanyEnrichmentRunService.create_retry_run_from_failed_items(
    run_id: str,
) -> CompanyEnrichmentRun | None

CompanyEnrichmentService.enrich_company_description(
    company,
    db,
    force: bool = False,
    web_search_enabled: bool = False,
) -> dict
```

Persisted columns:

```text
company_enrichment_runs.web_search_enabled BOOLEAN NOT NULL DEFAULT FALSE
company_enrichment_runs.mode VARCHAR(32) NOT NULL
company_enrichment_runs.requested_limit INTEGER NOT NULL
companies.website VARCHAR(2048) NULL
companies.ai_description_updated_at TIMESTAMP NULL
app_runtime_settings.companies_web_search_last_test_status VARCHAR(32) NULL
app_runtime_settings.companies_web_search_last_tested_at TIMESTAMP NULL
app_runtime_settings.companies_web_search_last_test_error TEXT NULL
app_runtime_settings.companies_web_search_last_test_latency_ms INTEGER NULL
app_runtime_settings.companies_web_search_last_test_fingerprint VARCHAR(128) NULL
```

## 3. Contracts

### Provider routing

- Ordinary `openai_chat_completions` calls send `messages`, use
  `/chat/completions`, allow 4096 output tokens, and use a 120-second timeout.
- Explicit `web_search=True` delegates through the same profile credentials to
  `/responses`, sends `tools: [{"type": "web_search"}]`, sets
  `reasoning.effort="low"`, allows 4096 output tokens, and uses a 180-second
  timeout.
- Custom operations make at most two total attempts and retry only transport
  timeouts/connections, HTTP 429, or HTTP 5xx failures.
- Empty, malformed, truncated, non-object, missing-final-message, unsupported
  tool, and invalid JSON results are non-retryable contract failures.
- A successful search probe contains both a typed `web_search_call` output item
  and non-empty final message text.

### Capability and run intent

- The Company profile test records ordinary model health separately from Web
  Search health. A failed or unsupported search test does not make ordinary
  Company generation unavailable.
- `ai.companies.web_search.available` is true only when the Company profile is
  ready, the search status is `passed`, and the stored search fingerprint
  exactly matches the current Company profile fingerprint.
- Missing, failed, unsupported, or stale probe state fails closed and exposes a
  bounded actionable reason.
- `web_search_enabled` is per-run, explicit, persisted, and default-off. An
  existing active run is returned unchanged; a later request cannot alter its
  mode.
- A new `web_search_enabled=true` request returns HTTP 409 unless the current
  Company capability is available.
- A newly created failed-item retry also checks current Company profile
  readiness and the original run's persisted Web Search intent. If readiness
  or requested search capability is unavailable, return actionable HTTP 409
  before creating, committing or scheduling a retry. Preserve source run/items
  and Company description/timestamp. An existing active run takes precedence
  and is returned unchanged before these new-retry checks. Ordinary retry does
  not require a successful search probe.
- Execution reads the persisted run flag. Disabled runs use ordinary
  generation; enabled runs search. Search failure fails the item and never
  falls back to an unlabeled ordinary description.
- `generate_missing` selects non-deleted Companies whose `ai_description` is
  null/blank, ordered by `created_at ASC, id ASC`.
- Blank uses the frontend's ECMAScript `String.trim()` character set, including
  tabs, line breaks, NBSP, Unicode spaces, and BOM. Zero-width space remains
  content. `app.utils.company_descriptions` owns the Python predicate and
  NULL-safe SQL `length(trim(coalesce(column, ''), characters)) > 0` expression.
  Company list Pending/Ready filters and Pending-first order, global run
  selection, legacy batch filtering, and execution skip decisions share it.
- Company list `pending` and `ready` reads omit the constant pending-first sort
  key and order directly by `created_at DESC, id DESC`; `all` retains
  pending-first ordering. Fresh metadata and the idempotent
  `upgrade_company_list_indexes` command provide measured partial indexes for
  those two status predicates without changing run selection or response
  fields.
- Never use SQL default `trim(column)` or `column == ''` for this contract;
  PostgreSQL's default trim does not express the UI's complete whitespace set.
  Description normalization rejects all-blank provider output, including BOM;
  stored descriptions are not rewritten merely to classify their status.
- Model output whitespace folding uses that same explicit character set, then
  checks usability after removing Markdown links. Python default `split/strip`
  must not redefine empty: e.g. U+0085 and U+001C remain content under this
  product contract, just as in JavaScript trim and the persisted SQL predicate.
- `regenerate_existing` selects non-deleted Companies with non-blank
  descriptions, ordered by `ai_description_updated_at ASC NULLS FIRST, id ASC`,
  and requires `regenerate_confirmed=true`.
- `requested_limit` is a positive operator-entered quantity with no product
  maximum. The run freezes `min(requested_limit, eligible_count)` item IDs;
  runtime concurrency remains separately bounded.
- Run mode, requested limit, frozen IDs, and Web Search intent are persisted.
  Failed-item retry reuses only the original failed IDs with the original mode,
  limit, and Web Search intent; it never selects a replacement cohort.
- Company UI names global new-run scope before execution, independently of list
  search/status/page. Run size is a requested upper bound, not a visible-row count
  or guaranteed number of items. Regenerate confirmation includes validated
  quantity/global scope/saved-description eligibility/successful replacement;
  failed retry describes only original failed IDs and persisted intent. Follow
  [Company run presentation](../frontend/company-run-outcomes.md).
- A committed `pending` run whose items are all still pristine is durable queued
  work. API startup recovery leaves it pending and reschedules it through the
  existing in-process execution seam. Execution claims the run atomically before
  processing items; repeated recovery or dispatch may observe the same run but
  only the claimant may transition it to `running` and execute it.
- A pending run with any started/completed item is treated as interrupted work,
  recovered with the existing restart-failure message, and is never rescheduled.
  A pending run with no items is malformed data and is neither rescheduled nor
  claimable.
- Successful Generate or Regenerate writes `Company.ai_description` and
  `ai_description_updated_at` together. Failed Regenerate preserves both old
  values. Search calls, citations, result objects, and page content remain transient.

### Diagnostics

- Logs and persisted/API errors may include provider/operation, endpoint kind,
  status, content type/length, received length, request ID, latency, envelope
  shape, exception type, and body SHA-256.
- A raw preview may show only safe shape information such as `{}`, `[]`, JSON
  top-level keys/count, or non-JSON byte length.
- AI profile configuration probes may return a bounded (maximum 512-character)
  `detail.error_message` for `ProfileRuntimeNotReadyError` and
  `LLMProfileNotReadyError`, because their messages contain only the profile
  scope and required setting/provider-format names. Do not pass arbitrary
  provider or transport exception text through this path; keep those errors
  behind `safe_llm_error_message` summaries.
- Never include credentials, authorization headers, prompts, full job/company
  text, model output text, provider error bodies, citations, or webpage content.

## 4. Validation & Error Matrix

| Condition | Required result |
|---|---|
| Job profile ordinary generation | Chat Completions; no search tool |
| Company run omits `web_search_enabled` | Persist and return `false` |
| Company run requests search with current passed probe | Persist `true`; use Responses search during execution |
| Company search probe is absent, failed, unsupported, or stale | Capability unavailable; requested run returns 409 |
| Failed-item retry requests search but the current probe is absent, failed, unsupported, or stale | HTTP 409 with the current capability reason; no new run or extraction; retained source results unchanged |
| Failed-item retry has changed/failed ordinary Company readiness | HTTP 409 with actionable readiness reason before persistence/scheduling |
| Active run exists while retry of an older run is requested | Return active run unchanged; do not schedule a second operation |
| Company ordinary probe passes but search probe fails | Ordinary Company generation remains ready |
| AI profile configuration probe rejects an incomplete draft | Return 422 with a bounded actionable `detail.error_message`; do not replace it with a generic exception-type summary |
| Active run exists and new request uses a different mode | Return active run's persisted mode unchanged |
| Search-enabled item gets timeout/connection/429/5xx | Retry once, then fail item if still unsuccessful |
| Search-enabled item gets 400, malformed envelope, missing final text, or invalid JSON | Fail immediately; no fallback |
| Chat response is `{}` or lacks `choices[0].message.content` | Non-retryable shape failure with safe shape/hash diagnostics |
| SSE event is malformed or lacks a terminal event after deltas | Non-retryable shape failure; never accept partial text |
| Company already has an AI description in a global run | Exclude from the run; do not overwrite |
| `requested_limit <= 0` or is not an integer | HTTP/Pydantic 422; create no run |
| Regenerate omits confirmation | HTTP/Pydantic 422; create no run |
| Requested quantity exceeds eligible count | Freeze every eligible Company; do not reject or cap to a product constant |
| Generate has no blank descriptions / Regenerate has no existing descriptions | Return `{status: "empty", run: null}` |
| Retry source run has no failed items and current execution gates pass | HTTP 400 |
| Regenerate item fails | Mark item failed; preserve its prior description and timestamp |

## 5. Good / Base / Bad Cases

- Good: the Company profile's current fingerprint passed a real Responses
  search probe; the operator explicitly checks Web Search; the run persists
  `true` and stores only the final description.
- Base: the operator leaves the checkbox off; Company generation uses Chat
  Completions and behaves like ordinary enrichment.
- Good: the operator requests 100,000 Generate items and 73 are eligible; the
  run persists `requested_limit=100000` and freezes the 73 oldest eligible IDs.
- Good: confirmed Regenerate processes the least recently generated Companies;
  a failed item keeps its previous description while successful items receive a new timestamp.
- Bad: infer search from `client.supports_web_search()` and automatically send
  every Company request to Responses. Local adapter support does not prove the
  relay accepts the operation and removes operator intent.
- Bad: catch a search error and silently call ordinary generation. The saved
  result would be labeled as searched when it was not.
- Bad: run `safe_llm_error_message` over a profile-readiness validation error
  and return only `LLM operation failed (error_type=ProfileRuntimeNotReadyError)`;
  the operator cannot tell which setting to correct.
- Bad: log `str(exc)` or an extracted response preview. Provider exceptions and
  outputs can echo prompts, authorization data, or searched content.

## 6. Tests Required

- Provider tests assert Chat/Responses endpoint routing, request shapes,
  budgets, timeouts, typed search output, and Job requests without tools.
- Regression tests cover `{}`, provider error envelopes, incomplete reads,
  bounded retry, malformed/truncated JSON, non-object envelopes, malformed or
  incomplete SSE, missing final messages, and invalid JSON without retry.
- Security tests assert keys, prompts, provider bodies, extracted text,
  citations, and webpage content are absent from exception messages and logs.
- Runtime settings tests assert passed/failed/unsupported search states and
  exact fingerprint invalidation without blocking ordinary Company readiness.
- Settings API tests assert incomplete Job and Company profile probes preserve
  their bounded readiness diagnostic in the 422 `detail.error_message` field,
  while arbitrary provider failures remain summarized.
- API/service tests assert default false, 409 when unavailable, active-run mode
  precedence, persisted execution intent, deterministic Generate/Regenerate
  ordering, arbitrary positive limits, frozen identities, retry preservation,
  atomic description/timestamp writes, and no fallback/persistence on failure.
- Companies UI tests assert default-off, unavailable reason, explicit boolean
  POST, Mode and Run size payloads, no input maximum, Regenerate cancellation
  and confirmation, retry-failed action, and persisted active-run intent. Job
  surfaces must contain no Web Search control.
- Retry UI uses `apiFetchJson` for the bounded explicit POST and preserves the
  backend rejection reason. A rejected retry keeps the failed source reviewable,
  releases action state and allows a later explicit click; never automatically
  repeat a mutation. Item outcomes belong to a run ID: clear them synchronously
  when that ID changes, reject late old responses, and retain same-ID outcomes
  during a refresh. Until the retry's own items arrive, do not infer membership
  from the original failure.
- `test_company_description_lifecycle.py` exercises real PostgreSQL through
  list/detail/run/item/legacy batch HTTP routes, replacing only external LLM and
  profile readiness boundaries. Verify whitespace partitions, deleted exclusion,
  frozen ordering, description/timestamp writes, and failed regeneration
  preservation. Retry regressions additionally verify actual saved runtime
  metadata/fingerprint rejection, ordinary/search intent, exact frozen cohort,
  active reuse and retained source results. Company persistence fixtures require
  guarded `_test` URLs.
- `frontend/e2e/companyDescriptionWorkflow.spec.js` uses the isolated
  `tests/e2e/company_description_smoke_api.py` and real production routes/services
  with a deterministic LLM. Verify Needs AI -> Generate -> AI Ready and saved
  details and failed Regenerate -> stale-capability rejection -> explicit
  accepted retry -> successful replacement. Hold the retry's real item response
  to verify old failure disappears before new items arrive; verify descriptions
  remain saved until replacement and source-run results remain unchanged.
  Startup refuses non-`_test`/nonempty databases; no live provider calls.
- Company detail text uses the same usable-description check as its status;
  whitespace-only content shows the missing-description message.
- `companyGenerationScope.spec.js` uses four explicit fresh default3-Company
  canaries with the existing read-only snapshot wrapper. From an actual zero-row
  filtered list, verify Generate5 freezes2 missing IDs and Regenerate1 selects
  the saved-description null-time ID outside shown results. Native cancellation
  and subsequent read/modal return preserve all44 owned table digests; accepted
  commands preserve exact payload/limits/list drafts at desktop/narrow dev/loaded.
- Empty-schema bootstrap tests assert the Company enrichment tables and current
  columns are present in metadata; no in-place schema upgrade test exists.

## 7. Wrong vs Correct

### Wrong

```python
if llm.supports_web_search():
    description = await llm.generate(prompt, web_search=True)
except Exception as exc:
    logger.warning("search failed: %s", exc)
    description = await llm.generate(prompt)
```

This auto-enables search, leaks raw exception details, and silently changes the
meaning of the persisted result.

### Correct

```python
description = await llm.generate(
    prompt,
    web_search=bool(run.web_search_enabled),
)
company.ai_description = description
company.ai_description_updated_at = utc_now()
db.commit()
```

Create the run only after the current-fingerprint capability gate passes. Let a
search failure fail the item, and record only bounded exception type/status and
response shape/hash diagnostics.

For profile configuration tests, preserve only the typed readiness diagnostics:

```python
if isinstance(exc, (ProfileRuntimeNotReadyError, LLMProfileNotReadyError)):
    return bounded_message(str(exc), limit=512)
return safe_llm_error_message(exc)
```

## Scenario: bounded visible Company run-item reads

### 1. Scope / trigger

Company pages need item outcomes for accepted visible cards/details. Full frozen
run membership remains execution/retry authority; shipping every item on each
poll grows with operator-entered run size and is unnecessary for25 shown records.

### 2. Signatures

`GET /api/companies/enrichment-runs/{run_id}/items` still returns `{items:[...]}`.
Optional repeated `company_ids=<UUID>` query parameters accept1..100 entries.
`list_run_items_or_none(run_id, *, company_ids:list[UUID]|None=None)` returns
ordered matching items, [] for existing empty/unmatched run, None for missing run.
Omitted scope preserves full legacy read. Execution `list_run_items` is unchanged.

### 3. Contracts

- Deduplicate requested IDs; intersect with this run's actual item membership.
  Order by position ASC/id ASC. Preserve every legacy serialized item field.
- Keep scoped predicate in LEFT JOIN ON so a known run with no matching item
  survives as an empty response. Filtering the joined rows in WHERE would lose
  that distinction. Missing runs return404; explicit direct-service [] returns
  no items, never a full read. Both full/scoped projection use one SELECT.
- Invalid UUID/empty string/101 parameters return422 before item query;100 valid
  repeated IDs are accepted. Query size is a read bound, not a product run cap.
- No mutation, Company lazy projection, schema/index/provider/command change.
  Global run aggregates and original failed-ID retry remain unchanged.

### 4. Validation / error matrix

| Read | Result |
| --- | --- |
| Scope omitted | Complete legacy rows/fields/order |
| Requested visible IDs/duplicates | Exact intersection once, position/id order |
| Known off-run/unknown IDs | Empty items, status200 |
| Existing run with no items | Empty items, status200 |
| Missing run with/without scope |404 |
| Invalid UUID/empty string/>100 query entries |422 |
| Direct service empty scope | Existing run[], missing runNone; no full fallback |

### 5. Good / base / bad

Good: a5000-item run's25-ID read returns only25 matching outcomes, one SQL.
Base: older API consumers omit company_ids and retain complete membership reads.
Bad: cap generation quantity or silently truncate an unscoped legacy response.

### 6. Tests required

Actual PG Company lifecycle cases cover exact subset/full equality/order, one
query, duplicates/100 entries/off-run, known empty/missing/explicit empty scope,
invalid UUID/empty/101 validation and unchanged legacy reads. Compare owned
all44 table digests and benchmark1/100/1000/5000 full/25-row read bytes/timing.
Native populated Company test uses production API/PG and5000 frozen items;
owned fixture controls set running/terminal evidence without execution. Compare
exact digests within each stable phase and restore the initial terminal snapshot.
Verify bounded actual payload/URL, paging/query/zero/retained failure/retry,
polling, old scope cancellation, saved detail and original command consumers.

### 7. Wrong / correct

Wrong: `query.filter(Item.company_id.in_(ids))` after the outer join, making a
known unmatched run indistinguishable from a missing run.
Correct: add Company ID predicate to the join condition; retain parent presence
and return [] for a known unmatched scope while preserving404 for missing runs.

## Scenario: current Company identity and run metadata snapshot

### 1. Scope / trigger

Use for current/exact Company run GETs. Sequential run and running-item reads
can combine a prior current_company_name/counts with a later current_company_id
at a concurrent handoff, or clear the name while returning prior running state.

### 2. Signatures

`GET /api/companies/enrichment-runs/current` and
`GET /api/companies/enrichment-runs/{run_id}` keep their response shapes.
`get_current_run_with_company_identity()` and
`get_run_with_company_identity(run_id)` return
`tuple[CompanyEnrichmentRun, UUID | None] | None` from one SELECT.
Original get_current_run/get_run continue returning the entity or None.

### 3. Contracts

- Join metadata and current identity in one statement through a correlated
  scalar latest-running-item subquery. Order the item by started_at/position/ID
  descending; do not load the full item collection or derive IDs from names.
- Share `_current_run_query` with default service reads: active first, newest
  active created_at/ID; otherwise terminal completed_at/created_at/ID descending.
  Preserve exact stored active/terminal sets and PostgreSQL NULL ordering.
- Current identity calculation preserves serializer's legacy lowercase status
  check without trimming. Exact uppercase PENDING/RUNNING still derive identity;
  the current selector's stored-status membership remains case-sensitive.
  Terminal/unknown status returns null identity/name. Active with no running item
  clears the label. Successful current-empty returns null; exact-missing404.
- Fresh HTTP Sessions materialize stored run metadata and running-item ID from
  the same snapshot. Next READ COMMITTED read sees the commit. Already-loaded
  ORM entities retain inherited identity-map fields; do not expire, refresh or
  populate_existing merely to change this default service contract.
- GET passes the captured identity explicitly to `_serialize_run`. A private
  sentinel distinguishes supplied null from omitted identity. Commands/default
  direct calls keep the prior resolver; direct no-db serialization keeps its
  legacy active-name fallback. Create/retry/worker/write ownership is unchanged.
- Item reads and frontend list/run sections remain separately owned; do not
  claim whole-page atomicity. The measured read indexes below affect planner
  work only and do not change isolation, provider or security behavior.

### 4. Validation / error matrix

| Condition | Required result |
|---|---|
| Independent Company A→B handoff during SELECT | Prior A name/ID/counts together; next read B together |
| Independent completion during SELECT | Prior active identity/counts together; next read terminal null labels |
| Tied item start/position | Descending item ID selects deterministically |
| Active without running item | Existing active status/counts, null name/ID |
| Exact uppercase active status | Legacy lowercased identity behavior, original status text |
| Exact status with surrounding spaces | No trimming; null labels |
| Empty current / missing exact | 200null / existing404 Run not found |
| Preloaded Session metadata after another commit | Same entity/old loaded fields; fresh HTTP observes current fields |

### 5. Good / base / bad

Good: the first actual GET returns Alpha's pre-commit name/ID and counts while
the independent worker has moved to Beta; the next ordinary GET sees Beta.
Base: no active item retains the existing null-label fallback. Bad: read the ID
separately, copy its Company name from a later table read, or hide an inconsistent
response with frontend coercion/retry. Stored run name remains its own authority.

### 6. Tests required

`test_company_current_snapshot.py` uses guarded actual PostgreSQL independent
writer barriers for current/exact handoff/completion, exact name/ID/count pairs,
next-read state, all statuses, one SELECT, empty404, active/terminal/item ties,
legacy case/no-db fallback, inherited identity-map state and44-table read-only
equality. Retain Company lifecycle/generation/startup/safety regressions.

`companyCurrentSnapshot.spec.js` requires COMPANY_CURRENT_API/owned PG production
GETs. Dev/build six layouts prove the actual pre-commit pair and refreshed state,
retained pending503/keyboard GET retry, later draft, saved detail/opener and
reload. Only named fixture transitions change run/items; other42tables and
post-transition44-table recovery are equal. Original three Company mutation
workflows require fresh default DB per project and deterministic external LLM
only; record their allowed write set and restore preexisting screenshot files.

Named baseline/current SQL/plans/API payload equality and20fresh-Session timings
cover empty,2/5000items and10001runs. Active reads2→1statement; empty/terminal
baseline already uses1. Benefits vary and the history selector still scans/sorts
runs; do not claim universal speed or constant scan work.

### 7. Wrong / correct

```python
# Wrong: current name/counts and ID can come from different commits.
run = service.get_run(run_id)
return _serialize_run(run, db)
# Correct: explicit None is a captured result, not permission for another read.
run, company_id = service.get_run_with_company_identity(run_id)
return _serialize_run(run, current_company_id=str(company_id) if company_id is not None else None)
```

## Scenario: measured Company run item ordering indexes

Company run item reads filter by `run_id` and order by `position ASC, id ASC`.
The current running-company identity read filters `run_id` and
`status = 'running'`, then orders by `started_at DESC, position DESC, id DESC`.
The current schema owns these planner aids:

```text
ix_company_enrichment_run_items_run_position
  (run_id, position, id) INCLUDE (company_id)
ix_company_enrichment_run_items_running_identity
  (run_id, started_at DESC, position DESC, id DESC)
  INCLUDE (company_id) WHERE status = 'running'
```

Fresh empty-schema bootstrap creates them from ORM metadata. Existing
deployments converge with the idempotent command
`python -m scripts.upgrade_company_enrichment_indexes`. The command creates no
data, lifecycle or unrelated schema changes.

The isolated 100,000-Company measurement compared five warmed PostgreSQL
plans. An 80,000-item ordered read measured 33.548 ms with the existing
single-column run index and 13.889 ms with the composite index; a 100-item page
at offset 50,000 measured 31.524 ms and 8.020 ms. The running identity read
measured 1.452 ms and 0.006 ms with the partial identity index. Complete-read,
deep-page and identity result digests were identical before and after. These
are planner-aid measurements, not universal latency guarantees; workload shape,
cache state and write cost still require deployment observation.

`test_company_run_item_index.py` requires a guarded PostgreSQL `_test` URL,
proves fresh bootstrap/upgrade idempotency, exact item/page/identity parity,
and index definitions. Related Company run API and lifecycle tests remain the
authority for missing, empty, scoped, full and mutation behavior.
