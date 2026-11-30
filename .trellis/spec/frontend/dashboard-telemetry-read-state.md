# Dashboard telemetry read state

## Scope

Apply this contract when changing the Dashboard overview, AI overview, Skills
read, refresh controls, or presentation of retained data.

## Read ownership

`Dashboard.jsx` owns three independent section reads:

```text
GET /api/stats/overview
GET /api/ai/overview
GET /api/stats/skills?limit=30
```

`loadSection(key)` owns one `AbortController` per section. A replacement aborts
the previous read; only the current controller may commit loading, success or
failure. A successful section payload and its `lastUpdated` timestamp remain
available while a later read is pending or fails. A late response from an
aborted or superseded request must not replace the current section.

Manual Refresh checks the existing controller map synchronously and starts one
three-section read only when no section is pending. Section Retry checks only its
own key, allowing another idle section to recover independently. Repeated mouse,
Enter/Space or direct activation cannot abort/restart or queue a pending read.
Private replacement, StrictMode and unmount cancellation still use the original
current-controller identity; do not replace that mechanism with a second queue.

## Truthful values

Dashboard and AI console count fields share `utils/metricCount.js`. Only numbers
or nonblank numeric strings representing nonnegative integers are known counts;
absent/null/blank/boolean/array, negative, fractional or nonfinite values are
Unavailable. Do not convert them to zero, clear, or an empty history label.
Stats/AI overview null/array/non-object responses fail their own section read,
retaining its previous successful payload and GET-only recovery. Object fields
can be independently unavailable without turning the whole object into zero:

- `active_runs` (or the compatibility `running_runs`) is zero only when the
  response supplies numeric zero.
- `failed_jobs` is the retained, non-deleted Jobs without an enrichment timestamp
  whose latest run item failed. It is not a lifetime count of attempts.
  Compatibility `failed_items` counts attempts and must be labelled Failed AI
  attempts, never distinct Jobs. Zero requires a supplied numeric zero.
- `last_completed_run: null` means no completed run has been recorded. An absent
  field or an object without an `id` means completion history is unavailable.
- Manual readiness counts keep their existing unavailable versus genuine-zero
  contract and are part of the same successful AI overview snapshot.

The independent AI run telemetry panel must remain rendered when the operational
overview fails. Do not gate active-run, failed-job, or completion-history values
behind the stats overview.

Skills uses the shared `utils/skillStats.js` snapshot predicate in its read owner
and chart. Require an object with an actual array and rows with nonblank stable
code/name and either a nonblank backend bucket string or explicit null. Missing
lists, non-iterable lists and malformed row identity fail only this section and
retain its prior snapshot/time. Never accept them as empty or iterate them before
validation. Explicit null buckets deliberately omit rows from chart grouping;
preferred/dynamic bucket order and original ranked row order stay backend-owned.

Skills counts reuse metricCount; scalar invalidity alone does not discard a
valid ranked list. Coverage/prevalence are supplied rounded integer percentages
in0–100 with a known positive successfully enriched denominator. Do not derive
them from counts. A zero denominator is N/A with no enriched Jobs explanation;
unknown denominator/percentage is Unavailable. Coverage also requires a known
matched count. Unknown row count says Enriched Job count unavailable in visible
values and the action's accessible description, while its supplied stable code
still opens Job Browser.
Known numeric-string zero stays0. An explicit empty array says no ranked Skills
were returned for this view: category filters/limits do not prove global matches
are zero. A nonempty all-null-bucket response says no dashboard groups, keeping
the known global coverage visible without claiming no matched Skills.

## Population and actions

Use Dashboard as the page heading. The compact corpus overview names retained
Jobs, AI-eligible Jobs and recorded enrichment once per decision. Recorded
enrichment shows `eligible_enriched_jobs / ai_eligible_jobs`; this counts a saved
timestamp, not proof that evidence is current. Pending includes first enrichment
and evidence refresh, excluding active reservations. These populations can
overlap, so never derive the eligible denominator by adding enriched and pending
or derive ready Jobs by subtracting pending. An absent eligible field is
Unavailable; an explicit zero denominator is N/A with no AI-eligible Jobs copy.

