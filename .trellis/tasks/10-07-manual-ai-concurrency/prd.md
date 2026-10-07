# Fence AI enrichment against concurrent manual edits

## Goal

Prevent an AI response based on superseded Manual Job facts from overwriting a
committed operator edit or publishing new intelligence for the old evidence.

## Requirements

- Capture coherent Manual facts, evidence hash, and operator authority before
  calling the provider, including when the caller already loaded an old Job.
- Allow operator edits to commit while the provider request is in flight.
- Recheck current evidence under the same Job row lock used by Manual intake
  before changing summary, experience, Skills, snapshots, or freshness.
- Discard a superseded response atomically with stable `job_evidence_changed`
  failure reporting. Existing run monitoring and Retry Failed must handle it.
- Preserve the normal success path and identical-facts edits; only actual
  evidence changes invalidate a response. Keep existing intelligence intact
  when discarding a response.
- Use real PostgreSQL and HTTP routes with a deterministic deferred provider;
  verify browser editing, failed run monitoring, and successful retry end to end.
- No schema change, shared database reset, paid AI request, or security change.

## Acceptance Criteria

- [x] Regression fails before implementation for concurrent experience edits
      and publication of stale Skills/summary.
- [x] Stale preloaded ORM state cannot produce a mixed facts/evidence prompt.
- [x] Concurrent edits complete before provider release, and stale response
      changes none of the prior intelligence or operator facts.
- [x] Clearing Description discards the response; identical facts stay eligible.
- [x] Failed item has `job_evidence_changed`, no success event; Retry Failed
      reads current facts and atomically publishes all intelligence.
- [x] PostgreSQL/API/Redis and isolated browser flow pass; relevant full checks
      and independent Standards/Spec reviews pass.

## Notes

- Baseline: `72dbff1f`. Exploration also confirmed an export deadline gap, kept
  for the next task. Company deletion visibility remains unconfirmed because
  there is no current runtime soft-delete entry point.
- The user's autonomous exploration goal remains active after this task.
