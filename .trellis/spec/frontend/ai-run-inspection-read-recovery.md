# AI Run Inspection Read Recovery

## Scope and public reads

Apply to `AIEnrichmentHistory` and the AI console responsive presentation.
Latest history uses `GET /api/ai/runs?limit=20`; selection uses exact run GET and
`/items?status=<outcome>` (no query for All outcomes). API membership, status,
run scheduling and command routes remain authoritative and unchanged.

## Ownership and availability

- Run read state carries run ID; item read state carries run ID and outcome.
  Render data/errors only for the exact selected scope. A changed scope cannot
  display old rows or enable old run actions while the new read is pending.
- Same-scope pending/failed reads retain their successful data and current item
  page. Show named pending feedback and explicit previous-data/stale failure
  wording. Initial unavailable differs from a successfully empty array.
- Missing history/items arrays are unavailable responses, not successful zero.
  Selected run responses require the matching ID and a status string before
  being accepted as details. Normal valid zero outcomes still render empty.
- Each effect owns a caller AbortController. Replacement/unmount aborts; late
  success/error/loading settlement cannot alter newer scope. Shared JSON client
  deadlines include body consumption; do not add automatic command retry.
- Pending/failed run details retain readable values, but their Retry/Stop actions
  are disabled until details are successfully read. Explain the prerequisite.
  An item-only failure does not invalidate successfully read run details.

## Recovery, pagination and polling

- Refresh history retains its existing all-read refresh. Retry run items issues
  only the selected item GET. Retry run details rereads selected run/items,
  without fetching history or replaying Retry/Stop commands.
- API still returns the whole requested outcome. Render at most50 per client
  page. A successful shrink clamps to the latest last valid page; successful
  zero settles on page1. Run/outcome changes reset page1.
- Selected live reads use a5-second timeout scheduled after all current reads
  settle. Never replace a slow bounded read at every fixed interval tick.
  Pause hidden; resume scheduling when visible. Cleanup cancels pending timers
  and requests; waiting/pending/running/stopping remain live statuses.

## Responsive and keyboard presentation

- Keep the native labeled Item outcome select, with wrapping, zero minimum,
  bounded maximum width and project rem-based text size. Root text enlargement
  must enlarge its value as well as its label.
- AI console panels/tracks allow zero minimum width. Bound panel/fieldset/metric
  padding by viewport at narrow layouts; allow long titles/legends to wrap.
  Narrow metric values can sit below their labels without changing counts.
- Do not hide overflow or reduce enlarged text to satisfy width assertions.
  Keep monitor-first ordering, exactly two monitor slots, explicit filters and
  existing source-qualified selections. New page class scopes title wrapping.
- Selected heading focus, native control focus/typeahead, Enter read retry and
  Close/history/reload navigation retain exact run identity and route.

## Verification and limits

`AIEnrichmentHistory.test.jsx` covers retained pending/error, unavailable arrays,
isolated recovery, shrink/zero, outcome/run cancellation and late settlements,
stale Retry/Stop authority, exact callbacks and slow/hidden polling. The original
console component suite remains a regression consumer.

`aiRunInspectionReadRecovery.spec.js` uses actual persisted terminal run/items
from the public API at1366/760/320px and100%/200% root text. Selected delivery503,
shrink and zero responses are controlled and do not mutate saved membership.
It verifies50 rows/page, failure retention, item-only GET counts, keyboard retry,
native typeahead, exact text sizes, widths, Close/reopen and reload. Original
`scheduler/aiWorkflow.spec.js` covers controlled preview/create/Stop/retry/routes.

Root text resizing and Chromium evidence do not establish blanket browser-zoom,
WCAG/assistive-technology or external provider-outage conformity. Database
contracts use guarded owned `_test` DBs; public browser flows are GET-only.

These corpus-dependent browser cases opt in through
`AI_RUN_INSPECTION_READ_API_URL`; the chosen API must contain a terminal run with
more than50 failed items and match the frontend API target. Ordinary isolated
fixture runs skip these live-read cases when the variable is absent. Actual
verification sets it explicitly; skips are not passing flow evidence.
