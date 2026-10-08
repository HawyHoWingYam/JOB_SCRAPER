# AI Enrichment Operations Console

## 1. Scope / Trigger

Use this contract when changing `AIEnrichmentPage`, its API payloads, run cards, polling, or filtered-run persistence.

## 2. Signatures

- Overview fields: `pending_jobs`, `manual_pending_jobs`,
  `needs_job_description`, `ai_eligible_jobs`, `active_runs`, `failed_jobs`.
- Monitor run additions: `cancelled_items`, `excluded_items`, `excluded_details`, `stop_requested_at`; `stopping` is active.
- Storage key: `ai-enrichment-filtered-run:v1` stores ordinary filters and limit only.
- `Selected filters` is an always-visible named region for retained Origin,
  Source Classification and Source Subclassification array conditions.

## 3. Contracts

- Render exactly one compact metric strip and two monitor slots.
- Visual order is Run Monitor before Filtered Run on desktop and narrow screens.
- A populated card shows/copies UUID; retry is card-local and only for failed/completed-with-failures.
- The displayed dimension is Origin: JobsDB, CTgoodjobs, OfferToday, and Manual
  Entry. The compatibility request/storage field remains `source_sites`.
- External origins cascade Origin -> Source Classification -> Source
  Subclassification, remain searchable, and clear hidden invalid selections.
  Manual-only scope hides both Source classification controls and never creates
  a fabricated Source path.
- Retain every Origin supplied by filter options even when its classification
  arrays are empty. Source-only selection preserves exact `source_sites`, can
  preview/create a scoped run, and does not require all-pending acknowledgement.
  Empty Source taxonomy controls show no choices; Manual-only controls remain
  hidden. An empty taxonomy never turns an explicit Origin into global scope.
- Preview is debounced and aborts stale requests. Launch displays `effective_item_count` and is disabled for loading/error/zero/active/submitting.
- Preview also displays `excluded_item_count` and grouped `excluded_items` details (source category ID/name, count, reason); excluded jobs are not included in the launch count.
- Every exclusion deep link carries the detail's source-qualified
  `source_classification_id` as the Governance filter when the current AI
  filter is empty; the backend derives that detail from the preserved Source
  Classification Path root and uses legacy Job scalar fields only as a
  display fallback. The human-readable name remains display-only metadata. The
  link also carries the bounded `job_ids` and stable exclusion `reason` so a
  large batch is not expanded back to the entire pending source scope.
- Terminal `completed_with_exclusions` is an attention state, not a provider failure. Settled progress is `completed_items + failed_items + cancelled_items + excluded_items`; excluded items never enable retry.
- Run creation may return `execution_result = "no_supported_items"` with `run_status = "completed_with_exclusions"`; the monitor still renders the persisted exclusion report.
- All-pending acknowledgement never persists and requires a consequence-focused confirmation. Stop confirms in-flight work may finish.
- Storage remains `ai-enrichment-filtered-run:v1`; only filters and limit persist.
  Legacy-key reads may migrate to v1, but transient acknowledgement never does.
- Persisted filters own explicit scope; filter-option metadata owns current
  pending choices and labels. Missing metadata does not prove an unsupported
  Origin or invalid classification: completed/reserved work may remove choices.
  Hydration and metadata loading/success/error must not prune explicit conditions.
- Show every retained array condition in the Selected filters region, including
  when a selector search hides it or Manual-only scope hides classification
  controls. Use current qualified labels when available and raw IDs otherwise;
  absent Manual still displays Manual Entry. Mark `Not in current choices` only
  after successful metadata load, never while loading or showing an error.
  Summary labels use the complete current hierarchy independently of selector
  cascades, including retained values outside the selected Origin/parent scope.
- Each summary Remove action removes only that value from that field, preserves
  other conditions/dates/limit and clears transient all-pending acknowledgement.
  Descendant conditions remain explicitly selected until separately removed.
  Existing selector cascades still apply to authored Origin/parent changes.
  Removing the last condition requires fresh acknowledgement before an unscoped
  preview; old preview signatures cannot enable launch after removal.

## 4. Validation & Error Matrix

- Filter-option failure -> retain prior options if present and show degraded feedback.
- Preview failure -> retain controls, disable launch, and do not guess a count.
- `409 active_run_exists` -> show active run ID and refresh monitor/overview.
- `409` with a safe string readiness detail from `POST /api/ai/runs` -> show
  that detail, tell the operator to configure and successfully test the Jobs
  profile before retrying, and link to `#settings`; do not weaken the backend
  readiness gate.
- Storage read/write failure -> fall back to in-memory defaults; operations remain usable.
- Exclusion detail missing or malformed -> retain the count/status and render an empty detail list; never reinterpret the count as failed.
- A large bounded exclusion deep link keeps its exact Job IDs; never widen an
  empty or stale scope into the global Review queue.
- Explicit Manual-only Origin with no Source classifications -> submit
  `source_sites: ["manual"]`; never normalize it to an empty/all-pending filter.
- Explicit supported Source with no Source classifications -> retain that
  `source_sites` value and submit empty classification ID arrays with
  `all_pending_acknowledged: false`.
