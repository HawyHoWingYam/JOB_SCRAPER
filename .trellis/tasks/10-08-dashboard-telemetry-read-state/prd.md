# Dashboard telemetry availability and refresh scope

## Goal

Make independent Dashboard reads understandable: unavailable run telemetry must
not report zero activity or empty history; available AI signals remain usable
when corpus stats fail. Make retained/refreshing data and failed sources explicit.
Standing autonomous authorization covers task creation, decisions, implementation
and local verification/commits without routine approval questions. Source1.1/1.3/
4.1/5.4 applies; security excluded and the broad goal remains active.

## Confirmed background

At loaded2b238ce6, actual AI overview200 was followed by controlled delivery503.
Operational stats and Skills loaded; AI run metadata displayed Active runs0 and
No completed run yet, even though the browser had no AI overview. Top summary
said only Refresh completed with stale sections. Evidence research/baseline.json.
Dashboard.jsx:143–145 defaults missing active runs to0;303–306 collapses missing
history into none;231–374 gates AI indicators behind stats. LoadSection:47–90
already retains independent data and excludes superseded responses: preserve it.
Existing Manual readiness already distinguishes unavailable/zero and has local
GET recovery. Dashboard.test.jsx:184–233 covers that contract but not run metrics.
AI route backend/app/api/ai.py:482–506 always returns active_runs and an explicit
last_completed_run null when no completed history exists. Stats/AI use different
reads/populations; no endpoint/schema redesign is required.

## Requirements and acceptance

- R1: Initial pending/failure and missing/null numeric AI fields show unavailable,
  never0/clear. Only actual numeric0 supports0/no failed Jobs; only explicit
  last_completed_run:null supports no completed history. Missing history/id is
  unavailable. Existing running_runs compatibility remains supported.
- R2: Present AI active/history/failure signals in one named independent section,
  accessible even when stats overview fails. Keep Manual readiness independent;
  preserve actual pending eligibility wording, real denominators and Skill order.
  Explain failed Jobs as actual AI telemetry, no fabricated time period or queue.
- R3: One current section snapshot owns AI run and Manual values. Failed refresh
  preserves counts/history/timestamp and labels them stale; a pending reread
  identifies retained data. Explicit Retry AI telemetry issues only one AI GET,
  updates all AI consumers together, and does not mutate or replay a run.
- R4: Top refresh feedback names refreshing, stale and initially unavailable
  sources simultaneously, including partial concurrent outcomes. A latest section
  update timestamp must not claim a single whole-dashboard snapshot. Preserve
  section-local successful timestamps and retry actions.
- R5: Current abort/deadline/unmount/StrictMode ownership stays intact; late success
  or failure cannot overwrite current data/loading/read status. Existing Manual
  repair and governed Skill navigation remain usable and read-only.
- R6: Verify initial/zero/missing/nonzero/stale/retry/concurrent cases, actual API/
  PostgreSQL reads, real navigation/return and narrow enlarged/forced presentation.
  Run applicable frontend quality gates, source/health/runtime/data preservation
  checks; remove owned test resources and retain unrelated tasks/shared jobsdb.

## Scope boundaries

No security, AI execution/schema/query/cache change, provider call, invented
history/trends or broad dashboard redesign. Saved enrichment and current pending
freshness may overlap; broader coverage/metric wording needs a separate contract
review, not an inferred API defect. Selected work does not complete the program.
