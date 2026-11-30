# Task Control Board projections

## Scenario: Server-owned operations Board and Task Details

### 1. Scope / Trigger

Use these contracts whenever a UI needs Crawl Control operations, Automation rows, or one Crawl Task. The backend owns section membership, priority/order, authority, workload, Catalog health, and action capability so clients never reconstruct state from raw payloads or events.

### 2. Signatures

- `GET /api/task-control-board?source_site=<source>&run_limit=<1..100>` returns the current Board projection.
- `GET /api/crawl-jobs/tasks/{crawl_job_id}` returns the current normalized Task Detail projection.
- `GET /api/crawl-jobs/tasks?page=<1+>&page_size=<1..100>` retains paged
  normalized tasks and Source/status/mode/time filters. `GET /api/crawl-jobs/{id}`
  retains the raw Job schema; `GET /api/crawl-jobs/{id}/events?limit=<1..1000>`
  returns total and the latest tail in ascending sequence order.
- `GET /api/crawl-jobs/listing-batches?limit=<1..100>` retains its Source/category/
  detail-status filters and batch counts. Owned read regressions select
  `JOB_INTELLIGENCE_TEST_DATABASE_URL`; the native canary selects DATABASE_URL
  and `CRAWL_OWNED_READ_API=http://127.0.0.1:8076`, always a parsed `_test` target.
- `TaskControlBoardProjectionService.get_current(selected_source, run_limit)` loads each supported Source independently, then batches events for the combined rows.
- A one-off physical authority cleanup records this bounded request-payload tombstone:

```json
{
  "removed_dispatch_plan": {
    "reason": "historical_listing_deduplication",
    "plan_id": "<uuid>",
    "plan_fingerprint": "<sha256>"
  }
}
```

### 3. Contracts

- The Board always returns summaries for `jobsdb`, `ctgoodjobs`, and `offertoday`; only the selected Source contributes `needs_attention`, `active_runs`, `upcoming`, and `archived_automations`.
- There is one current projection. Do not add a query selector, compatibility projection, or version field.
- Task Detail reuses `build_crawl_task_snapshot` and `build_crawl_control_run_projection` so list, Board, and direct detail agree.
- Task Issue text has explicit provenance: normalized manual-action reason/message,
  event `error`, saved Crawl Job `error_message`, then message/detail fallback only
  for `crawl.failed`, `crawl.manual_action_required`, `crawl.ip_blocked` and
  `waf.challenge`. Ordinary completion, progress, cancellation-request and cleared
  challenge messages remain audit evidence without inventing a fault. Known source
  error codes/classifiers and manual guidance/capabilities retain their contracts.
  A terminal completed/cancelled state does not erase saved errors or reasons.
- Issue codes come from normalized manual guidance, explicit event `code`, then
  the existing optional `error_code` attribute fallback when present. This does
  not add an ORM column. Raw Source `api_code` is audit evidence, not an
  Issue code. Preserve explicit/saved0 and nonzero diagnostics; the OfferToday
  producer separately corrects future ambiguous API-success0 failure events.
- Every ordinary Crawl Job is created from one Dispatch Plan and therefore has
  complete immutable plan authority. Missing authority remains invalid state.
- The sole exception is a terminal Crawl Job deliberately preserved after the
  approved historical listing-deduplication cleanup physically removes its
  Dispatch Plan. Its explicit `removed_dispatch_plan` marker projects
  `authority_kind="removed_dispatch_plan"`, `plan_state="removed"`, the original
  ID/fingerprint, null reviewed scopes/readiness, and frozen detail outcomes from
  metrics. This is a read-only tombstone, not execution authority or a general
  compatibility fallback.
- Manual guidance is bounded and may expose only normalized message/instructions/capabilities. A resumable normalized manual action always supports the baseline `fresh_profile` path; `reuse_open_browser` appears only when explicitly normalized as supported.
- Browser-profile recovery fields are capability-gated: `reset_supported` is
  true only for a JobsDB or CTGoodJobs profile-lock action whose canonical path
  is proven to be the configured fixed profile or a task-owned child and whose
  liveness probe proves the profile dead. Unknown/live liveness or unverified
  ownership stays disabled and exposes the bounded `reset_reason`;
  `profile_scope` distinguishes task-owned temporary profiles from fixed
  reusable-browser profiles.
- `reset_browser_profile` is an active-run action only while the task is
  `manual_action_required`; the Task Details and Board clients route it to the
  crawl-task reset endpoint, never to Automation lifecycle transitions.
- Ordinary projections exclude `request_payload`, raw `manual_action`, cookies, browser state, raw event payloads, and unbounded identifiers.
- Crawl GET handlers in `api/crawl_jobs.py` use `def`: paged tasks, normalized
  detail, raw job, audit events and listing batches all execute synchronous ORM.
  FastAPI's existing thread pool dispatches the complete handler while the
  per-request dependency retains Session ownership. Do not place direct sync SQL
  on the event loop or add a separate executor/shared Session to these reads.
  Pool capacity is finite; no unlimited-concurrency or latency guarantee follows.

