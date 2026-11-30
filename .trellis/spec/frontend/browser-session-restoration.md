# Browser Session Search Identity

## 1. Scope / Trigger

Use for bare Jobs reload/return, explicit Source/Skill route entry and accepted
result persistence. Same-tab restoration is distinct from named local criteria
and submitted search history.

## 2. Signatures

```javascript
writeJobBrowserSession(storage, scope, retrievalMode='lexical', page=1)
readJobBrowserSessionResult(storage) -> {state:{scope,retrievalMode,page}|null,error:string|null}
readJobBrowserSessionState(storage) -> {scope, retrievalMode, page} | null
readJobBrowserSession(storage) -> scope | null // compatibility projection
clearJobBrowserSession(storage)
```

Key `job-browser-applied-scope:v1` stores
`{version:1,scope:normalizedScope,retrieval_mode:'lexical'|'semantic'|'hybrid',page}`.
Old version1 scope-only payloads mean lexical; explicit unknown/null modes reject.
Missing, nonpositive, fractional, unsafe or nonnumeric page hints mean page1;
the optional navigation hint cannot discard valid complete criteria/mode. Only
positive safe integers round-trip. Reading never rewrites stored bytes.
Session, history and named-search readers share isJobRetrievalMode from
utils/jobRetrievalMode rather than maintaining three independent mode lists.
All three readers use isStoredJobBrowserScope before normalization. Its shared
owner is components/jobBrowserStoredScope.js, extracted from named searches.

## 3. Contracts

Successful committing result reads write their captured requested mode with
accepted complete scope and final page. A later draft selector or failure/stale
response cannot change this identity. Successful page reads update only the page
hint with their captured accepted scope/mode; they cannot adopt another response's
criteria as a new search. Persist only the final corrected page, or page1 for a
genuine zero total. No intermediate empty correction is saved. Empty accepted
scope at page1 removes the key as before; empty scope at page>1 preserves corpus
pagination. Explicit empty New search still clears it.
Storage getter/setter/remover/parser failures remain optional and cannot convert
successful results into errors or interrupt draft/edit/history/route/facet work.

Stored scope must be an object with a layers array. Every layer has a nonblank
string client_id, string text_expression and object structured_filters. IDs are
unique within a scope because edits/removals address layers by ID. Validate all
known supplied filter shapes before normalization: nullable/omitted fields,
nonblank string arrays, scalar strings, finite numbers or strings for numeric
draft fields, and recognized or blank Source. Reject unknown structured filter
keys rather than reinterpret criteria. Extra scope/layer metadata stays compatible.
Do not impose new range/date parsing: existing draft/API validation owns it.

Missing/inaccessible optional storage remains a quiet ordinary fallback.
Unreadable/version/mode/scope data returns a local restoration error without a
storage mutation. Bare Jobs shows a named Saved search restoration alert stating
old criteria were not applied and pointing to existing New search. It performs
the ordinary fresh lexical empty-scope read with captured persistSession=false.
This option is retained in resultRequest and exact retries: initial success,
read failure/retry, pagination, facets and export cannot clear/overwrite the
invalid stored bytes. Successful explicit committing search uses the default
persistSession=true and clears the superseded notice; optional write failures
remain optional. Explicit empty New search retains normal key removal. Explicit
Source/Skill route ignores malformed storage and retains its existing persistence.
Never normalize a damaged layer into a blank fabricated criterion or auto-submit
the remaining good subset as though it were the complete saved search.

The accepted result's session-persistence permission is independent of the latest
attempted read. Detecting malformed criteria immediately disables automatic page
writes, including when its fallback fails and prior accepted rows remain pageable.
A failed explicit replacement cannot enable them; only its accepted
commit may restore ordinary persistence. Exact retries retain their captured
permission and page. Do not infer permission from resultRequest, which changes
at request start and can describe a failed replacing search.

Bare Jobs route effect rereads the saved mode/scope/page, resets modal/editor,
aligns draft mode and exposes all saved layers in Restored search draft while
loading. Explicit Source/Skill route seeds choose lexical/page1 and ignore the session.
Successful internal hash synchronization retains its existing skip/ownership.
New/edit/refine/clear actions stay at page1. Page size remains the existing24.
No rows/draft/scroll persistence or frozen-result promise is introduced; return
and reload always read current server data, including strict-descent shrink.

