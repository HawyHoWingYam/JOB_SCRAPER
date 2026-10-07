# Keep retained AI filter selections visible

## Goal and evidence

Operators can see and individually remove every selected Origin or Source
classification condition, including stored values absent from current pending
choices. Missing pending metadata alone must never silently change run scope.

AIEnrichmentPage hydrates arbitrary string selections (169-199), generates visible
options only from the current hierarchy (403-427), and sends retained values to
preview/create (500-512,730-744). SearchableMultiSelect renders options only
(211-246). Current choices describe eligible pending unreserved Jobs, not a static
catalogue (EnrichmentRunService:208-279,366-412). Absence can mean completed or
reserved work. Job Browser already exposes missing selected IDs as removable chips
(FilterSelectorCard:45-60,88-104). Unknown Origin requests properly receive422.

## Requirements and acceptance

- [x] Every selected array condition has a persistent visible label and individual
  remove action, regardless of search text, metadata success/empty/error/loading,
  remount/reload, or Manual-only classification control hiding.
- [x] Metadata availability changes never prune or rewrite selected scope. Display
  existing qualified labels when available and exact raw IDs otherwise. Mark a
  missing choice only after a successful metadata load; don't claim it is invalid
  or unsupported merely because it has no current pending choice.
- [x] Removing a summary selection removes that exact value only, preserves other
  values/dates/limit, clears transient all-pending acknowledgement and invalidates
  the old preview through existing request identity. Removing the final condition
  requires a fresh acknowledgement before any all-pending preview/create.
- [x] Supported-but-absent and unknown Origins, mixed current/missing conditions,
  both classification levels, Manual-only stale conditions, metadata failure/retry,
  searching, persistence, preview errors and current labels have behavior coverage.
- [x] Real browser/API/PostgreSQL/Redis/worker flow proves persisted conditions
  constrain preview until explicitly removed, exact Source-only run creation,
  successful publication, reload with absent pending Origin and no scope widening.
- [x] Full checks, independent reviews, spec update, local frontend rollout,
  desktop/narrow verification, owned cleanup and local commits/archive/journal.

## Boundaries and authorization

Standing user authority explicitly delegates product choices, task creation,
planning, test seams, implementation and local commits without further questions.
Seams: actual AIEnrichmentPage behavior/storage and HTTP payloads; browser plus
real guarded owned *_test PG, UUID Redis and workers. Only external extraction is
controlled. No shared jobsdb reset/drop, paid AI, crawl, schema or security change.
Current selector cascade behavior and backend validation remain authoritative.
AI-ranked null-score presentation is independently confirmed and a later task.
