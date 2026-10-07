# Truthful Source AI intelligence freshness

## Goal

When retained Source Job facts change after successful enrichment, product reads
and Job Detail must accurately communicate that retained AI intelligence belongs
to earlier input. Preserve prior outputs and avoid automatic provider work.

## Confirmed background

Baseline `71eb335c`, clean worktree. The previous actual worker/model browser
changed Description from Python to Kubernetes after successful enrichment.
Related Jobs correctly treated the saved input snapshot as stale and returned
similarity, while public Job Detail returned retained Python Summary/Skills and
`job_intelligence_freshness: current`. Exact observation is retained in
`../archive/2026-10/10-07-related-jobs-score-presentation/research/post-repair-detail-observation.json`.
CONTEXT.md defines stale intelligence as retained output whose supporting facts
have changed. Revalidate the current code, storage authority and affected reads.

## Requirements and acceptance

- [x] A real PostgreSQL public HTTP regression fails for the observed changed
  Source input and proves retained Summary/Skills are accurately marked stale.
- [x] Stale Source jobs re-enter the existing explicitly filtered AI run selection
  without clearing old outputs/timestamp; verified current successes remain absent.
- [x] Unchanged inputs remain current; successful replacement restores current.
  Existing Manual freshness behavior and Source-owned evidence remain correct.
- [x] Job Detail communicates stale retained intelligence without hiding it,
  inventing status, or performing enrichment as a side effect of reads.
- [x] Verify all affected product read consumers and real API/database/worker/UI
  lifecycle, independent Standards/Spec reviews, rollout and owned cleanup.
- [x] Persist the final contract, local work commit, task archive and session.

## Boundaries and authority

Standing user authority covers root decisions, planning, test seams,
implementation, owned isolated test resources and local commits without further
questions. Scouts only locate/search/review; root owns changes and final checks.
No security changes, paid AI, crawl, shared jobsdb reset/drop or historical task
edits. Avoid a schema change unless current evidence proves it necessary.

## Confirmed diagnosis and expanded acceptance

The public Detail regression failed twice at current vs stale (1.40s/1.17s),
then passed after complete saved/current fingerprint comparison (1.42s).
job_detail_read_service.py previously checked only Manual evidence and trusted
Source success time; ai_enrichment_service.py122-175 already saves a complete
Source input marker atomically even with empty Related Jobs selections.

A second public HTTP regression proved the previous pending preview excluded a
successfully enriched stale Source: the old predicate only re-admitted changed
Manual evidence. No public single-job refresh route exists. The final change
includes this selection gap in the same freshness lifecycle and uses the existing
explicit filtered run as the refresh authority.

Compare complete Source fingerprints inside the PostgreSQL candidate query before
count/limit/options/run freezing. Reuse one field contract for Python publication
and SQL selection; verify Unicode, quotes/control characters, empty fields and
full Description. Prefer built-in PostgreSQL SHA-256 over schema/extensions or
Python post-filtering of a limited selection. No new SQLite emulation for this
PostgreSQL behavior; move affected existing selection tests to guarded real PG
where necessary. Explicit runs remain the operation authority and reads enqueue
no work.

Final behavior and complete verification are recorded in `verification.md`,
`reviews.md`, `canary-verification.json`, `runtime-verification.json` and
`cleanup-verification.json`. Both independent reviews found no actionable issue.
