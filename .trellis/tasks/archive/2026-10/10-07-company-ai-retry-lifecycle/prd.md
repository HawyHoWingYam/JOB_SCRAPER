# Truthful Company AI retry lifecycle

## Goal

Retry failed Company-description work only when its current runtime can execute
its saved intent, and show the retry's own results rather than the prior run's
failures. Preserve saved Company descriptions until successful replacement.

## Background and evidence

Baseline `c303313c`, clean worktree, no active task before this exploration.
Read-only scouts found two connected product defects in the existing retry flow:

- Retry creates/commits/schedules without the readiness and current Web Search
  checks used by new run creation (`backend/app/api/companies.py:181-246`). Retry
  retains the source run's Web Search flag (`company_enrichment_run_service.py:460-479`).
  Current capability may have become unavailable since the original run.
- A returned new retry ID replaces the current run but retains the old company's
  failed item map until its asynchronous item read completes
  (`frontend/src/components/companies/useCompanyEnrichmentRun.js:195-203,291-320,548-567`).
  Cards prioritize those failed items, falsely attributing the old result to retry.

The Company-run contract already requires current capability for search-enabled
new work and preserves original mode/limit/failed identities/search intent on
retry. These are operation readiness and result ownership changes, not security.

## Requirements

1. Before accepting a newly created retry, check current Company runtime readiness
   and, when the source run requested Web Search, current fingerprint capability.
   Reject unavailable execution with actionable HTTP 409 before persistence or
   scheduling. Preserve source run/items and Company description/timestamp.
2. Preserve original retry mode, requested limit, Web Search intent and failed
   Company cohort. Ordinary retry remains available without a search probe;
   an existing active run remains the existing operation authority.
3. Surface the backend rejection reason in Companies UI, keep the failed run
   reviewable, release the action state and permit a later explicit retry.
4. Bind displayed item outcomes to their current run. Changing run ID immediately
   discards old outcomes; late old item/run responses cannot replace retry state.
   Same-ID refresh retains valid outcomes and normal terminal reconciliation.
5. Verify rejection, recovery and successful replacement through real PostgreSQL
   public HTTP, component deferred reads and the existing actual API/browser
   canary. No provider calls or shared runtime-setting mutations.

## Acceptance

- [x] A real PG HTTP regression fails on unavailable search retry, then passes
  with 409, unchanged source run/items and no scheduled extraction/new run.
- [x] Current runtime readiness, stale/missing/failed capability, ordinary retry,
  accepted search intent/cohort and existing active-run semantics are covered.
- [x] UI regressions prove run-ID outcome isolation and actionable rejected retry
  with slow/new/late-old item reads; successful retry reaches current saved output.
- [x] Full backend/frontend gates, actual database/API/browser lifecycle at desktop
  and narrow widths, independent reviews, runtime hash/health checks and owned
  resource cleanup pass.
- [x] Persist final contracts, local commits, current-task archive and session;
  broad autonomous goal remains active.

## Authority and scope

Standing user authorization covers planning, root decisions, selected public test
seams, implementation, reversible isolated resources, rollout and local commits.
Root owns all edits/final validation; scouts are read-only. No security/schema
changes, paid provider calls, crawl, shared jobsdb reset/drop, or unrelated task edits.
Job Browser collection-shrink recovery is a separately verified next candidate;
Company Job count/navigation absence is not a confirmed defect in the current
product contract and is not added to this retry task.