Pending candidates open the existing AI console for preview, without starting a
run. The failure card offers Open AI Enrichment and explains that the user
chooses a run to inspect its failed Jobs. Do not promise a global failed-Job
filter, inject an unsupported route parameter, or start retry merely by
navigating. Keep active run and last completed run details, all-Manual-Jobs repair
and canonical stable-code Skill drilldown. No fabricated historical trend data.

Skill row counts explicitly label enriched Jobs. Their native action names
`Browse retained Jobs matched to <Skill>` describe the actual destination without
promising the Dashboard count as its total. Browser includes all retained
assignments, including Jobs without recorded enrichment; the visible footnote
explains the result total may differ. A useId-scoped aria-describedby references
both visible row count/prevalence and that explanation. Preserve unknown/zero
values, supplied percentages, stable codes, backend order and section recovery.

A successful current Operational overview with parsed `total_jobs === 0` shows
the named Start a Job collection guide before the snapshot, with Add a Manual
Job and Open Scheduler. Hide that fresh-empty claim during pending/failed reads,
including a retained zero snapshot. Optional AI/Skills availability does not
gate Manual intake, browse, inspect, edit or CSV export. App callbacks use the
existing `navigateToView` guard and route owner; no automatic crawl or AI run.
Scheduler is the visible product name for the internal Task Control workflow.

## Freshness presentation

The Dashboard header has one status entry for each section: Operational overview,
AI run telemetry, and Skills. Each entry distinguishes Loading, Refreshing, Current,
Stale and Unavailable. A retained section says that its last successful data
remains visible and includes its section-local timestamp where available. The
top summary may show the latest section update, but must not describe three
independent timestamps as one atomic dashboard snapshot. A completed failed
refresh names the stale sections separately from unavailable sections; a first
failed read must not be called stale.

Keep each entry's visible name/state/freshness in one persistent named
role=status div with explicit polite/atomic semantics inside its native li.
Reuse sectionStatus/sectionStatusDescription and current sections state; do not
create a second async announcement owner or announce every metric value. Move
the same adaptive inner grid to that div without changing the outer list/card
frame. These three owners report independent start/accepted success/stale/
unavailable while another stream remains pending. Current read guards remain
the sole state authority; obsolete finally must not publish another status.

The Dashboard container must not have a whole-page aria-busy ancestor around
these statuses, pending recovery panels or failure alerts. One slow stream must
not defer another's feedback. Refresh/Retry keep their local busy attributes
and synchronous guards. Keep the global summary visible but live=off without
role=status; it does not duplicate the independent section announcements.
Existing detailed error/pending role and diagnostic/focus ownership stay intact.

Only the section that failed owns its error and retry action. A section retry
issues one GET for that section; it never starts or retries an AI command. Manual
readiness may explain that its values are retained or unavailable, but it must
not duplicate the AI telemetry error and retry controls.

When a retry failure replaces the original control before a later success, keep
the section heading target associated with that retry key. On accepted success,
restore focus only when the exact trigger still owns `document.activeElement`
or the browser has moved focus to `document.body`; another control or route
departure always wins.

Keep a previous section error through its next pending read so its Retry control
stays in the DOM. Its pending panel has role=status, names the refresh and labels
the error Previous failure; a settled failure has role=alert. Clear the previous
error only on an accepted success. This panel owns the pending announcement;
avoid a second identical chart/telemetry loading message. Counts/Skills and their
last-successful timestamps remain visible throughout.

