# Collected Job description search lifecycle

## Goal

Keep Job Browser ranked search and CSV export consistent with current collected
Job descriptions after ordinary ingest, standalone collection, and detail repair.
The user authorized autonomous implementation, task creation, testing, and local
commits; implementation and test seams are chosen from repository evidence.

## Confirmed problem

`JobRepository.upsert_source_job` is shared by ingest, both standalone collectors,
and OfferToday direct publication/repair. Only normal ingest independently emits
`job.ingested`. `JobsDBDetailRepairService.apply_parsed_detail` directly changes
descriptions and emits only a Source Job Attribute event, which embedding workers
ignore. These paths can leave an old vector indefinitely, or a new Job unindexed.

## Acceptance criteria

- [x] Every nonblank collected description creation/change invalidates its prior
  vector and enqueues durable reconstruction in the same transaction as Job facts.
- [x] Blank descriptions remove obsolete vectors without scheduling pointless
  model work; pending old messages always read current facts and cannot resurrect it.
- [x] Exact replay, HTML-only equivalent descriptions, and non-description changes
  retain valid vectors and do not enqueue redundant description reconstruction.
- [x] Source writes serialize with an in-flight embedding worker using the Job lock
  before reading previous facts; stale identity-map objects cannot defeat comparison.
- [x] Rollback preserves previous Job facts/vector and publishes no new event.
- [x] JobsDB repair participates while retaining atomic Source attribute projection.
- [x] Normal ingest metadata/events and Manual intake lifecycle remain compatible.
- [x] Legacy generic Job updates reject before database access so no public generic
  repository writer can bypass the supported projection transactions.
- [x] Real PostgreSQL + Redis tests prove worker rebuild, retries, rollback and locks.
- [x] Isolated real-model browser tests prove updated detail, ranked search and CSV;
  clearing a description removes it from semantic results and export.
- [x] Backend/frontend quality gates and independent Standards/Spec reviews pass.

## Scope

No schema change, shared database reset, paid external API, Source recrawl, security
change, or mass historical vector rebuild. Source AI publication freshness and
Manual mutation retry across remount are confirmed separate follow-up candidates.

## Test seams

Collected repository upsert, JobsDB parsed-detail repair, real ingest/OfferToday
publication, durable outbox publication, embedding worker consumption, public
search/detail/export routes, and Job Browser through Playwright. Test-owned `_test`
databases and UUID-prefixed Redis streams only.
