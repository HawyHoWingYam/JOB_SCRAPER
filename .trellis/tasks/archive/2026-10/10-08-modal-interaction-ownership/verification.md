# Modal interaction verification — 2026-10-08

Accepted recommendation remains 851 lines / SHA-256
`f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20`.
The user's file was rechecked and preserved. Section 7.1 supplies the selected
focus/background/close/return gate; the parent and autonomous goal remain unfinished.

## Result

Job Detail, Company Detail and Task Control confirmations share native modal
background isolation and explicit keyboard lifecycle. Pending empty confirmation
focus remains inside; only owner callbacks can authorize closure. Job's dirty
Manual guard and submitted unknown-result recovery are retained. Company receives
initial Close focus and Escape/Tab/return behavior. Long scrolled single-control
Company content reveals Close when Tab targets the same element again.

Owners provide logical return refs. The original inner Job scroll container remains
distinct from the outer native dialog. No product backend/schema/provider/security
or automatic-command-retry change was made.

## Causal evidence

- Loaded original Company on frontend3000: focus stayed outside after opening,
  Tab from Close reached BODY, Escape left the dialog open. Six API calls were GET.
- Native Chromium probe: `showModal` rejects background focus but native Tab alone
  leaves last/empty dialogs. Shared explicit containment is therefore necessary.
- Replaced only the three components with their exact HEAD originals at045c6df7,
  preserving all current edits in memory and restoring bytes in `finally`.
  New public Company/confirmation component tests produced three failures: initial
  focus, Escape closure and pending Tab containment. Actual desktop/narrow Job
  background-focus and controlled pending-confirmation browser tests produced four
  failures (`focusRemainsInside` false). Intentional red used trace off to avoid
  the previously established failed-trace archive teardown problem; it is not
  passing evidence. Current components were restored exactly before final checks.
- A stronger real 320px test exposed Close at y=-4036 after long Company content
  was scrolled down while Close stayed focused. Same-element `.focus()` did not
  reveal it. The shared Tab path now explicitly scrolls that same target into view;
  both final desktop/narrow runs verify its full bounds inside the 320px viewport.

## Final checks

| Check | Result and scope |
| --- | --- |
| Frontend full | 433 passed / 45 files after final product change |
| Frontend lint/build | Passed; no separate type-check script exists |
| Docker Ruff/format | Changed private evidence harness passed; format unchanged |
| Actual PostgreSQL evidence lifecycle | 7 passed on guarded modal_ownership_contract_test |
| Official backend full with owned DB/Redis env | 786 passed / 6 skipped |
| Host Vite actual Job/Company plus original Detail | 4 passed at1366/760, including320px saved multilingual reflow |
| Host Vite controlled confirmations | 2 passed at1366/760 |
| Host Vite original Manual consumers | 3 passed: response-loss recovery plus unsent desktop/narrow |
| Final loaded frontend actual Job/Company plus original Detail | 4 passed |
| Final loaded frontend controlled confirmations | 2 passed |
| Final loaded frontend original Manual consumers | 3 passed |

The final loaded nine cases contain seven actual owned PG/API flows and two
controlled Task Control cases. Host and loaded runs repeat the same contracts;
they are not eighteen unique coverage scenarios. The first backend command lacked
optional owned integration env and returned564 passed/228 skipped; it was followed
by the configured786/6 full run and does not substitute for that result. Existing
deprecation warnings remain; no warning suppression was introduced.

## Actual versus controlled boundaries

- Actual Job/Company API routes use PostgreSQL and retained descriptions. Compare
  exact nineteen-table snapshots across read-only modal actions; no business
  mutation beyond actual read-only search/facet POSTs. Original Detail tests also
  exercise actual Manual PATCH, fresh reads, section jumps, related Back, saved
  drafts, controlled transport503/retry and explicit Source evidence restoration.
- Actual Chromium attempts to focus background fields cannot move focus out of
  the dialog. CDP's actual accessibility tree reports background Main navigation
  ignored for `activeModalDialog`; the dialog and internal Job section navigation
  stay exposed. Route/unmount restores Main navigation and actual background focus.
  Playwright DOM role queries alone include native-inert DOM nodes and were an
  inaccurate initial measurement; tests now inspect actual accessibility exposure.
- Controlled Task Control holds the first archive POST, verifies disabled actions,
  Tab/Shift+Tab/Escape containment and background exclusion, then returns503.
  Error retains context; explicit retry produces exactly a second POST and fails
  visibly; Escape then returns to the opener. No real archive/delete/cancel occurs.
- Original Manual consumers use real PostgreSQL, UUID Redis, real embedding worker
  and an offline copy of the existing model. Refused/accepted native confirmation,
  refresh/history/edit/backdrop/focus, actual save/update, current documents,
  semantic/hybrid retrieval and CSV pass. Recovery drops delivery only after a
  real committed response; exact payload/key replay keeps receipt/event counts
  stable. Its explicit owned API fetch/observation URLs now also support the final
  loaded frontend without addressing the shared backend.

## Rollout and resources

Only frontend-ui restarted. All eight changed product source files match the
running container hashes. Six JSX original source maps match exactly; the plain
hook map matches its complete body with Vite's single React import rewrite;
served CSS matches the complete local CSS. `research/runtime-loaded.json` records
the hashes, HTTP frontend health and retained eleven other IDs/images/start times.
The untouched one-shot db-bootstrap is recorded as exited1; it was not restarted
or repaired, and no blanket all-service health claim is made.

Both owned canaries reached application `/health`200 and shut down exit0. Their
inherited image health command targets a different port and is not a canary-health
measurement. Four guarded owned databases were dropped with zero connections;
shared jobsdb OID16384 remains. In each Manual cycle, outbox unpublished count,
consumer pending and lag were zero before graceful shutdown. All six exact UUID
stream keys are absent; root issued zero Redis deletes. Copied model cache,
two owned Vite processes and temporary runner configs were removed. See
`research/cleanup.json`. A macOS /tmp-to-/private/tmp guard mismatch stopped the
first cleanup after DB/canary removal; the exact owned regular-directory guard was
corrected and every final absence check repeated.

An early harness startup failed because a fixture flag preceded a function-local
`os` import. Module import fixed it; stopped canary was removed and only its guarded
browser DB rebuilt before dependent verification. Startup failures, inaccurate
AX queries, earlier Company bounds failure, trace teardown timeout and interrupted
runner are excluded from passing results.

Root completed implementation/standards/spec review. Independent scout review is
unavailable at the cumulative agent thread limit; no independent-review claim.
Chromium and controlled composition/stack checks do not establish every browser,
screen reader or blanket WCAG conformance. Broader skip-link, zoom, contrast/motion
and efficiency audits remain in the parent; security remains excluded. Issue112
stays OPEN pending explicit user manual QA; no push or issue closure.

Local work9954d607, archive123ba6d5 and parent coverage6af0d0ae are recorded.
Session96 records validation/limits and continuing ACTIVE goal. Existing issue112
archive comment6045824451 was patched with evidence; exactly one comment remains
and the issue is OPEN. Every child AC is satisfied; broad coverage remains unfinished.
