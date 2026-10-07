# Include eligible Jobs in AI Origin filter choices

## Goal and confirmed cause

An operator can explicitly select pending eligible Jobs by Origin even when their
Source provides no classification path. Current get_pending_filter_options
(enrichment_run_service.py:366-412) starts with paths/nodes inner joins and omits
these Jobs, while _query_pending_candidates (:208) and evidence inspect support a
valid empty Source projection. API ai.py:515-525 and UI AIEnrichmentPage.jsx:403-428
already accept source-only options. Source AI canary evidence reproduces the shape.

## Acceptance criteria

- [x] Options include every supported Origin represented in the same pending
  eligible, nondeleted and nonreserved corpus as preview, including Jobs with no
  paths or paths with no nodes. Ineligible/ready/deleted/reserved-only populations
  do not create options; terminal reservations do not hide pending work.
- [x] Classification paths/choices come only from retained Source evidence; no
  fabricated path or legacy scalar promotion. Multi-path Source identities and
  Manual Entry's empty taxonomy remain compatible.
- [x] Source-only selection retains exact source_sites and can preview/create a
  bounded filtered run without all-pending acknowledgement. Classification-specific
  selection still excludes pathless Source Jobs.
- [x] Real PostgreSQL public HTTP regressions cover all three Sources and Manual,
  omission, mixed hierarchies, eligibility/reservations and unsupported request.
- [x] Frontend regression and real API/PostgreSQL/Redis/worker browser flow prove
  explicit Origin selection, scoped preview/create, actual successful enrichment,
  current Job Detail and complete no-path semantics.
- [x] Full relevant checks, independent reviews, spec update, local rollout, owned
  test-resource cleanup, commits/archive/journal retain evidence.

## Authority, test seams and boundaries

Standing autonomous authorization includes planning/design, implementation, tests
and local commits without repeated questions. Root edits and validates; read-only
one-shot scouts locate/review. Seams: public AI options/preview/run HTTP; actual
AIEnrichmentPage user flow; guarded owned *_test PG, UUID Redis and actual worker.
Only external AI extraction is controlled; no paid request, crawl, schema/security
change or shared jobsdb reset/drop. Persisted stale-filter reconciliation is a
separate follow-up; this task retains existing filter storage behavior.