Route-entry reads pass `syncRoute:false` to fetchJobs and capture that option in
resultRequest for exact retries. Reading the accepted route may restore a
representable Source/Skill session on bare `#jobs`, but must retain that incoming
URL/history entry. Otherwise Back to bare Jobs immediately pushes its Source URL
again and traps traversal. Explicit new/refine/edit/remove/clear submissions keep
the default `syncRoute:true` and synchronize only their successful scope.

`lastWrittenRouteHashRef` is a one-boundary acknowledgement, not an indefinite
hash allowlist. At each observed route change, capture and clear it before
checking equality. A matching owned hash skips its redundant read without
resetting results/drafts; a different accepted route expires the marker and reads
normally. Later Back/Forward to the old hash must not skip its explicit route.
Bare Jobs always restores the latest successful tab snapshot, not a frozen
snapshot for each history entry. Source/Skill URLs remain lexical/page1 entry
instructions. Cross-view drafts/rows/scroll are not persisted. App owns top-level
scroll landing; same-view reads retain existing content/focus behavior, and native
detail close retains its opener and inspection scroll.

The complete restored scope reuses existing history-draft ownership. Its initial
first layer, mode and complete scope/base are captured in submittedDraft and
submittedHistoryDraft={base,scope,layer,mode}. On success gate both editor/base
clearing with scopeUtils.restoredDraftsAreEqual: same base reference and same
normalized complete scope, selected layer and mode. A failure keeps every
layer/ID/hidden criterion editable through Edit restored layer N actions.
Switching snapshots current pending criteria and never reads/applies them.
Explicit New search checks every layer's editable calendar/experience ranges;
automatic initial session read keeps its existing API validation/error behavior.
Exact retry retains submitted mode/scope; later text/mode changes stay unapplied.
An unavailable mode is retained visibly; choosing Keyword and explicitly New
search applies the full reviewed scope without dropping other layers.

## 4. Validation & Error Matrix

| Condition | Behavior |
|---|---|
| Legacy version1 without mode | Keyword restoration |
| Unsupported explicit mode/version/unreadable or damaged criteria | Named restoration alert, fresh lexical read, preserved invalid bytes through automatic fallback/retry |
| Missing/inaccessible storage | Quiet ordinary initial fallback; accepted search remains usable |
| Duplicate layer IDs | Reject complete stored scope before edit can replace multiple layers |
| Explicit new search fails then captured retry succeeds | Retain invalid bytes/notice on failure, persist accepted complete scope on retry, preserve later draft |
| Successful mode then later unapplied mode then reload | Reread last successful captured mode |
| Accepted page2 then exit/reload | Fresh page2 read with complete accepted scope/mode |
| Pending/failed/cancelled/obsolete page read | Previous stored page remains |
| Restored page exceeds current last page | Strict-descent correction; save only final valid page |
| True zero total on a later page | Save page1, retaining nonempty criteria or clearing empty corpus key |
| Invalid optional page metadata | Page1 with complete valid criteria/mode; no read-time rewrite |
| Invalid criteria fallback, failed explicit replacement, successful page | Exact invalid bytes and restoration notice retained |
| Explicit Source/Skill route during unrelated mode draft | Keyword route scope wins |
| Saved Meaning/Combined fails | Named read error/exact retry plus complete editable draft |
| Later first-layer/mode edit then successful exact retry | Original result/session mode commits; later full draft remains |
| Current restoration superseded/unmounted | Existing generation/abort/hash checks reject all stale side effects |
| Back to bare Jobs with saved Source/Skill scope | Fresh saved scope/mode/page read; incoming bare URL remains and Back can reach the prior view |
| Automatic route read fails then exact retry succeeds | Same captured syncRoute:false; no new history entry, later draft remains unapplied |
| Internal hash is next observed route | Consume marker once; no duplicate results/facets or draft/page/history reset |
| Another route arrives before internal hash acknowledgement | Expire marker; later Back/Forward to old hash performs its normal explicit route read |

## 5. Good / Base / Bad Cases

Good: successful two-layer Combined search returns at its last accepted page after route exit or
reload, with Combined facets/CSV. Base: old scope-only session still restores
Keyword. Bad: scope returns under Keyword merely because a new component starts
with that default, or a failed restoration recovery silently submits only layer1.

## 6. Tests Required

