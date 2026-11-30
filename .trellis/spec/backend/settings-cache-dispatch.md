# Settings request dispatch and runtime cache transitions

## 1. Scope / Trigger

Apply when changing AI Settings GET/PUT, production health, or the shared Jobs /
Companies LLM cache. Synchronous SQL in an async handler blocks unrelated requests.
Moving these handlers to framework threads also makes cache initialization, status
publication and reset concurrent; protect the complete transition together.

## 2. Signatures

```text
GET /api/settings/ai
PUT /api/settings/ai
POST /api/settings/ai/test
GET /health
get_llm_client(scope="jobs") -> LLMClient
get_llm_status(scope="jobs") -> dict
refresh_llm_status(scope="jobs") -> dict
reset_client(scope=None) -> None
```

Public paths, payloads, profile readiness and request-local Session ownership are
unchanged. Tests use `JOB_INTELLIGENCE_TEST_DATABASE_URL` with a parsed dedicated
`_test` database before opening an engine and require an empty owned schema.

## 3. Contracts

- AI Settings GET/PUT and health are synchronous `def` handlers. Installed
  FastAPI dispatches their complete synchronous work through its existing thread
  pool. Preserve GET get-or-create/commit, PUT validation/commit and normal errors.
  Do not share an ORM Session across overlapping operations or add an executor.
- First-use `AIRuntimeSettingsService.get_or_create()` may race across independent
  request Sessions. If id1 is missing, establish a nested transaction before the
  protected INSERT. A conflicting singleton insert rolls back that savepoint,
  then rereads the committed winner without overwriting its fields. No winner
  means the original IntegrityError propagates. A pending outer-work flush fails
  before the recovery try; never treat it as a singleton race. The service does
  not commit or roll back the caller's outer transaction. Settings GET retains
  its existing explicit commit; other owners keep their own settlement.
- `_runtime_cache_locked` protects factory, status, reset and complete refresh
  using one `RLock` for each supported profile. Refresh holds that profile lock
  through reset, build and status projection. Nested calls are reentrant.
- Global reset acquires Jobs then Companies in that fixed order and clears all
  thirteen maps while owning both locks. Different supported profile operations
  can proceed independently. Unsupported legacy scopes keep existing behavior;
  this is not a new public scope policy.
- Cache publication is serialized within a process. It does not synchronize
  separate API/worker caches or create a cross-request database snapshot. Default
  Job insights retain their independent generation-local saved-runtime resolver.
- A returned client does not retain the cache lock while awaiting a provider.
  Async callers must await `run_in_threadpool` for operations that can acquire
  these locks: Settings probe cleanup/reset, public Company constructors, the
  default Company run service constructor and legacy extract-only Job status.
  Injected services/clients keep their current ownership and bypass default
  construction. Provider network calls remain awaited.
- Thread capacity is finite. Health may wait for its own profile/database;
  responsiveness means unrelated async work can proceed, not a universal latency
  guarantee. Settings probe SQL follows [probe dispatch](./settings-probe-dispatch.md)
  with cancellation-drained request Session ownership. Company generation follows
  [Company dispatch](./company-generation-dispatch.md); other async SQL needs its
  own audit.
- Frontend deadlines, retained drafts, explicit Save/Test and saved readiness
  stay as specified in [Settings profile readiness](../frontend/settings-profile-readiness.md).

## 4. Validation & Error Matrix

| Condition | Required result |
| --- | --- |
| Actual Settings SELECT / UPDATE or health SELECT is held | Unrelated async ping completes before release/expiry; SQL thread differs from loop |
| Same-profile initialization overlaps reset | Reset waits, then leaves no client/model from that initialization cached |
| Two same-profile initializations overlap | One builder invocation and the same returned client |
| Jobs initialization is held | Companies can initialize independently |
| Global reset waits for Jobs | Companies can still initialize before reset acquires its lock; reset subsequently clears both |
| Status read overlaps a held refresh | Wait for complete refresh; return matching active model/provider/readiness |
| Async probe cleanup waits for cache construction | Ping finishes while probe remains pending, then original probe succeeds |
| Public Company service construction waits | Both direct and batch requests leave unrelated async ping available |
| Refresh with unsaved drafts | Saved read completes without persisting or clearing either draft |
| Explicit save is held then released | One PUT persists both models; saved profiles need explicit tests |
| Two fresh Sessions miss runtime id1 together | One singleton/winner configuration; both callers retain outer settlement authority |
| Singleton INSERT fails without a winner | Original error; savepoint protects preceding caller work |
| Pending caller work fails during savepoint setup | Propagate that failure; caller rolls back its own failed transaction |

## 5. Good / Base / Bad Cases

- Good: an actual held Settings UPDATE runs off the loop, ping completes during
  the hold, then Save returns its ordinary persisted response and survives reload.
- Base: ordinary GET, PUT and health retain their existing payloads and errors.
- Bad: make only the route threaded while allowing reset/build/status interleaving,
  hold a synchronous cache lock directly on an async loop, or retain it through a
  provider await. A pending HTTP task alone does not prove loop responsiveness.

## 6. Tests Required

- `test_settings_request_responsiveness.py` uses guarded actual PostgreSQL and
  production routes. Hold SELECT/UPDATE with SQL listeners; assert thread identity,
  no expiry, original request pending and unrelated ping before release. Verify
  exact Settings/health responses and unchanged full Settings row for reads.
  Also hold actual cache construction during async probe reset.
- `test_runtime_settings_initialization.py` forces both actual initial SELECTs
  to miss before insertion, then checks winner fields, caller commit/rollback,
  noncommitting initialization and real NOT NULL/pending unique failures.
  `freshNonAIJourney.spec.js` also opens Settings with native StrictMode reads on
  each fresh database; no first-use500 or singleton collision may be hidden.
- `test_llm_runtime_cache_ownership.py` controls construction and proves reset
  scoped/global reset ordering, complete-refresh status, one-client initialization
  and profile independence without a live
  provider. `test_api_responsiveness.py` retains existing read cases and tests
  direct/batch Company constructor waits with valid public response schemas.
- Retain Settings lifecycle, Job generation/runtime, source/manual enrichment,
  run and Company regressions. Readiness/provider tests do not establish live
  provider reliability or concurrent database write semantics.
- `settingsResponsiveness.spec.js` relays actual owned Settings requests and
  holds actual SQL on development and production builds at 1366/760/320px and
  100/200% text. Assert pending feedback/focus, drafts, SQL/ping thread identity,
  no expiry/release, exactly one explicit PUT, no automatic probe, saved reload
  and explicit restoration/tests. Run original Settings and generation scenarios.

## 7. Wrong vs Correct

```python
# Wrong: synchronous SQL/cache waits execute on the async API loop.
async def get_ai_settings(db=Depends(get_db)):
    return build_settings_response(db)

# Correct: framework dispatch owns the complete synchronous handler.
def get_ai_settings(db=Depends(get_db)):
    return build_settings_response(db)
```

```python
# Wrong: a mixed async operation blocks its loop waiting for cache ownership.
reset_client(scope)

# Correct: await thread dispatch and keep provider awaits outside cache locks.
await run_in_threadpool(reset_client, scope)
```
