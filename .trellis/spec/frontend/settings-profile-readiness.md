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
| PUT validation failure | Keep draft and actual validation errors |
| PUT transport failure/incomplete acknowledgement | Save not confirmed, keep draft, mark saved view stale; inspect with GET |
| Superseded/unmounted response or error | Ignore it; no follow-up read from an unmounted probe |

POST success requires `ok===true` and a compatible scope if supplied. A 200
status with absent/malformed JSON cannot establish a passed test. Failed saved
reads must remove the aggregate Ready claim while preserving last-known labels.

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

## 7. Wrong versus correct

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
