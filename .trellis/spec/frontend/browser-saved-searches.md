# Named Local Browser Searches

## 1. Scope / Trigger

Use for explicitly named reusable Job Browser criteria. Keep this independent
of five-entry submitted history and same-tab successfully applied session scope.
The product saves criteria, not result rows or an account-synchronized record.

## 2. Signatures

```javascript
readJobBrowserSavedSearches(storage) -> { entries, error, storageUnavailable }
saveJobBrowserSearch(storage, { name, scope, retrievalMode }) -> { entries?, error, storageUnavailable? }
removeJobBrowserSavedSearch(storage, id) -> { entries?, error, storageUnavailable }
```

Key `job-browser-saved-searches:v1` contains `{version:1,entries}`. Up to10 entries
have id/name/scope/retrieval_mode/saved_at/date_policy=fixed/ordering=server_default.
Names trim, max80characters, case-insensitive unique; a duplicate does not replace
the old search. Hitting the limit rejects rather than silently evicts.

## 3. Contracts

- SavedSearches receives appliedScope/appliedMode plus the complete draftScope:
  replaceLayerInScope(activeScope,editingLayerId,draftLayer) while editing, else
  pendingSearchScope used by New search. Preview every layer before saving.
- Applied results explicitly uses the last successful criteria/mode; pending
  draft changes are excluded. Draft saving is not server validation/application.
- Both paths normalize with the existing scope/query utilities and preserve
  ordered layers/IDs, hidden supported filters/zero and retrieval mode.
- Dates already materialized by presets are saved as exact dates. They do not
  advance on restore; state this policy visibly. No current API sort option
  exists; store server_default without claiming a stable result snapshot/order.
- Read validates container/policies/consumed scope fields before normalization.
  Scope validation uses isStoredJobBrowserScope, shared by session/history reads.
  Layer IDs must be unique within each scope so editing one layer cannot replace
  two stored AND conditions. Keep existing names/policies/entry-ID validation.
  Malformed/unknown version/policy/filter data produces a readable local error
  without overwriting it or silently restoring All jobs. Extra entry metadata
  remains compatible, supported current filter shapes and nulls normalize normally.
- Save/remove reread the current persisted collection before synchronous write;
  failed getter/setter/missing storage returns error without publishing success
  or replacement entries. storageUnavailable=true identifies storage/format
  failure; preserve the previous acknowledged entries/name and show Unavailable
  initially or N previously loaded. Missing key is known0, with false. Successful
  reads/writes return false; this internal metadata is never persisted.
  Duplicate/limit rejection after a successful reread returns its fresh entries
  and false together with the error: show the known N named locally, no receipt.
  Name/criteria validation before reading omits availability/entries, preserving
  prior read state. Do not classify every rejected operation as unknown storage.
  Local Retry only rereads; it never repeats save/remove or searches.
  This is not a cross-tab transaction, synchronization or durability guarantee.
- Use current facet labels where known and retain exact codes otherwise. Never
  rewrite an unavailable taxonomy value/mode to a different search silently.
- Restore through JobBrowser's existing guarded full-scope draft callback:
  no fetch/session/hash/applied scope/export change. Keep existing restored
  preview, explicit New search/retry/later-edit ownership and capability gates.
  The callback returns false if a current result flight rejects restoration.
- Each restored layer has a native Edit action with selected state/context.
  Switching snapshots the complete pending scope, retaining IDs/order, hidden
  filters and edits to every other layer without a fetch/storage/application.
  Explicit replacement checks every layer's editable calendar/experience range;
  off-editor errors identify their layer, selected errors reuse exact field
  correction. Draft saving remains unvalidated. Complete normalized scope,
  editor selection/mode and base identity guard both retry clearing paths; see
  [Browser Search History](./browser-search-history.md).