Store each section failure as normalized `{message, requestId}` through
`normalizeRequestError`, preserving supplied header/client IDs. Render its
existing human text and keyed shared RequestDiagnostic in the named panel:
Operational overview read, AI telemetry read, or Skills read. Keep the same name
when pending role=status becomes settled role=alert. Copy makes no API request
and never changes section authority/data/time. The previous ID/Copied feedback
survives a pending retry; a replacement ID resets feedback; only an accepted
success clears its section error. Other errors remain independent. Missing IDs
add no copy action; locally rejected malformed payloads retain their plain message.
SkillChart keeps string `error` compatibility and accepts optional `errorRequestId`
for its own ChartError; Dashboard passes the normalized fields separately.

Refresh and section Retry are native focusable buttons with aria-disabled and
aria-busy, guarded in their handlers, opaque readable pending colors and wait
cursor. Do not use native disabled or remove a focused retry at request start.
Failure retains that same button. An accepted success captures the exact retry
trigger only if it still owns document.activeElement immediately before commit;
after commit, focus the stable section heading only if the trigger was removed,
BODY now owns focus and the heading remains connected. Operational retry uses
the Dashboard heading; AI/Skills use their named h3. Headings have tabIndex=-1.
Deliberate Tab/another control/route departure always wins; no initial autofocus
or late unconditional focus restoration.

## Responsive and accessibility requirements

Use named sections and labelled metric cards. Status and unavailable values must
be readable without color. The status list, telemetry cards, error message and
retry action must fit at 320px and 200% text without horizontal overflow or
hidden content. Reuse existing Dashboard tokens and native buttons; do not add a
new component dependency for this state presentation. Adaptive status and
telemetry columns use rem-based minimums bounded by 100%. Dashboard badges,
Skill rows and controls wrap at whole words where the actual labels fit; narrow
padding and heading size must leave room for the enlarged native text. Check
both inner-main width and text ranges: no overflow alone can still hide words
broken by `overflow-wrap: anywhere`. Button text remains native 14/28px and
controls have at least 44px height.

Skill bucket headers wrap their flex items and use normal word wrapping for the
heading. The returned-Skill count can move to a separate line before a fitting
word such as Infrastructure is split. Preserve native heading typography and
the same section names, row order and count labels at 760/320px with 200% text.

Manual readiness uses the same bounded rem-based adaptive columns as telemetry,
so intermediate widths with enlarged text do not force two narrow cards. At
narrow widths, scoped telemetry/readiness cards remove redundant horizontal
padding/borders while preserving the outer panel spacing and enlarged metric
font. Check later shared card rules cannot override this room for whole words;
all Unavailable values must fit at 320px/200% without reducing their font.
The Skills summary uses that same narrow inner-frame treatment after native
Unavailable split in its nested card. Row count/prevalence phrases wrap within
their full-width action at intermediate and narrow widths; preserve typography.

Status cards use bounded7rem adaptive columns rather than a fixed label/auto
value pair. Enlarged Operational beside Refreshing must stack when needed;
whole-word ranges must cover pending status as well as current/unavailable.

## Verification

Component tests cover missing versus zero values, stats failure with AI data,
retained AI values, section-only retry, timeouts and late responses. The loaded
browser flow uses actual PostgreSQL/API reads with controlled delivery failures
at desktop, intermediate and narrow widths, then confirms explicit retry and
document-width and inner-main bounds, whole-word text ranges, actual public
pending/failure console history, Manual route, stable-code Skill route and Back.
`dashboardPopulationClarity.spec.js` opts into `DASHBOARD_READ_API`, allows only
GET plus the existing Jobs search/facets query POSTs, and blocks command POSTs.
Six viewport/text combinations cover 1366/760/320 at 100%/200% root text. Its
controlled stale-delivery cases fetch the actual API response before injecting
503, retain counts/timestamps and assert that retry rereads AI alone. Both the
development frontend and existing loaded frontend/proxy run the same cases.
Shared read-only full-row digests and original owner identities remain unchanged.
These are root-text checks, not browser-zoom checks.