Session tests cover all modes/captured normalization, legacy no-write projection,
explicit invalid-mode rejection and previous throwing-storage/clear contracts.
Page tests add all three modes, unfiltered later pages, explicit empty page1 clear,
bad optional hints, failed-next/exact retry, later drafts, obsolete page settlement,
repeated correction, true zero, Source precedence and invalid-byte protection
after a failed explicit replacement.
Shared scope tests cover every supported shape, nullable/zero/date/extra metadata,
unknown criteria, invalid arrays/scalars and duplicate IDs without mutation.
Session/history/named public tests prove rejection before normalization, whole
invalid history entries excluded with valid neighbors retained and no read write.
Browser cases assert successful remount/facets/CSV identity despite later draft,
explicit route precedence, failed capability/read restoration, full recovery and
later complete draft retained through captured retry. Keep existing complete
history/named/export/pagination/cancellation/storage/focus tests.

Native `browserSessionMode.spec.js` uses owned PostgreSQL/Redis/offline real model
and actual embedding worker/search/facets/CSV for both ranked modes. Check dev/
build reload/route return, exact normalized scope/IDs/result kind/CSV, detail
focus, controlled503/capability recovery and source precedence across six layouts.
Compare current-table snapshots after seeded projections stabilize. Controlled
delivery/capability/root text tests do not prove external-provider availability,
AT/browserzoom/storage durability or ranking quality across arbitrary corpora.

`browserSessionPage.spec.js` uses a fresh empty owned PG evidence API with55
three-Source Jobs and current fixed vectors. Actual public search/retrieval/detail/
Company/CSV routes verify accepted page2, route return/reload, unapplied criteria,
native detail focus return, controlled503/exact retry, stale page4 -> page3,
explicit Source page1 and real empty search. Dev/build desktop/narrow enlarged
root text includes forced colors/reduced motion; this is not OS/browser zoom or
assistive-technology evidence. Controlled query encoding/capabilities do not prove
live model/provider availability or ranking quality. Compare complete metadata
rows, allow only GET/pure read POSTs and clean exact owned resources.
Record all initial requests: development StrictMode can start an aborted initial
page4 plus its replacement before the one page3 correction. Assert that bounded
prefix and one correction without discarding recorded reads or inflating coverage.

`browserStoredScopeRecovery.spec.js` opts in through BROWSER_STORED_SCOPE_API.
Use the fresh owned PostgreSQL evidence API (no provider/model/Redis) with real
lexical search/facets/CSV/detail and explicitly controlled local storage/503
delivery. Dev/build six layouts verify invalid tab read/failure/retry still keeps
bytes, true fresh five results/export, whole valid recent/named AND restoration
without a read, failed explicit replacement -> exact retry preserving later text,
one-result accepted CSV/reload/native detail return, Source precedence and explicit
unfiltered replacement. Verify whole notice words/native14/28px/bounds,44complete
table digests,0commands/pageerrors and exact cleanup. Re-run original named/history
native consumers; they retain save/delete/quota/mode and full draft ownership.

## 7. Wrong vs Correct

`browserRouteHistory.spec.js` covers controlled HTTP development/build delivery
at1366/760/320 ×100/200% root text. Its ordinary route flow verifies Back out of
Source to bare Jobs and then the previous view, Forward, accepted page2, draft
policy, native detail focus/scroll return, actual UTF-8 multiline CSV bytes and
failed reload/exact retry without changing the bare URL. Its race flow installs
a competing hash navigation before App's listener, then verifies Back/Forward
to both Sources and Skill, storage/facets/CSV authority and reload. An earlier
listener installed after App did not force the missed acknowledgement and is
not causal race evidence. Wait for a new read and successful timestamp, because
identical retained rows can otherwise hide a missing restoration. These fixtures
prove frontend history/ownership, not native database queries, provider relevance,
browser zoom, real assistive technology or mobile soft-keyboard behavior.

```javascript
// Wrong: live draft mode implicitly reinterprets the restored scope.
fetchJobs({scope: readJobBrowserSession(storage), commitScope: true});

// Correct: complete successful identity explicitly owns its fresh read.
const saved = readJobBrowserSessionState(storage);
fetchJobs({scope: saved.scope, requestedRetrievalMode: saved.retrievalMode,
  page: saved.page, commitScope: true, syncRoute: false});
```
