# Browser Search History

## 1. Scope / Trigger

Apply when adding or changing local recent-search history for Job Browser. This
is a browser-only convenience and must preserve the existing applied-scope,
draft, route, and request lifecycle contracts.

## 2. Signatures

```javascript
readJobBrowserSearchHistory(storage) -> {entries: HistoryEntry[], error: string|null}
recordJobBrowserSearchHistory(storage, {
  scope,
  retrievalMode,
  submittedAt?,
}) -> {entries: HistoryEntry[], error: string|null}
clearJobBrowserSearchHistory(storage) -> {entries: [], error: string|null}
```

The storage key is `job-browser-search-history:v1`. Entries contain a normalized
`scope`, `retrieval_mode` (`lexical`, `semantic`, or `hybrid`), and ISO
`submitted_at`. At most five entries are retained.

## 3. Contracts

- Record only after a successful explicit committing result read. Route restore,
  pagination, facet reads, draft edits, and failed result requests do not record.
- Before normalization, validate the complete scope with isStoredJobBrowserScope
  shared by session/named readers. Ignore a whole invalid entry, including null
  layers, wrongly typed/unknown filters, unsupported Source or duplicate layer
  IDs; never turn it into All jobs or retain a good subset of its layers. Preserve
  valid neighbors/order before dedup/limit and do not rewrite storage on read.
  Nullable supported values/empty scope/extra metadata remain compatible; see
  browser-session-restoration.md for the shared exact boundary.
- Use `localStorage` separately from `job-browser-applied-scope:v1`
  `sessionStorage`; never imply account sync or server durability.
- The helper result acknowledges storage, not an in-memory candidate list.
  A missing key is a successful empty read. Getter/parse/unsupported top-level
  schema failures return fixed local guidance and never rewrite stored bytes.
  Record first reads successfully, validates the complete submitted scope/mode/
  timestamp, then acknowledges setItem before exposing a new entry. A read or
  set failure cannot overwrite unreadable history or claim the submitted search
  was saved. Successful Job results/session/hash remain accepted independently.
- JobBrowser retains the last acknowledged entries on every local operation
  failure. RecentSearches shows Unavailable when none were loaded, or N previously
  loaded with a named Recent search history alert. It must not show None yet or
  No submitted searches yet while the read state is unknown. Only error-free
  acknowledgements display N saved locally. Local errors have no API request ID.
- Retry recent searches performs only a local read. It never retries a write,
  records the current results/draft, runs a search or changes session/hash/facets.
  Clear history remains available with a read error so users can explicitly
  remove damaged stored history. Only a successful removeItem empties the UI
  and announces Recent searches cleared from this browser. Failure retains the
  last acknowledged entries and offers read retry or another explicit clear.
- Successful local Retry/Clear returns focus to the persistent Recent searches
  summary only if that action control owned focus before the synchronous storage
  operation. Failure keeps its control; unfocused activation preserves other
  focus. The summary wraps within its container and has a visible native focus
  outline. Recent Retry/Clear and entry targets have at least44px width/height
  at normal and enlarged text. No asynchronous effect infers persistence or
  claims focus ownership.
- Re-submitting the same normalized criteria and retrieval mode moves one entry
  to the front. Compare ordered layer text/filters independently of `client_id`;
  preserve the newest entry's original full scope/IDs for restoration. Reading
  removes existing ID-only duplicates before the five-entry limit without a
  storage write. Layer/array order, text/filter values and mode remain distinct;
  do not infer algebraic equivalence or sort user criteria.
- Selecting history restores draft controls and retrieval mode without a fetch,
  route hash update, applied-scope change, or session write. Retain the selected
  normalized base and derive its pending scope by replacing the current
  draftLayer.client_id. Initially select the first layer. Every restored row
  offers Edit restored layer N; snapshot the complete pending scope before
  switching the controlled editor. Text/filter/date/reset and mode edits preserve
  every other layer. Switching never fetches, saves or applies. An empty restored scope uses ordinary draft construction,
  so adding criteria does not silently submit an empty scope.
- Preview the complete pending scope in a named Restored search draft region.
  Explain the AND relationship, selected-layer controls and explicit application.
  Validate all restored layers through the existing editable calendar/experience
  range helper before explicit submission. Name off-editor errors by layer and
  associate its Edit action; selected errors use FilterPanel's exact fields and
  Correct range once. Keep invalid criteria rather than dropping a bad layer.
  Shared summaries include supported supplied location/region/district, salary
  bounds (including zero) and legacy skill/code criteria; never invent salary
  currency or period. Existing applied rows and CSV keep their accepted scope.
- Explicit New search submits the same complete scope shown in the preview.
  Disable Narrow current results for a multi-layer restoration with guidance to
  use New search or Discard; never silently submit only its first layer.
  Discard clears the whole restoration without a read, including an empty one.
- Successful New search clears the selected base only if that base and the
  latest normalized complete scope/selected layer/mode still belong to the
  submitted action. Capture {base,scope,layer,mode} in submittedHistoryDraft;
  restoredDraftsAreEqual in the scope utilities compares base by reference and
  normalized scope/layer plus mode by value. Both editor clearing and base
  clearing use the same comparison. Failed retry repeats captured scope/mode;
  later edits to any layer or selection retain the whole draft. A new/equal-
  content base must not leave retained criteria paired with an emptied editor.
  Preserve the existing response generation, route, cancellation, session and
  native focus ownership checks.
- Clear history changes only local history. It must leave current results, draft,
  applied scope, route, and session state unchanged.

