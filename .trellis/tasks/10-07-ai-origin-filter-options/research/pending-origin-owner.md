# Pending Origin option evidence

Pre-change observations against baseline `544a12b5`; the decision below is now
implemented and validated in `verification.md`.

- EnrichmentRunService._query_pending_candidates (enrichment_run_service.py:208)
  owns the common eligible, pending, nondeleted, nonreserved corpus. Source
  eligibility requires projection, not classification paths (148-170).
- get_pending_filter_options (366-412) starts from classification paths and inner
  joins both candidates/nodes, dropping pathless and nodeless Origins. Only Manual
  receives explicit empty nodes compensation. API ai.py:515-525 already preserves
  a source-only row before skipping empty taxonomy.
- AIEnrichmentPage.jsx:403-428 creates every supplied Origin and safely derives empty
  classification controls. Scope update/preview/create retains source_sites.
- Existing Source canary creates valid empty classification evidence (source_ai_smoke_api.py:68-73),
  real PG/Redis/enrichment and embedding workers, controlled external extraction.
- Separate follow-up found: persisted stale/unknown source_sites are not reconciled
  against new option metadata. This task changes origin availability, not stored
  filter reconciliation; evaluate without widening scope silently.

## Decision

Read options in one SQL statement starting with the common pending candidate
subquery containing Job ID and normalized Origin. Outer join retained paths and
nodes. Group empty rows as source-only entries and preserve classified path rows.
This keeps Origin identity independent of path cardinality, removes Manual-only
compensation, preserves pending membership and avoids inconsistent separate reads.
