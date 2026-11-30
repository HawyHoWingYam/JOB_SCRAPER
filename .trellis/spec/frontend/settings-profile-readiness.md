# Settings profile readiness and draft tests

## 1. Scope and trigger

`components/settings/AISettingsPage.jsx` owns two independent Jobs/Companies
drafts and the saved runtime view. A draft probe does not save configuration,
but it records test metadata that can change saved runtime readiness. Never
equate a successful draft test with a saved or executable profile.

## 2. Signatures

- `GET /api/settings/ai`: authoritative saved configuration and runtime view.
- `PUT /api/settings/ai`: explicit settings save; returns the saved view.
- `POST /api/settings/ai/test`: `{scope: "jobs" | "companies", profile: {...}}`.
  Selected-provider fields use the existing flat profile names. An empty API
  key retains the saved credential according to the service contract.
- `AIRuntimeSettingsService.ensure_profile_runtime_ready(scope)` gates execution.
  Production API/service signatures and database schema are unchanged.

## 3. Contracts

GET/PUT require object-valued `persisted_config`, `effective_config` and
`provider_catalog`. Missing runtime metadata is an unavailable state; missing
required configuration objects make the read/save acknowledgement incomplete.
`decodeAISettingsResponse` is the Settings-local acceptance boundary for initial
GET, saved-status GET and explicit PUT receipts. Validate the UI-consumed nested
provider/field/format metadata, configuration values and supplied runtime fields
before updating React state. A malformed successful response must enter the
existing error owner rather than crash rendering, coerce an object label or
clear a draft. Return accepted payloads unchanged; preserve additive properties,
dynamic providers, keyed-only catalogs, request_key/requestKey field aliases and
array-provider precedence over shadowed keyed metadata. Missing/null runtime
metadata remains compatible; it does not establish readiness. Local shape errors
use the incomplete-response message without inventing a diagnostic request ID.

`runtime_status` and `company_runtime_status` carry `is_ready`, `requires_test`,
`configured_provider`, `last_test_status`, `last_tested_at`, `last_test_error` and
`degradation_reason`. Company `web_search.available` and its reason are a
separate capability from ordinary model readiness.

`last_tested_at` is ISO text from UTC values in timezone-free Settings DateTime
columns. `formatProfileTestTime` adds `Z` to a timezone-free ISO datetime before
using the shared Hong Kong formatter; preserve existing explicit offsets. Do not
parse the naive string as browser-local time. For example, `2026-10-07T16:30:00`
must render `08 Oct 2026, 12:30 am HKT`, identically to the explicit UTC form.

Readiness uses the saved profile fingerprint and test history. A passed probe
of a changed draft does not make the old saved configuration ready; explicitly
save that tested draft. A failed draft probe records `last_test_status=failed`
and may block its saved profile even when configuration fields did not change.
Failed/unsupported Company Web Search leaves ordinary model readiness intact.

Each local result belongs to its profile and serialized test-request snapshot.
Editing tested fields makes that result inapplicable; reverting restores its
applicability without repeating the probe or moving focus. Testing the other
profile preserves the earlier result. Confirmed Save/Discard clears transient
draft results. Refresh changes only the saved view and retains all draft fields,
including typed credentials.
Manual Refresh saved status keeps its native focus during the pending GET with
aria-disabled/aria-busy and the synchronous existing controller guard. Duplicate
activation cannot replace or multiply that read. Late success/error never moves
focus back after the user intentionally moves elsewhere; see settings-section-reflow.

Initial Settings and saved-status GET errors retain `{message, requestId}` through
the shared `normalizeRequestError` helper. Initial HTTP failures keep the existing
`Failed to load AI settings (<status>)` message; the retained-status alert keeps
its existing explanation. Render keyed `RequestDiagnostic` beside the owning
message, so a replacement ID resets copy feedback. Copy does not retry or submit.
Initial retry clears its old alert at the existing load-start point. Pending
status refresh retains its prior error/ID until its next outcome; successful
refresh clears it while preserving both profile drafts and typed credentials.
Header, transport and timeout IDs are supported. Local rejection of a malformed
successful settings payload does not fabricate a response diagnostic ID. These
read diagnostics do not alter PUT/probe feedback or recovery authority.

