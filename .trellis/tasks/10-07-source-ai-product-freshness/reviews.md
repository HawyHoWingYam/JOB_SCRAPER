# Independent review

Baseline `71eb335c`; both scouts reviewed the final tracked diff and current task
materials read-only. Root froze workspace changes while scouts ran and owns all
implementation and final tests.

## Standards

`/root/source_freshness_standards_review`: completed; no actionable findings.
Verified shared Python/SQL field inventory, canonical JSON/hash, one-to-one joins,
SQL comparison before counts/limits, active reservations, coherent Detail reads,
no read mutations/provider calls, unchanged schema and real guarded PostgreSQL
coverage. Noted complete-input hashing is the expected per-row correctness cost;
root measures the actual deployed public reads separately.

## Spec

`/root/source_freshness_spec_review`: completed; no actionable findings or material
acceptance gaps. Verified retained Source current/stale/replacement lifecycle,
missing/historical marker and missing-evidence boundaries, neutral Source/Manual
copy, preloaded ORM refresh, explicit filtered run authority, no automatic work,
all three Sources and real worker/browser lifecycle. Scouts did not rerun tests.

## Runtime ownership

`/root/source_freshness_runtime_owners`: completed, read-only import/config review.
Affected owners: source-mounted backend-api/frontend-ui, baked enrichment-worker
and recommendation-api. The latter imports RelatedJobsService and the shared
fingerprint module. Rebuild/recreate these two with `--no-deps`; restart mounted
services. Embedding-worker/retrieval-api do not import the changed modules and
retain their existing model cache and processes. Avoid db-bootstrap dependencies.
