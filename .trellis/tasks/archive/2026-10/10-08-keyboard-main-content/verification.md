# Keyboard main-content verification — 2026-10-08

## Delivered result

App's first keyboard control is now a native Skip to main content link, visible
when focused. Activation focuses the stable main and resets its scroll position
without changing App's route fragment/history or invoking navigation/draft guards.
The next Tab enters main controls when available. Link width/wrapping/outline and
inset main focus styling use the existing palette and native forced-color behavior.

The accepted user recommendation remains851 lines/SHA
`f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20`.
Section7.1's direct keyboard-entry requirement is selected. Only App.jsx/App.css
product files changed; no API/schema/provider/security change or route autofocus.
The autonomous goal and UI/UX parent remain unfinished.

## Causal evidence

- Loaded frontend3000/#jobs at1366/760 had no skip link. First Tab Dashboard;
  subsequent buttons Job Browser/Add Job/Companies/Scheduler/Crawl Tasks/OfferToday
  Keywords/AI Enrichment/Settings; tenth Tab reached Filters in main. Baseline loop
  uses actual native keys and public names, not inferred DOM counts.
- New actual App tests before implementation:3 failed/2 original passed, precisely
  missing the named skip link. After implementation all5 passed.
- Exact original App.jsx from205f6f27 substituted temporarily, current bytes saved
  and restored in finally. Three new browser tests fail on missing focused link;
  intentional red uses trace off and is not passing evidence. Current App was
  restored exactly before later host/final loaded checks.

## Final verification

| Check | Evidence |
| --- | --- |
| Full frontend | 436 passed / 45 files |
| ESLint / Vite production build | Passed; final ESLint repeated after browser test strengthening |
| Actual dedicated PostgreSQL evidence lifecycle | 7 passed on keyboard_main_contract_test |
| Host actual keyboard entry | 2 passed at1366/760, with320px default/enlarged text |
| Host controlled lazy/forced colors/all-nine views | 1 passed, including strengthened all-nine-view follow-up |
| Host original Detail/modal consumers | 6 passed:4 actual PG/API and2 controlled confirmations |
| Host original Manual consumers | 3 passed: actual response-loss plus unsent desktop/narrow |
| Final loaded frontend main suite | 9 passed with all final assertions |
| Final loaded frontend original Manual | 3 passed |

Final loaded12 cases contain9 actual owned PG/API workflows and3 controlled cases.
Host/loaded repeat the same contracts, not24 unique scenarios. Backend product
code is unchanged; no claim of a newly rerun full backend suite. The previous
786/6 backend full baseline is separate from this turn's actual PG7/consumer evidence.

## Actual and controlled boundaries

Actual entry tests use public Job Browser with an applied Manual route, saved real
records and an unapplied multilingual draft. First Tab shows the link; Enter main
and next Tab main control. Repeated entry preserves hash/history/draft/request count
and exact nineteen-table snapshots. An actual native detail modal rejects attempted
background skip-link focus and contains Shift+Tab; Escape restores the opener.

Actual unsent Manual form retains title, partial Company lookup and optional
location. Scrolling its real expanded form produces positive scrollTop; entry
resets it to0 without confirmation, request, route or history changes. Subsequent
real Sidebar navigation still raises one native discard prompt; refusal retains
the exact fields/route and database snapshot. Entry then works at320px with100%
and200% root text sizing. This measures text enlargement, not browser zoom or the
entire application's enlarged-layout conformance.

Controlled loading test holds the actual lazy Dashboard module, while every API
read returns an explicit503. Main receives focus during Suspense and retains it
after Dashboard settles; next Tab stays in content. At320px with200% text,
forcedColors active and reducedMotion reduce, the focused link has full visible
bounds, clear2px solid outline and receives actual hit-testing. It repeats entry
across all nine Sidebar views with no fragment change. These are shell/error-state
checks, not successful backend workflow claims for those controlled views.

Actual browser checks measure the link's computed foreground/background contrast
at least4.5 and focus outline/background contrast at least3, without rounding.
Default and forced-color presentation pass; root inspected screenshots. These are
scoped link checks, not a full-page contrast or WCAG/screen-reader certification.
Primary [W3C bypass-link guidance](https://www.w3.org/WAI/WCAG22/Techniques/general/G1),
[text contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) and
[non-text contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)
were checked; always-visible links are preferred, focus-visible links are supported.

Original Detail/modal tests preserve current reads, Manual PATCH/Related Back,
Company saved outputs, native background AX exclusion/restoration, pending/error/
explicit retry, multilingual320px reflow and exact snapshots. Original Manual
recovery/unsent flows use actual PostgreSQL/UUID Redis/offline real model/worker:
same payload/key replay, stable receipts/events, refused/accepted native exits,
Back/Forward, current documents, semantic/hybrid and actual CSV all pass. Controlled
archive503 cases perform no real archive/delete/cancel command.

## Rollout and cleanup

Only frontend-ui restarted. App.jsx local/container SHA matches and served original
source map matches; App.css local/container SHA and complete served CSS match.
All eleven other owners retain exact IDs/images/start times; frontend HTTP200.
Untouched one-shot db-bootstrap's existing exited1 state is recorded, not repaired
or presented as healthy. See research/runtime-loaded.json.

Both owned canaries application-health200 and graceful shutdownexit0. Four parsed
owned *_test DBs dropped only with zero connections; shared jobsdb OID16384 retained.
Both Manual cycles have unpublished/pending/lag0 before shutdown; six exact UUID
keys absent afterwards; root Redis deletes0. Owned offline cache copy, two Vite
processes and temporary configs removed. See research/cleanup.json. Application
health endpoints are used; inherited canary image health-port checks are not evidence.

One early controlled test used an incorrect Dashboard heading name and failed1
while8 passed; corrected to actual Command Center before final verification.
Initial HTTP source observation immediately after restart transiently reset;
frontend readiness was polled and the same source/owner check passed afterward.
These early failures are excluded from final passing evidence. No restart occurred
because of that observation failure.

Root reviewed code/spec/evidence. Read-only scout hit cumulative thread limit, so
no independent review claim. Remaining parent audits include broader zoom, focus,
contrast/motion, hierarchy and validated efficiency. Issue113 remains OPEN pending
explicit user manual QA; no push or security work.

Local work3cd898ee, archive345b8ef9 and parent coverage8b961b7b are recorded.
Session97 records validation/limits and ongoing ACTIVE goal. Existing archive
comment6046355438 patched on OPEN issue113; exactly one comment remains.
All selected child ACs are satisfied; broad recommendation coverage remains unfinished.
