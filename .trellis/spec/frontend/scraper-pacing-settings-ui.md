# Scraper Pacing Settings UI Contract

## Scenario: Source-owned Job Detail pacing editors

### 1. Scope / Trigger

Use this contract when displaying or editing the global manual Job Detail pacing
for JobsDB, CTGoodJobs, and OfferToday. It does not control listing or scheduled
crawls and never edits the pacing snapshot, frozen membership, or complete-run
cap of an existing task.

### 2. Signatures

```http
GET  /api/settings/scraper-pacing
PUT  /api/settings/scraper-pacing/{source_site}
POST /api/settings/scraper-pacing/{source_site}/reset
```

```jsx
<ScraperPacingSettings onOpenCrawlTasks={() => void} />
```

### 3. Contracts

- `GET` returns `items` and `active_detail_task_count`. Cards are keyed by
  `source_site`; never use array position as source identity.
- `requirePacingPayload` in `ScraperPacingSettings.jsx` accepts the read atomically only
  when every currently supported Source appears exactly once, all four fields
  are finite JSON numbers satisfying the existing field/range/order validation,
  and `active_detail_task_count` is an explicit nonnegative integer. Zero is
  valid; missing/null/boolean/string/fractional counts are unavailable. Preserve
  Source-independent order and tolerate extra metadata or unrendered future
  Source objects; never deduplicate a repeated supported Source silently.
- A malformed successful read throws `Scraper pacing response is incomplete.
  Retry loading pacing.` into the existing alert/GET retry flow. It must not
  render empty Saved cards, guessed defaults, zero active tasks or Save/Reset
  controls. Successful retry accepts actual values and clears the error.
- The load effect passes its AbortController signal to the shared helper and
  aborts on replacement/unmount. The cancellation guard suppresses old success,
  error and finally; actual15s internal timeouts remain visible and recoverable.
- The loading text is a named polite status, `Loading scraper pacing`. HTTP,
  transport and deadline errors keep normalized message/requestId and keyed
  RequestDiagnostic; copy does not repeat GET or commands. Local malformed-200
  rejection does not invent a response diagnostic ID.
- Each card owns its server snapshot, editable strings, pending action, dirty
  derivation, validation, feedback/diagnostic and `needsRead` uncertainty. A valid
  Save or Reset receipt replaces both snapshot and form for only that source.
  `validSourceSettings` is shared by list acceptance and receipts; require exact
  commanded source identity, all four finite numeric fields and existing ranges.
- A malformed/wrong-source200, transport/deadline/body failure or server error
  cannot prove the command was rejected: the API commits before delivering its
  response. Keep draft and last known baseline, show Unconfirmed plus the actual
  reason, and disable Save/Reset/Discard until a read confirms current settings.
  Keep fields and other source cards usable. Only the route's known422 rejection
  retains ordinary explicit editing/Save without requiring reconciliation.
- Check saved <Source> settings is an explicit GET of the existing complete list;
  validate it with `requirePacingPayload`, update only that source's baseline and
  actual task count, retain its latest form and all other cards. It confirms the
  current settings, not prior command causality. Matching values show Saved;
  differing edits remain Unsaved with explicit Save guidance. Failed/malformed
  checks retain uncertainty and edits. No automatic command replay or read.
- A source->controller ref Map guards command/check flights synchronously before
  render and accepts outcomes only from the current identity. Unmount aborts and
  clears owned operations. Command cancellation is not rollback. Actual15s check
  and command deadlines release pending and expose recoverable diagnostics.
- Check stays focusable with aria-disabled while pending; its handler prevents
  repeated activation. A named polite status explains that edits remain available.
  Success moves focus to the source heading only if the disappearing check still
  owns it; deliberate input/other-source/section focus remains where the user put it.
- Fields are `interval_min_seconds`, `interval_max_seconds`, `burst_size`, and
  `burst_pause_seconds`. The shared API helper owns URLs and summary formatting.
- Active tasks do not disable Save. The warning states that edits affect new
  tasks only and links to Crawl Tasks.
- Saved pacing is read only when preparing a future Dispatch Plan. Save/Reset
  cannot mutate a prepared or consumed plan, expand its frozen detail
  membership, or change its reviewed `detail_run_cap`.
- `burst_size` is an execution pacing partition. It is never a detail target
  limit, Recovery Segment continuation authority, or complete-run cap.

### 4. Validation & Error Matrix

| Condition | UI result |
|---|---|
| minimum or maximum outside 0.1-60 | field error; Save disabled |
| minimum greater than maximum | maximum field error; Save disabled |
| burst size not an integer in 1-1000 | field error; Save disabled |
| burst pause outside 0-3600 | field error; Save disabled |
| unchanged card | Save disabled |
| settings change while a detail plan is active | save for future plans; active snapshot/membership/cap remain unchanged |
| burst size differs from a plan run cap | show each in its own context; never treat burst size as the cap |
| backend 422 | render formatted backend detail in that card's alert |
| GET failure | render page-level alert; do not invent defaults |
| GET200 missing/duplicate Source or malformed numeric settings | page-level incomplete-read alert and explicit GET retry; no Saved cards |
| GET200 absent/invalid task count | unavailable read, never fabricate zero |
| GET200 explicit zero plus complete settings | accept and show zero active tasks |
| GET superseded/unmounted | abort actual signal; ignore late outcomes |
| GET deadline | release loading, show generated diagnostic ID and retry |
| command200 missing/wrong Source or invalid numeric fields | retain draft/baseline; Unconfirmed; explicit saved-state GET check |
| command transport/deadline/server failure | same uncertainty; keep diagnostic; no automatic replay |
| source awaiting/checking saved state | fields/other sources usable; that source's Save/Reset/Discard blocked |
| check succeeds with newer draft | replace only requested baseline; preserve latest edits and other cards |
| check fails/malformed/times out | retain uncertainty, latest edits and last known baseline; explicit GET retry |