DashboardReadAnnouncement.test.jsx proves persistent named section states,
partial initial completion, initial unavailable versus retained stale, exact
one-section GET recovery while another remains pending, local native focus/
duplicate guards, old StrictMode success/invalid/failure and unmount/remount.
dashboardReadAnnouncementOwnership.spec.js opts in through
DASHBOARD_ANNOUNCEMENT_API against an exact-owned populated Dashboard fixture.
Six layouts on dev/build inspect69DOM and actual Chromium AX records per flow,
stable per-mount status node identity, no busy ancestors, independent failures/
recovery, stale data/time, native retry/heading focus and late unmounted failure.
Scroll and capture each narrow status card separately: an element screenshot
can be clipped by main's scroll viewport even when the header's whole bounds
are taller. Preserve original request-diagnostic and recovery-focus consumers,
whole-word layout/44px controls,44-table parity and exact-owned cleanup. DOM/AX
proves structure; actual screen-reader listening/other engines/device zoom and
complete human/production acceptance remain separate evidence requirements.

`dashboardFirstUse.spec.js` opts into a fresh owned `DASHBOARD_FIRST_USE_API` and
separate read-only `DASHBOARD_READ_API`. It verifies six sizes plus narrow system
colors, keyboard entry and actual Manual dirty-draft refusal/acceptance. A final
owned PostgreSQL flow creates one Manual Job, browses/inspects/edits it, exports
its current facts and verifies the guide disappears. It proves zero AI runs,
extractor inputs and enrichment publications despite unavailable AI telemetry.
Public missing/structural-invalid delivery cases retain real responses before
injecting the failure. The separate Scheduler entry uses the owned empty overview
and actual public Source reads; it does not prove an empty-installation crawl.
Wait for relay callbacks to settle during teardown; do not hide closing errors.

`dashboardRecoveryFocus.spec.js` uses actual public GET responses with controlled
pending/503 delivery. Seven layouts (six normal plus320200 system colors) test
global three-stream partial settlement and all three section retry failure/
success loops, native mouse/Enter/Space/direct repeats, independent retry and
deliberate later focus. Capture initial request counts after reads settle:
main.jsx StrictMode can issue two mount reads; each explicit Refresh adds one per
stream and Retry one for its own stream, with zero duplicate increments. Check
native focus, heading handoff, words/width14/28px min44 and no command traffic.

Dashboard queue/origin contracts use an exact guarded
`*_test` PostgreSQL database; teardown confirms zero connections before drop.

`dashboardSkillReadTruth.spec.js` opts into read-only DASHBOARD_READ_API. Seven
layouts exercise missing metrics, actual canonical code/query/Back, invalid
initial list, held GET-only retry, malformed refresh row identity with retained
rows/time and successful focus handoff. Three narrow cases distinguish the real
category-filtered empty positive-match projection from controlled zero-denominator
and all-null-bucket delivery. Actual API responses precede altered delivery; no
business/AI commands or database writes. Run the same cases on development and
loaded frontend, preserve shared full-row/runtime parity and remove owned config/
output resources. Whole-word metrics and14/28px/min44 controls remain required.

Do not claim external provider, AI execution, whole-product WCAG, assistive
technology, or browser-zoom coverage from these checks.

`DashboardDiagnostics.test.jsx` covers all three initial/stale streams, pending
previous diagnostics, replacement copy state, independent GET recovery, no-ID
shape errors and obsolete unmounted failures. Retain the existing controller/
focus suite. `dashboardRequestDiagnostics.spec.js` uses an owned actual PostgreSQL
API with a populated governed Skill.24 initial/stale cases on dev/build six
layouts fetch real successful GETs before503 delivery, copy by keyboard/pointer
without extra requests, hold each retry while keeping previous feedback, recover
each stream alone and preserve old counts/Skill/time. Verify44-table full-row
parity, GET-only requests, root text/44px geometry, reload and owned resource cleanup.