### 4. Validation & Error Matrix

| Condition | Result |
|---|---|
| unsupported `source_site` | stable 422 control-source error |
| `run_limit` outside 1..100 | FastAPI 422 |
| unknown Task UUID | 404 `CRAWL_TASK_NOT_FOUND` with the requested ID |
| action is invalid for current status/lifecycle | action remains present with `enabled=false` and a reason code |
| profile lock points outside the configured browser-profile root | Reset is disabled with `profile_ownership_unverified`; do not probe or mutate it |
| terminal job has the exact approved removed-plan marker and null column links | Project the bounded removed authority and preserved detail snapshot |
| marker is absent/malformed, job is non-terminal, or a column plan link remains | Fail closed as invalid authority state |
| Crawl read SQL is held while unrelated async health is requested | Health completes before release/expiry; SQL runs off event loop |
| Ordinary message/detail with no explicit or saved error | No task Issue; preserve raw audit text |
| Informational message follows a saved error or cancellation reason | Issue retains the saved text instead of the incidental message |
| Explicit event error accompanies a saved error and normal message | Issue uses the explicit event error |
| Failure/manual-action/block event has only message/detail | Existing fault fallback and classification remain |
| Failure payload has only api_code0 and explicit error text | Retain Issue text without an Issue code; keep raw source evidence in audit |
| Explicit event code0 or saved error code exists | Preserve it; no global zero-code suppression |

### 5. Good/Base/Bad Cases

- Good: query each Source with its own `run_limit`, batch event reads, and preserve backend order.
- Base: the sandbox cutover removes every pre-cutover run, so current Task
  Details always render Dispatch Plan authority.
- Good: an approved cleanup removes one frozen plan but preserves its cancelled
  Crawl Job; Board and Crawl Tasks render a removed-authority tombstone without
  treating it as runnable authority.
- Bad: every missing plan silently falls back to mutable request payload. A broken
  active run now appears valid and bypasses the fingerprint boundary.
- Bad: load one global page and partition it by Source; busy Sources can displace the selected Source.

### 6. Tests Required

- Contract test that the endpoint accepts no projection selector and returns the current shape.
- Assert all three Source queries occur and selected sections contain no cross-Source rows.
- Assert direct Task Detail shares authority/workload values with the dispatched run.
- Assert structured not-found behavior and absence of raw payload/manual-action fields.
- Assert server-declared action truth for active, cancelling, terminal, and manual-action states.
- Assert both JobsDB and CTGoodJobs expose Reset only for owned/configured,
  proven-dead profiles; live, unknown, and unowned paths stay disabled.
- Snapshot/API regressions cover the exact removed-plan marker and prove malformed,
  unmarked, linked, or non-terminal jobs still fail closed.
- `test_crawl_read_responsiveness.py` prepares and consumes ordinary plans in an
  empty guarded PostgreSQL `_test` database without worker/outbox dispatch. Hold
  the first actual SELECT for each of the five GETs; require health before release
  and before hold timeout expiry, and record SQL thread IDs off the event loop.
  A pending HTTP task alone cannot prove that SQL did not already block the loop
  through the hold's fallback timeout. Release in finally, await the response and
  remove the listener. Compare real payloads, excluding only dynamic list
  refreshed_at, then relevant persisted snapshots. Cover exact paged order,
  consumed authority, Source-empty filters, audit total/tail, batch counts,
  query422 and existing structured-detail versus raw/event404 shapes.
- `crawlReadResponsiveness.spec.js` uses owned current-source PG reads through
  the tracked route owner on dev/served-loaded six text layouts. Complete task
  list -> detail -> audit payload disclosure -> reload -> return -> held list
  failure -> GET recovery -> reload; retain IDs/Source and verify snapshot parity.
  Delivery failure is controlled after a real API read; it does not prove provider
  execution or OS/browser zoom. Existing controlled Crawl command/paging flows
  remain separate consumers. Scope event locators to the audit list, because
  the same event message may also appear in task summaries.
- Snapshot regressions cover the three Sources with informative message/detail,
  saved errors on completed/failed/cancelled/running tasks and fault-event fallback.
  The owned PG Issue fixture prepares ordinary consumed authority, then supplies
  explicitly identified stored outcomes without executing a provider. Assert list/
  detail/Board agreement, exact raw event type/payload, unchanged27-table snapshots
  and full restoration of the fixture after reads. Native consumers must show no
  healthy-completion Issue while retaining saved completed/failed faults; open the
  audit, disclose the normal message, return/reload and recover a held list failure.
  Scroll the retained Issue fully into the viewport before its geometry/screenshot
  check, so an off-screen section cannot masquerade as a visual inspection.

### 7. Wrong vs Correct