Use shared `fetchJsonWithTimeout`: GET/PUT have the ordinary 15-second deadline;
the provider probe has `660000` ms, accommodating two 120-second model attempts
and two 180-second search attempts plus margin. Own actions/reads with abort
controllers, check mounted/controller identity, and cancel on unmount. Display
the probe result before its follow-up GET finishes. Never automatically repeat
POST/PUT after a lost response. A deadline does not prove server work stopped.

## 4. Validation and error matrix

| Condition | Presentation and recovery |
| --- | --- |
| Fresh `is_ready=true` | Saved runtime Ready; local draft remains separate |
| `requires_test=true` | Needs test with the actual saved-profile reason |
| Fresh `is_ready=false` | Blocked with actual reason/test error |
| Missing readiness | Neutral Unavailable, retaining known saved provider |
| Probe HTTP422 | Profile-scoped failure/validation diagnostics; always reread GET |
| Probe transport failure/deadline/incomplete success body | Test result not confirmed; reread GET, preserve draft, no automatic probe |
| Company model passes, search fails/unsupported | Passed with warnings; separate Web Search unavailable reason |
| GET failure/incomplete view | Retain last known saved data, neutral freshness, explicit GET-only Refresh saved status |
| PUT validation failure | Keep draft and actual validation errors; map known `loc` keys to the matching control with `aria-invalid` and `aria-describedby` while retaining the focused summary |
| PUT transport failure/incomplete acknowledgement | Save not confirmed, keep draft, mark saved view stale; inspect with GET |
| Superseded/unmounted response or error | Ignore it; no follow-up read from an unmounted probe |

POST success requires `ok===true` and a compatible scope if supplied. A 200
status with absent/malformed JSON cannot establish a passed test. Failed saved
reads must remove the aggregate Ready claim while preserving last-known labels.

For PUT 422 field association, only a two-segment FastAPI location of the form
`["body", "<known request key>"]` may populate the inline field-error map.
Derive known provider and secret request keys from the returned provider catalog,
include the top-level concurrency keys and the Companies-prefixed variants, and
keep query/path/nested/unknown locations in the focused summary only. This
prevents a same-named error from an unrelated request location from marking a
control that the user did not submit.

## 5. Good, base and bad cases

- Good: edit Jobs, test, see saved Needs test, explicitly Save, then see Ready;
  Company stays independent and typed fields survive intermediate GETs.
- Base: test unchanged saved settings; render scoped feedback and reread saved
  readiness, including after rejection. Announce/focus only the latest result.
- Bad: probe response is lost after execution. Show unconfirmed local outcome;
  a successful GET establishes saved state as of that read without replaying.

## 6. Required tests

`AISettingsReadiness.test.jsx` covers failed-probe rereads, independent profiles,
draft retention, snapshot applicability/revert focus, stale-read recovery,
missing metadata/JSON, probe deadline, unmount cancellation and incomplete save
acknowledgements. Existing Settings tests retain routes, validation and drafts.

`AISettingsResponses.test.jsx` uses the real shared request client and page for
nested malformed initial responses, GET-only recovery with both drafts retained,
damaged PUT receipts with retained test feedback, compatible catalog/runtime
variants and obsolete StrictMode responses. `settingsResponseRecovery.spec.js`
wraps actual owned Settings GET/PUT responses with controlled nested damage at
1366/760/320px and 100/200% text size on development and production builds.
Assert the complete Settings row digest is unchanged through failed GETs,
one explicit PUT has actually persisted despite its damaged receipt, later drafts
survive GET inspection, and no save/probe is automatically repeated. Then complete
explicit tests for both saved profiles and reload. Deterministic external probes
are distinct from live-provider reliability; the fixture owns one Settings table.

`AISettingsReadDiagnostics.test.jsx` uses the real shared client for both GET
owners, header/generated IDs, actual15s deadlines, copy success/unavailability,
no-clipboard fallback, replacement feedback, draft/focus preservation and
StrictMode/unmount stale responses. `settingsReadDiagnostics.spec.js` checks
the actual owned Settings API/PostgreSQL saved data through read-only recovery
at six layouts on development/production builds; clipboard behavior and error
delivery are controlled. Assert long selectable IDs,44px hit targets, unchanged
saved payload/probe-call state and no POST/PUT during diagnostic recovery.