### 5. Good / Base / Bad Cases

- **Good:** CTGoodJobs is edited and saved; only its server/form state is
  rebuilt from the PUT response while JobsDB and OfferToday stay unchanged.
- **Base:** Two detail tasks are active; the count and new-task-only warning are
  shown, but every valid card can still be saved.
- **Base:** Changing burst size from 20 to 50 affects a subsequently prepared
  plan only; an active 500-target plan keeps its frozen pacing and run cap.
- **Bad:** A Save updates an active task or uses `burst_size` to enlarge its
  frozen target membership.
- **Bad:** A null200 becomes three blank Saved cards and a0-task warning. Reject
  it before setting either cards or count; there is no client default baseline.

### 6. Tests Required

- Settings navigation preserves the existing AI Runtime screen.
- Card tests cover independent state, Save/Reset response adoption, local
  validation, backend 422 alerts, active count, future-plan-only wording, and
  Crawl Tasks navigation.
- Backend/frontend integration assertions keep prepared/active plan pacing,
  frozen membership, and `detail_run_cap` unchanged after settings mutation.
- Run the full frontend test suite and production build.
- `ScraperPacingReadRecovery.test.jsx` uses the actual shared client for malformed
  list/Source/value/count responses, valid boundary/reordered/future metadata,
  GET recovery, header diagnostic copy, actual15s deadline and cancellation/
  StrictMode stale-response isolation. Existing card tests retain Save/Reset/
  Discard/validation behavior.
- Native `pacingReadRecovery.spec.js` covers six layouts on dev/built frontends
  with controlled malformed/error deliveries and actual owned PostgreSQL/API
  successful reads/Save/Reset/reload. Assert source draft isolation, refusal of
  dirty reset, no commands during read recovery and unchanged historical task
  snapshots. These historical rows do not prove current prepared-plan authority;
  retain the separate dispatch-plan regression contracts above. Existing
  `scheduler/settingsWorkflow.spec.js` remains a controlled original regression.
- `ScraperPacingCommandRecovery.test.jsx` covers malformed Save/Reset receipts,
  normalized valid receipts, known422/header copy, transport/server/actual command
  and check deadlines, retained latest edits, failed checks, matching baseline,
  synchronous duplicate exclusion, unmount cancellation and owned focus handoff.
- Native `pacingCommandRecovery.spec.js` commits Save/Reset through actual owned
  API/PostgreSQL before deliberately losing/incompletely delivering receipts.
  Verify GET-only recovery, later/other-source draft continuity, dirty discard to
  confirmed baseline, current heading versus deliberate input focus, valid source
  Save/reload and unchanged historical snapshots on the same six dev/built layouts.

### 7. Wrong vs Correct

#### Wrong

```jsx
const [pacing, setPacing] = useState(DEFAULTS);
await save(source, pacing);
setSaved(pacing);
```

This guesses defaults and treats the submitted body as authoritative even when
the backend normalizes or rejects it.

```jsx
// Wrong: a missing successful payload becomes a Saved blank baseline and zero.
createCardState(payload?.items?.[0]);
setActiveDetailTaskCount(Number(payload?.active_detail_task_count || 0));

// Correct: validate all supported Sources and the explicit count before commit.
const { itemsBySource, activeDetailTaskCount } = requirePacingPayload(payload);
```

#### Correct

```jsx
const response = await saveScraperPacingSettings(source, requestValues);
if (!validSourceSettings(response, source)) {
  // Retain form/baseline, mark needsRead and offer the explicit GET check.
  throw new Error("Scraper pacing response is incomplete or belongs to another source.");
}
setCards((current) => ({
  ...current,
  [source]: createCardState(response),
}));

// Existing task cards continue rendering task.detail_pacing and
// task.detail_snapshot; they never read this newly saved settings response.
```

The server response is the saved source of truth for future preparation and
state ownership remains isolated by source. Existing plans retain their own
immutable snapshots.

## Settings navigation and unsaved state

- `#settings?section=ai-runtime|scraper-pacing` restores the selected section on reload/history navigation. Visited sections stay mounted while on Settings; switching sections preserves drafts in memory only.
- Both editors warn before document unload when dirty. Credentials are never copied into local/session storage. Leaving the Settings page is explicitly described as requiring Save first.
- AI Runtime displays its saved-versus-draft state, supports discard to the server baseline, retains drafts on failed saves and offers initial-load retry. Feedback receives keyboard focus; major runtime sections have focusable navigation targets with all controls still visible.
- Profile tests explicitly describe contacting the provider with draft values; testing and saving remain separate.
- Scraper Pacing offers per-source discard and load retry. Reset asks for confirmation when unsaved changes would be overwritten; the returned server snapshot still owns the saved result.
- AI troubleshooting links may carry validated `profile=jobs|companies|throughput`, `return=ai` and a bounded `returnRun`. Return links are constructed locally as AI routes; never accept arbitrary return URLs.