## 4. Validation & Error Matrix

| Condition | Required behavior |
|---|---|
| Missing key | Successful empty history; search remains usable |
| Unavailable storage/getter/parser/setter/remover throws | Error result; retain acknowledged UI entries, fixed guidance, search remains usable |
| Wrong top-level schema version/shape or malformed JSON | Local read error; preserve bytes; record cannot overwrite; explicit clear allowed |
| Malformed individual entry in supported payload | Ignore that whole entry, preserve valid neighbors and original bytes |
| More than five valid unique entries | Keep the first five in newest-first storage order |
| Repeated normalized criteria/mode, IDs differ | Keep newest full original scope; refresh timestamp/order on successful record |
| History selection | Draft-only restoration; no network/session/hash side effect |
| Local read retry | Read storage only; never replay failed write/search; owned focus to summary after success |
| Clear failure/success | Retain acknowledged entries on failure; empty/announce only after removal; owned focus to summary after success |
| Switch/edit any layer or change mode | Preview every pending layer; no read, ID/order/hidden filters retained |
| Off-editor invalid calendar/experience range | Named layer error, editing entry, Enter/New search blocked |
| Explicit submission after selection | Submit complete previewed scope and record only after success |
| Retry an older failed restoration after editing | Commit captured criteria; keep the later full draft and accepted-scope export |
| Empty restored scope | New criteria work normally; Discard clears without a read |

## 5. Good / Base / Bad Cases

- Good: a successful Meaning search appears as a local entry; selecting it shows
  a restored draft and the user presses New search to run it.
- Base: blocked private-mode storage shows an unavailable local history with
  recovery guidance while Job Browser searches and restores its normal session.
- Bad: recording every keystroke, auto-running on selection, or storing history
  in the applied-scope session key.

## 6. Tests Required

- Storage unit tests assert normalization, five-entry retention, deduplication,
  schema rejection, and throwing-storage behavior. Include ID-only duplicate
  recording/reading before the limit with original IDs retained and no read-time
  write; mode, layer order and text/filter differences remain separate.
- JobBrowser tests assert successful versus failed recording, no-read selection,
  unchanged session scope/results, explicit submission, multi-layer restoration,
  and clear-history isolation. Cover every selected-layer edit seam, hidden supplied
  filter summaries/zero salary, multi-layer Narrow guidance, failed exact retry
  with later full draft, empty restoration and native Discard ownership.
- Restored-layer regressions cover named/recent/failed-session sources, later
  invalid ranges, bidirectional switching, complete application and retry after
  returning to the submitted editor. Check equal-content new base identity.
  `browserRestoredLayerEditing.spec.js` uses RESTORED_LAYER_NATIVE_API and an
  empty owned PostgreSQL fixture: three ordered layers, hidden salary0/location,
  date/experience repair, draft save/reload,27-row complete and24-row day search,
  paging/detail/CSV and controlled delivery503/exact retry retaining another
  layer's edits. Dev/build six1366/760/320100/200 layouts verify native44px action
  bounds/font and all44 full-row table digests;320200 adds forced colors/motion.
- `browserHistoryScope.spec.js` uses explicit `BROWSER_HISTORY_API` and the
  tracked route lifecycle fixture. Verify actual guarded PostgreSQL search,
  facets, detail/close and accepted normalized-scope CSV across development and
  loaded frontend at1366 normal/320 with200% root text. Keep exact snapshots,
  diagnostic delivery503/retry, history ID dedup, clear/empty/discard and strict
  main/preview geometry. Controlled delivery failures and root text scaling do
  not imply API outages, provider execution or blanket browser/AT/zoom coverage.
- Run the full frontend test suite, lint, build, and `git diff --check` after
  changes to this contract.
- `browserHistoryPersistence.spec.js` reuses literalJobBrowserHarness.js with
  actual guarded PostgreSQL/public/internal ranked reads and 44-table full-row
  before/after equality. Fault only ephemeral history-key get/set/remove calls;
  a separate window getter case proves unavailable localStorage recovery. Check
  dev/build, all modes and six1366/760/320100/200 layouts, forced colors/reduced
  motion at320200, acknowledged versus previously loaded/unknown history,
  repeated local recovery, native owned/unowned focus, complete unchanged drafts/
  session/hash, real detail/return, accepted-scope CSV, explicit record and reload.
  Existing layer/result/independent retry and literal matrices must also pass
  when their shared fixture harness changes. Controlled vector/model seams do
  not establish provider quality, assistive technology or OS/browser zoom coverage.

  In jsdom tests, bind the unqualified `localStorage` global to the same
  deterministic in-memory object as `window.localStorage`. Node can expose a
  separate process-level storage object, and jsdom's proxy-backed Storage does
  not reliably accept method spies; either split makes get/set/remove failure
  tests exercise the wrong store. Reset the URL with `history.replaceState`
  between tests so delayed hashchange events from a prior mounted view cannot
  invalidate a new request's route ownership. Wait for an accepted result
  before asserting applied-layer UI, and explicitly unmount secondary views
  created during a test.

## 7. Wrong vs Correct

```javascript
// Wrong: selection silently submits and mutates applied state.
onClick={() => fetchJobs({ scope: entry.scope, commitScope: true })}

// Correct: selection only seeds draft state; the existing submit action owns the read.
onClick={() => {
  setDraftLayer(entry.scope.layers[0] ?? createEmptyJobBrowserLayer());
  setRestoredHistoryScope(entry.scope);
}}
```