```python
# Wrong: any progress/completion wording becomes infrastructure_failure.
issue_text = payload.get("message") or crawl_job.error_message

# Correct: error evidence precedes an explicitly typed issue-message fallback.
issue_text = payload.get("error") or crawl_job.error_message
if not issue_text and event.event_type in ISSUE_MESSAGE_EVENT_TYPES:
    issue_text = payload.get("message") or payload.get("detail")
```

```python
# Wrong: the synchronous repository runs on the API event loop.
async def get_crawl_job(crawl_job_id, db=Depends(get_db)):
    return crawl_job_repository.get_crawl_job_by_id(db, crawl_job_id)

# Correct: existing framework dispatch owns the pure synchronous handler.
def get_crawl_job(crawl_job_id, db=Depends(get_db)):
    return crawl_job_repository.get_crawl_job_by_id(db, crawl_job_id)
```

```python
# Wrong: cross-Source truncation before partitioning.
rows = repo.list_crawl_task_page(source_site=None, page_size=run_limit)

# Correct: the limit applies independently to each Source.
rows = []
for source in SUPPORTED_BOARD_SOURCES:
    source_rows, _ = repo.list_crawl_task_page(
        source_site=source,
        page=1,
        page_size=run_limit,
        status=None,
        crawl_mode=None,
        updated_since=None,
    )
    rows.extend(source_rows)
```

```python
# Wrong: any missing relationship becomes a legacy run.
if crawl_job.dispatch_plan is None:
    return project_from_request_payload(crawl_job.request_payload)

# Correct: only the explicit one-off removal receipt enables a tombstone.
marker = crawl_job.request_payload.get("removed_dispatch_plan")
if marker["reason"] == "historical_listing_deduplication":
    return project_removed_authority(marker, crawl_job.metrics)
raise ValueError("Crawl Job has no Dispatch Plan authority")
```

## Scenario: Dismiss one terminal failed event occurrence

### 1. Scope / Trigger

Use this contract when an operator no longer wants one exact terminal
`crawl.failed` result shown in Board `Needs attention`. This is a Board
acknowledgement only; it is not a crawl lifecycle transition or task deletion.

### 2. Signatures

```http
POST /api/crawl-jobs/{crawl_job_id}/dismiss-failed-attention
Content-Type: application/json

{
  "expected_failure_event_sequence": 3
}
```

A `failed_run` attention item exposes the same positive sequence as
`failure_event_sequence` and advertises `dismiss_failed_run` as a secondary
action. Persistence appends `crawl.failed_attention_dismissed` with the target
sequence and actor `local-operator`.

### 3. Contracts

- Lock the Crawl Job row before inspecting status or events.
- Accept only persisted status `failed` and only the latest `crawl.failed`
  sequence. Repeating the same job/sequence returns the first dismissal with
  `replayed=true` and appends no duplicate event.
- Suppress `failed_run` only when its current failure sequence has a matching
  dismissal. A later failure has a new sequence and appears again.
- The dismissal event is not a lifecycle/progress event. Task snapshots,
  Task Details, Events, Logs, and persisted status continue to project the
  underlying failure.
- This contract is source-neutral for JobsDB, CTGoodJobs, and OfferToday and
  requires no schema migration because it reuses Crawl Job event history.

### 4. Validation & Error Matrix

| Condition | Required result |
|---|---|
| Crawl Job does not exist | 404 `CRAWL_TASK_NOT_FOUND` |
| Current status is not `failed` | 409 `FAILED_ATTENTION_STATE_INVALID` |
| Expected sequence is not the latest failure | 409 `FAILED_ATTENTION_SEQUENCE_CONFLICT` with current sequence |
| Same failure was already dismissed | 200 with original dismissal sequence and `replayed=true` |
| Later `crawl.failed` follows a dismissal | New failed attention with the later sequence |

### 5. Good / Base / Bad Cases

- **Good:** sequence 3 is dismissed once; Board attention disappears while
  Task Details remains `failed`; sequence 5 later fails and appears again.
- **Base:** a historical failed run without a recoverable failure-event
  sequence remains visible but its Dismiss action is disabled.
- **Bad:** filtering the Crawl Job itself, matching only by task ID, or treating
  the dismissal as the latest lifecycle event hides history or a newer failure.

### 6. Tests Required

- Backend API/projection tests cover action/sequence serialization, successful
  suppression, one-event idempotency and actor payload, preserved Task Details,
  stale sequence, non-failed, not-found, and later-failure visibility.
- Snapshot tests prove a dismissal event cannot replace the latest lifecycle
  failure projection.
- Frontend decoder tests require a positive sequence; interaction tests prove
  immediate mutation, server refetch, no dialog, and durable error feedback.

### 7. Wrong vs Correct

```python
# Wrong: acknowledges whichever failure happens to be current at write time.
dismiss_failed_attention(crawl_job_id)

# Correct: fence the write to the failure occurrence rendered by the Board.
dismiss_failed_attention(
    crawl_job_id,
    expected_failure_event_sequence=item.failure_event_sequence,
)
```
