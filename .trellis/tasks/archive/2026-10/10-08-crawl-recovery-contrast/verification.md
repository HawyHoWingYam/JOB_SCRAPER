# Verification — readable Crawl recovery actions

Root verified this CSS delivery against the accepted851-line recommendation
revision, SHA f1e00c8427d157c0be7220dc185df352bc260175a2bf5a0f621222cbf6b14b20,
sections7.3/11/15.3. The broad goal/program remain unfinished; security excluded.

## Outcome and causal evidence

Both enabled primary recovery button families used white14px600 text on blue
rgb(106,165,255),2.488479623:1 at default and focus. Root recorded loaded computed
colors in research/baseline.json before the product change. Original formal seven
browser cases failed causally: six normal-text contrast failures and one forced-
color enlarged narrow label clipping. Invalid percent-URL/fixture naming/readiness
harness failures are not counted as causal product evidence.

The CSS now uses the existing dark background token as foreground and explicitly
paints enabled hover with primary-hover. Default/focus measure7.586794291:1 and
hover9.332672885:1. A foreground-only fix would have lost readable hover to the
global dark button:hover rule. Shared color helpers composite alpha over adjacent
opaque surfaces; unsupported painting is explicit, not silently approximated.

Final screenshot review found that text containment alone still allowed Command,
Again and Resume/Browser to break inside words at320px200%. The added whole-word
Range check failed on Command and Again before the final padding correction.
Viewport-bounded detail/recovery padding below600px keeps known words intact;
icons and native enlarged text remain visible. Root inspected final focused
Resume and Continue at100%/200% plus forced-color Copy at200%. Screenshots in
research are final renders; no overwritten pre-change PNG is used as proof.

## Complete browser flows

Final loaded frontend3000 after the final CSS restart: **24 passed**.

| Scope | Cases | Evidence |
| --- | --- | --- |
| Actual public Crawl API/PostgreSQL reads | 2 |1366/760: saved ID/source/immutable authority, audit GET, return and Refresh |
| Actual owned keyboard API/PostgreSQL fixture | 2 |1366/760 plus320 text: skip entry, route/history/request and nineteen-table snapshot stability, native modal focus and dirty Manual refusal |
| Controlled new recovery/continuation | 7 |1366/760/320 at100%/200%; forced colors320200; exact helper/resume/review/dispatch commands |
| Original controlled Scheduler consumers | 5 | Edit/correction/save, one-off review, exact task handoff, Source return and narrow keyboard |
| Original controlled Crawl consumers | 7 | Task/audit/retry/cancellation acknowledgement, capability recovery, helper polling and continuation |
| Original controlled keyboard shell | 1 | Real lazy module loading, unavailable page reads, all-nine-view main entry and forced colors |

Recovery covers offline→online→open→connected→explicit same-task reuse resume,
visible503 failure→explicit202 retry→pending duplicate lock. Helper health alone
issues no open/resume; Open carries the exact Task ID and resume carries exactly
strategy=reuse_open_browser. Clipboard is controlled in the page; host clipboard,
terminal/helper/browser/profile/source commands are not executed by this evidence.

Completed-partial continuation writes the exact source-qualified capped IDs into
a versioned draft, navigates to review, waits for the controlled plan, emits no
early dispatch, then dispatches once after explicit Confirm and start and shows
the exact accepted-task link. This proves the rendered workflow/command ownership;
the controlled dispatch is not an actual persisted Crawl or external-source run.

Computed label4.5:1/focus-adjacent3:1 targets, real Tab focus, full outline clearance,
text Range containment/whole words, viewport bounds and hit testing pass for the
named enabled controls. Disabled pending actions use applicable inactive-control
exceptions. Forced colors measure black/white21:1; actual rgba outline is composited.
Simple gradient stop-combination checks are scoped to these dark panels, not a
general contrast scanner. Text-size changes are not browser zoom or blanket
WCAG/screen-reader/whole-page responsive conformance.

## Actual shared reads and harness correction

The actual persisted-task tests assert loopback API8000; the loaded container's
VITE_PROXY_TARGET is http://backend-api:8000. Every browser API request is asserted
GET and Crawl-scoped, then continued through that existing proxy. Direct public
GETs independently select the saved normalized Task. Shared tasks need no mutation
to demonstrate details/audit/return/refresh; none currently matches the new manual/
partial fixture state, so their action cases remain explicitly controlled.

An initial fetch/fulfill relay failed with Route is already handled! despite an
ERR_ABORTED-only guard. That guard did not diagnose the lifecycle conflict and was
removed. Continuing the original GET preserves browser/React cancellation without
extra relay reads. The failed relay runs are excluded from successful product
verification; the corrected actual two cases and final combined24 pass.

Explicit REPEATABLE READ, SET TRANSACTION READ ONLY snapshots cover eight shared
Crawl/plan/outbox tables. Every count and sorted row digest is exactly unchanged
before/after all browser flows:4 tasks,1402 events,4 executions,0 crawl_runs,
4 plans,1312 targets,1312 target rows,22793 outbox rows. See shared-before/after.json.
This scope is not a whole-database no-write assertion for unrelated tables.

## Quality and root review

After final narrow CSS: full frontend **436 tests /45 files pass**, ESLint and
production build pass. Relevant existing test_crawl_control_api.py and
 test_crawl_job_runtime.py: **25 pass**, in-process HTTP/SQLite scope. Product
backend/API/schema code is unchanged; no new full backend, PostgreSQL contract,
external provider/model/source crawl or separate TypeScript-check claim.

Root reviewed all exact changed CSS/test files, normalized capability/command
owners, fixture reuse, task/spec contexts, source revision and whitespace. Shared
sRGB math replaces duplicate keyboard calculations without weakening thresholds;
alpha is now accounted for. Trellis context paths exist and placeholders are gone.
An attempted read-only scout was rejected by the cumulative thread limit; no
independent-review claim. Source recommendations remain ignored/unmodified.

## Runtime and scoped cleanup

Only frontend restarted (initial rollout, then final narrow correction). Final
local/container/served CrawlTasksPage.css match SHA
aa70f9af7b622c2adf486771bcfbd7b83370e07de1194abe4b6fa49f68f169c4.
Other11 Compose owners retain exact ID/image/StartedAt. FrontendHTTP200 and all
running health-checked owners are healthy. Existing db-bootstrap exited1 remains
untouched and is separately recorded, not a newly successful bootstrap.

The owned keyboard evidence canary exits0 and is removed. Exactly
contrast_main_contract_test and contrast_main_browser_test are dropped after
both show0 connections; suffix guards precede first connection/DDL. The contract
DB was created but unused; no PostgreSQL-contract test is claimed for it. Shared
jobsdb OID16384 retained. One temporary Playwright config removed; no owned Vite
listeners/model-cache copies/Redis writes or deletions. No unrelated containers,
DBs/tasks or wildcard keys are touched. See cleanup.json/runtime-loaded.json.

## Tracking

Workbf481f67, archive09d2adc8 and parentc999f76b are locally committed. The parent
records the seventeenth local delivery/sixteenth completed linked child. Issue116 stays OPEN
for explicit manual QA; exactly one completion evidence comment is updated under
[trellis-finish-work](../../../../../.agents/skills/trellis-finish-work/SKILL.md).
Existing comment6047741401 was updated, with no duplicate or issue closure.
Session100 records exact scope and remaining focus/reflow/hierarchy/efficiency
audits. Ten unrelated tasks preserved; no push or broad-goal completion.