- Stored supported-but-absent Origin -> show its retained removable selection and
  preserve the exact scoped preview, including zero; never broaden automatically.
- Stored unknown Origin rejected by preview -> keep the value visible/removable
  with the API error; removing it preserves the remaining exact scope.

## 5. Good / Base / Bad Cases

- Good: preview says 12 match/12 effective and button says `Run 12 filtered jobs`.
- Good: preview says `14 match · 12 will run · 2 excluded` and lists `Farming (offertoday:113000)` with its reason.
- Good: Manual Entry alone shows Manual pending and Needs job description
  metrics while Source Classification controls are absent.
- Good: JobsDB alone has no classification choices, previews one eligible Job,
  and launches that scoped Job without an all-pending confirmation.
- Good: completed JobsDB work leaves no pending choices. Reload retains a visible
  JobsDB selection and previews zero; explicit removal requires acknowledgement
  before selecting all pending work.
- Base: fewer than two qualifying runs render accessible empty slot cards.
- Bad: a detached retry button that silently targets whichever failed run happens to be newest.
- Bad: rendering `completed_with_exclusions` through the failure summary or offering `Retry failed jobs (2)` for two excluded items.

## 6. Tests Required

- Assert compact metrics, two-slot combinations, empty slots, UUID copy, inline retry, Stop/Stopping, and cancelled summaries.
- Assert option cascade, stale-preview cancellation, normalized create payload, persistence/Reset, all-pending safety, and 409 feedback.
- Assert Manual Entry round-trip through v1 storage, Manual-only control hiding,
  explicit scoped payload, user-authored cascade cleanup, and storage
  read/write failure fallback.
- Assert supported absent/unknown Origins and both missing classification levels
  remain visible/removable through searching, Manual-only hiding, metadata
  loading/failure/retry and persistence. Individual removal preserves all other
  conditions/dates/limit; final removal clears a prior acknowledgement and old
  preview. Mixed known/missing values retain exact create payloads after recovery.
- `aiFilterSelectionWorkflow.spec.js` uses the real Source AI canary to prove
  persisted missing classifications keep preview empty until individually
  removed; exact Origin-only run membership, actual worker publication, desktop/
  narrow wrapping, completed-Origin reload and no unsolicited unscoped preview.
- Parameterize pathless Origin launch across JobsDB, CTgoodjobs and OfferToday;
  assert explicit `source_sites`, empty classification IDs, no all-pending
  acknowledgement and no global-scope confirmation.
- `aiOriginWorkflow.spec.js` verifies source-only option metadata and the real
  API/PostgreSQL/Redis worker flow through scoped preview, run membership,
  successful monitoring and current Job Detail intelligence.
- Preserve active polling, visibility pause/resume, degraded partial refresh, production build, desktop two-column and narrow monitor-first checks.
- Assert `completed_with_exclusions` shows excluded metrics/details, reaches settled progress, and has no retry action; assert preview details preserve source IDs/names and reasons.

## 7. Wrong vs Correct

### Wrong

```jsx
<button onClick={() => retryFailedItems(retryTargetRun)}>Retry failed</button>
```

### Correct

```jsx
<button onClick={() => retryFailedItems(run)}>
  Retry failed jobs ({run.failed_items})
</button>
```

### Cross-layer exclusion rendering

#### Wrong

```jsx
const processed = run.completed_items + run.failed_items;
const canRetry = run.status !== 'completed';
```

#### Correct

```jsx
const processed = run.completed_items
  + run.failed_items
  + run.cancelled_items
  + run.excluded_items;
const canRetry = isRetryableTerminalRun(run);
```

Keep the persisted run status and exclusion reason visible. Exclusions are
non-attempted taxonomy decisions, not provider errors.

## Workflow continuity and history

- Preview snapshots carry the current filters/limit/acknowledgement signature. Old counts cannot enable launch or remain presented as current after input changes. Preview is oldest-first, bounded before exclusions, and reserves no jobs.
- Creation receipts derive membership/effective/excluded counts from the returned run, preserving zero. They link to `#ai?run=<id>`; retry receipts identify the returned new run.
- Keep exactly two monitor slots. A separate latest-20 history includes waiting work and fetches exact run/item endpoints for selection, even outside that history window. Item outcome filters never reinterpret exclusions as failures. Lists render at most 50 fetched items per page.
- Selected live runs schedule their next refresh five seconds after current
  reads settle while visible. Async reads abort on identity/filter change; old
  run actions never render under another run ID. Same-scope items survive pending
  or failed reads; missing arrays are unavailable and successful shrink corrects
  the client page. Pending/failed run details disable their mutation actions.
  See [Run inspection recovery](./ai-run-inspection-read-recovery.md).
- History actions retain run-specific failed-only retry and cooperative-stop authority. Display active-slot disabled reasons.
- Display mutation receipts above the console, separately from refresh errors. Filter metadata failures retain prior choices and offer explicit retry.
- Crawl-triggered runs link to the exact task, with server-reported crawl gate status. Runtime waiting links to Settings.