`backend/tests/test_settings_profile_lifecycle.py` uses an empty guarded `_test`
PostgreSQL DB and production routes/services. Assert unchanged saved fields
after probes, persisted failures and execution gate codes, fingerprint readiness
after explicit save, search-only warnings, invalid-save immutability and no
provider calls during GET. Patch only external probe clients and owned DB wiring.

`e2e/settingsProfileReadiness.spec.js` verifies desktop/narrow actual API/PG
edit/test/save/fail/retest, search warning, lost response and GET recovery,
unchanged snapshots/no extra mutations, focus, reload and horizontal reflow.
Use `VITE_PROXY_TARGET` for the owned canary; `LIVE_BROWSER_CANARY=1` verifies
the loaded frontend. Controlled delivery errors are distinct from real provider
network tests; do not claim live-provider reliability or active-run snapshots.

`settingsResponsiveness.spec.js` holds actual owned Settings SELECT/UPDATE while
the loaded page refreshes/saves, rather than delaying a synthetic HTTP response.
Assert the unrelated async ping finishes off the SQL thread before release/expiry,
pending Refresh retains native focus and both drafts, and one explicit PUT saves
the models with Needs test readiness. Reload and explicit tests complete recovery.
Run six layouts on both development and production builds alongside the original
Settings and Job runtime cases. Keep separate evidence filenames for each suite;
see [Settings cache dispatch](../backend/settings-cache-dispatch.md) for backend
ownership and finite thread-pool limits.

`jobInsightPreparation.spec.js` holds the generation's actual Settings SELECT
before its saved-row snapshot. While that SQL remains held, complete explicit
draft Test/Save from Settings, then release and inspect actual new-model summary
and stored provenance through the public Job read. Reload starts no generation.
Pair this with the original provider-hold scenario, where already-started output
retains its old model after Save. Snapshot ownership follows the actual row read,
not thread-pool submission; see [AI enrichment contracts](../backend/ai-enrichment-runs.md).

`geminiSDKWorkflow.spec.js` changes Jobs to Gemini via explicit draft Test/Save,
then holds actual pinned SDK HTTP during default generation. Saved-status Refresh
and async ping remain usable; release publishes matching summary/model and reload
does not generate again. Companies remain independent; explicitly restore/test/
save the original profile for adjacent workflows. SDK serialization/parsing is
real, transport is controlled; see [Gemini SDK dispatch](../backend/gemini-sdk-dispatch.md).

`zhipuSDKWorkflow.spec.js` verifies the equivalent actual SDK Test/Save/held HTTP/
Refresh/public Job publication/reload flow, with the existing fixed glm-4-flash
model and no new model control. Run six layouts on development/production builds
alongside Gemini and original Settings/runtime/SQL workflows, preserve Companies,
and explicitly restore the tested custom profile. See [Zhipu SDK compatibility](../backend/zhipu-sdk-dispatch.md)
for pinned dependency, retry/cancellation and finite thread-pool contracts.

## 7. Wrong versus correct

`settingsProbeResponsiveness.spec.js` holds actual request-local probe preparation
and passed/failed persistence SQL for both profiles. During Test, existing UI
duplicate controls/Refresh stay disabled; unrelated async ping and separate saved
GET remain available. Verify retained drafts and owning metadata, automatic
follow-up GET, explicit retest/Save/ready reload, then restore original tested
profiles. Six layouts on development/production builds alongside SDK/runtime
flows. A failed changed draft retains the prior success fingerprint and can still
require Test for the saved configuration. See [probe database dispatch](../backend/settings-probe-dispatch.md)
for worker draining and request cancellation/commit limits.

```jsx
// Wrong: rejected tests changed persisted metadata but this keeps old Ready.
await testDraft();
await refreshSavedStatus();

// Correct: preserve the outcome/draft and reread after every result.
try { result = await testDraft(); }
catch (error) { result = describeProbeOutcome(error); }
finally {
  if (stillOwnsMountedAction()) {
    showScopedResult(result, testedSnapshot);
    await refreshSavedStatus();
  }
}
```

Do not add usage/cost estimates without records/pricing provenance, or promise
that active runs retain old settings without reviewing their actual ownership.
