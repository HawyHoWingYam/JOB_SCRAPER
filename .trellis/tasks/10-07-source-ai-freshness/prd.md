# Source AI publication and snapshot freshness

## Goal

Fence collected AI output with complete Job input facts and serve only current saved related snapshots, with PostgreSQL/Redis/browser retry verification.

## Confirmed facts

Only Manual AI currently refreshes facts, releases its read lock before provider
await and reinspects before publishing. Collected Source repairs can commit a new
title/Description while extraction is pending, after which old outputs overwrite
summary, experience, Skills and related snapshot. Source attribute hashes exclude
title/Description; collected snapshot reads bypass every freshness check.

## Acceptance criteria

- [x] Capture current Source facts/evidence under a short Job lock, including
  preloaded Job/evidence objects. Release before the provider request.
- [x] A separate Source input fingerprint includes the full untruncated title/
  Description, Source identity, role-relevant classification facts and Source
  attribute evidence hash. Attribute projection hashes retain their own meaning.
- [x] Before any publication, re-lock/reload and compare origin/input fingerprint;
  changed/deleted/missing evidence discards every response output with stable
  `job_evidence_changed`, retaining prior intelligence and newer Source facts.
- [x] Hold the final Job lock through the single atomic output commit. Same facts
  permit publication; unrelated metadata changes do not invalidate prompt facts.
- [x] Source snapshot/Skill provenance records the captured AI input fingerprint.
  Manual evidence hash, operator authority, freshness and events remain compatible.
- [x] Saved related snapshots require current input evidence. Historical Source
  snapshots with only attribute hashes are unverifiable and use deterministic
  similarity; reads do not call AI or schedule automatic regeneration.
- [x] Real PostgreSQL/Redis proves repair/upsert races, preserved complete outputs,
  stale preloaded facts/evidence, publication locks, run failure and current retry.
- [x] Browser tests exercise the actual worker/API with controlled extraction and
  real persistence, then show current Summary, Skills and AI-ranked related Jobs.
- [x] Required full checks and independent Standards/Spec review pass, affected
  services run current code, task artifacts and journal preserve the evidence.

## Scope and authority

The user's standing authorization covers implementation, choosing test seams,
task creation and local commits without repeated questions. No security change,
shared database reset, schema migration, paid provider call, Source recrawl, or
automatic resetting/queuing of historical successful Jobs. Existing Source blank
Description eligibility is outside this concurrency/freshness correction.

## Test seams

JobEnrichmentEvidence / AIEnrichmentService; production JobsDB repair and source
upsert; RelatedJobsService/public similar endpoint; ordinary run Start, monitoring,
failed-only Retry and actual enrichment worker. Dedicated `_test` databases and
UUID-prefixed Redis streams. External extraction is the controlled dependency.
