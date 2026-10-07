# Verification — Manual Job unsaved exits

## Result and source

Root delivered recommendation3.5/7.1/7.4 at baseline02d2ee21 under the active
autonomous goal. The accepted851-line UI/UX source remains unchanged, SHA256
f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20.
Loaded baseline silently cleared a Chinese title on Dashboard/return; the final
loaded shared-backend check retains the exact title and#add-job after declining
one native confirmation, with zero Manual POST/PATCH requests.

## Delivered contracts

Manual form snapshots include title/Description, Company mode/search/selection,
new Company fields including temporarily hidden input and optional details.
Changed unsent input is protected across Cancel, edit-toggle, detail Escape,
backdrop/close, Sidebar/hash/Back and native refresh. Clean/reverted input exits
directly. Declining keeps fields/editor/accepted URL; accepting exits once without
saving. A known pre-dispatch storage failure keeps draft protection.

Submitted unconfirmed commands remain locked and recoverable in this tab through
the original payload/key, with no unsent-discard prompt. Valid acknowledgement
marks current normalized/restored input clean synchronously before owner success
callbacks. No production API, database/storage schema or dependencies changed.
The only backend change exposes owned Redis prefix in the test-only observation
route for precise drain/cleanup verification.

## Gates and acceptance evidence

| Gate | Result / assertions |
| --- | --- |
| Causal new component tests | Initial implementation absent: guard/refresh/route assertions failed. Two test setup mistakes were corrected (Sidebar label ambiguity and storage prototype spy). |
| Focused component regression |67 passed: Manual unsent13 + App2 + existing save recovery14 + existing detail38. |
| Full frontend |384 passed /39 files; lint and production build passed. Last valid-source query spelling adjustment reran App2 and final lint. |
| Official backend |`pytest tests -q` in backend-api with owned contract DB:771 passed,6 skipped. Existing datetime/Pydantic warnings are retained. |
| Changed harness Ruff |`ruff check tests/e2e/manual_recovery_smoke_api.py` in backend-api passed. |
| Actual committed-response-loss recovery | Existing manualJobRecovery browser test passed with real PG/Redis/model. Actual committed create/edit/approved duplicate responses are deliberately not delivered; replay keeps identical payload/key and stable IDs, Company/Job/receipt/outbox counts, current embedding, retrieval and CSV. |
| Actual unsent exits | Final desktop1366/narrow760 browser tests2 passed,16.2s, against real isolated API/worker. Includes partial Company, long Chinese/English text, native declined Back/hash/reload, every detail exit, accepted Cancel/Escape/Back and Forward, no save on discard, clean refresh, detail/edit/opener focus, Tab wrap and unapplied Browser text. |
| Actual save/read results | Before discard: no create/update effects; after create: +1 Manual Job/+1 Company/1 create event; after edit:1 update event/2 receipts/current embedding. Discard adds no update. Actual lexical list, semantic/hybrid search and multiline CSV contain the saved edits. |
| Loaded runtime | Same final browser tests2 passed,18.7s, on localhost:3000. Only /api/ URLs forwarded to the isolated real API; JS modules came from the loaded frontend. |
| Shared API loaded check | Separate fresh browser with no API forwarding retained Chinese title and URL on decline; no Manual mutation; cleared local draft and returned to Dashboard. Persisted JSON attached. |
| Independent read-only review | No implementation bug confirmed. One evidence gap: actual accepted Back/Forward. Root added and passed real-browser Back acceptance once and Forward with a fresh empty form at both widths. |
| Root final review | Exact changed code/spec reviewed; `git diff --check` passed. Long multilingual narrow screenshot inspected; save controls reachable and modal remains within viewport. |

Original recovery browser assertions require an empty DB. It ran first and passed,
before the dynamically baseline-counted unsent tests added their own records.
Do not interpret all later fixture records as one production command.

## Runtime and cleanup

Only frontend-ui restarted with`docker compose restart --no-deps frontend-ui`.
It is healthy; four source hashes match host/container and served guard code.
All eleven other owners retained their ID, image and start time. Public backend
health remained healthy. See runtime-verification.json.

Three drain observations of the same UUID-owned stream prefix show zero
unpublished outbox rows and zero pending/lag in both active consumer groups.
Canary gracefully stopped with exit0 and was removed. Both owned databases
manual_exit_contract_test/manual_exit_browser_test had zero connections before
drop and are absent. Exact UUID stream keys and lifecycle test keys remaining:0.
Offline model cache copy was removed; owner caches were not mounted or changed.
Shared jobsdb OID16384 remained intact. See cleanup-verification.json.

The first browser invocation omitted its required environment and skipped3 tests;
it is not counted as verification. A cancelled reload leaves Playwright waiting
for navigation, so the final test bounds reload to3s and separately asserts the
native dialog and exact retained input. A later runner hung during added history
testing using unbounded evaluation and an early confirmation-state reset; root
stopped only its own runner and four captured descendant processes, used bounded goBack/goForward and kept
the chosen response until the dialog completed. The final two complete runs
passed. Product code did not change to accommodate those test harness failures.
The MCP wrapper also returned a transient modal before its callback completed;
the persisted separate fresh-browser shared check supplies final evidence.

Evidence logs retained in/tmp/manual-exit-frontend-full.log,
/tmp/manual-exit-backend-full.log, /tmp/manual-exit-browser.log(recovery),
/tmp/manual-exit-unsaved-browser-final.log and/tmp/manual-exit-loaded-browser.log.
Screenshots:/tmp/manual-exit-1366.png,/tmp/manual-exit-760.png and loaded variants.

## Practical limits and continuing goal

Native reload/document-close warnings depend on browser user activation/platform;
no guarantee for mobile process termination. Ordinary drafts are not autosaved.
Recovery remains tab-scoped submitted-command storage. Refused Back restores by
replacing the visited entry; this change does not introduce an indexed router.
Existing inherited-fieldset focus filtering/background isolation are wider
accessibility audit candidates; this delivery is not blanket WCAG conformance.

Issue103 remains OPEN pending explicit user manual QA. Selected child acceptance
is complete; parent UI/UX program and unbounded goal remain active, with remaining
Company outcome styling, Settings readiness, provenance and accessibility audits.

GitHub archive hook returned GraphQL failures; the REST fallback also returned
an error after writing. A subsequent authoritative read confirms exactly one
matching archive-comment marker, with issue103 OPEN. No duplicate was posted.
See github-sync-verification.json.