- Disclosure starts collapsed, preserving compact first-result entry. Native
  name/source/actions and long summaries reflow. Source uses wrapping native
  radios with44px label targets; enlarged Layer changes draft must not be clipped
  by a single-line select or break known words. Successful focused entry removal
  returns focus to the name input. Successful focused Retry uses the same
  persistent input; failed Retry/removal keeps its control focused. Unfocused
  activation preserves deliberate other focus. Named Save/Remove/Retry targets
  are44px minimum, with scoped specificity against later generic40px rules.
- Clear submitted history leaves named entries untouched; each key/lifecycle
  stays independent. Commands/security/backend schema/providers are unaffected.

## 4. Validation & Error Matrix

| Condition | Result |
|---|---|
| Blank/long/invalid criteria before read | Readable error; preserve prior availability and entries |
| Duplicate name after readable collection | Publish acknowledged collection and known count; error, no overwrite/receipt |
| Ten saved entries after readable collection | Known10; reject another without eviction; explicit removal frees a slot |
| Unsupported/malformed stored criteria/policy/version | Local unavailable alert; preserve original stored bytes |
| Local read/write fails | Keep name and acknowledged entries, Unavailable/N previously loaded; no Saved/Removed success |
| Local Retry succeeds | Read only, known count; owned focus returns to name input |
| Applied read not yet accepted | Applied save unavailable |
| Current result flight | Block draft save/restore; current read retains ownership |
| Saved mode is unavailable now | Restore it visibly; explicit submit stays gated |
| Stored taxonomy label changes | Current label or retained exact ID, unchanged criterion |
| Restore and then edit/retry | All other layers remain; captured retry does not erase later draft |

## 5. Good / Base / Bad Cases

Good: save a two-layer applied Keyword search while a different Combined draft
is visible, then restore/reapply all saved layers explicitly. Base: save concrete
date bounds and restore those same bounds later. Bad: save only layer1, report
success after quota failure, auto-run on restore, or silently evict a named entry.

## 6. Tests Required

Storage tests cover full scope/IDs/zero/dates/modes, names/limit, unsupported data,
no-overwrite, fresh entry preservation, read/write failures and key isolation.
JobBrowser cases cover applied/draft/edit source, no-read complete restoration,
successful explicit search, quota/delete/reload recovery and unavailable mode.
`browserSavedSearches.spec.js` uses guarded owned PostgreSQL/API success data and
explicit controlled failure/storage/mode fixtures: exact criteria/reload/restore,
failed GET-delivery response recovery through existing POST read (not a mutation),
retained later edit, authoritative all-scope CSV bytes/count/body, detail return,
native delete focus, current-table equality, bounded action/read counts and six
development/build layouts. Re-run `browserHistoryScope.spec.js` with its unchanged
actual evidence API. Root text sizing/high contrast/motion do not establish
AT/browserzoom/OSstorage/account/provider or broad accessibility coverage.

`browserNamedSearchStorage.spec.js` adds unavailable/known0, retained getter/
writer/format errors, non-replayed retry, initially unknown duplicate/limit,
owned/unfocused continuation and full draft/save/restore/detail/CSV/reload.
Its actual literal+Python layered fixture runs all three modes and six dev/build
layouts with44-table full-row snapshots. Shared ephemeral key-specific faults
live in browserLocalStorageFaults; rerun the old history/literal/layer/retry
matrix after changing it. The original named/history fixture is also preserved;
optional NAMED_STORAGE_LEGACY_EVIDENCE_DIR only isolates its screenshot output.

## 7. Wrong vs Correct

```javascript
// Wrong: restore applies immediately and replaces displayed/exported criteria.
onSelect = entry => fetchJobs({ scope: entry.scope, commitScope: true });

// Correct: reuse the guarded draft-only restore; explicit submit owns the read.
<SavedSearches onSelect={handleSelectHistory} appliedScope={activeScope}
  appliedMode={appliedRetrievalMode} draftScope={completeDraftScope} />
```
