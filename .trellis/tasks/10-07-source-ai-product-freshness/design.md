# Design

The product freshness field is the read authority. Retain previous Summary,
Experience and governed Skills; mark previous AI output current only when the
saved complete input fingerprint can be verified against current Source facts
and Source attribute evidence. Successful enrichment already commits outputs and
an input-bearing Related Jobs snapshot atomically, including empty selections.
Use that durable input marker, rather than infer currentness from timestamps or
individual Skill assignments. No new schema or historical data reset is planned.

Use the existing canonical Source fingerprint and one coherent read of Job facts,
Source evidence hash and saved snapshot hash. Read paths refresh preloaded ORM
facts and do not lock writers, mutate stored intelligence, enqueue work or call
the provider. Manual evidence remains its existing independent authority. Empty
Related Jobs selection does not mean absent or stale enrichment.

The existing explicit filtered run is also the refresh authority. Include Source
jobs with valid attribute evidence and absent/mismatched saved input markers in
the pending SQL predicate before counts, limits, options and frozen selections.
Keep verified current successes excluded. Build the PostgreSQL expression from
the same Python field inventory and canonical scalar JSON representation, using
built-in SHA-256. This is a PostgreSQL contract; the affected selection suite uses
the existing guarded real database fixture instead of SQLite emulation. Reads do
not reset success fields or schedule work. Historical timestamp-only successes
are unverifiable and therefore stale, but still require an explicit run.

Detail renders an origin-neutral refresh message for stale/unverifiable retained
intelligence and keeps the prior outputs readable. Preserve the existing field
and enum shape. Search and CSV do not declare freshness; verify their retained
summary/governed Skills without adding a second status mechanism.

Regression seams: public FastAPI GET /api/jobs/{id} over the existing guarded
PostgreSQL Source lifecycle fixture; JobDetailModal with real detail wire shapes;
existing aiOriginWorkflow public API/repair/real worker browser. Only external
AI extraction is controlled. Verify three Sources, changed prompt facts, complete
Description tail, changed/missing attributes, historical/missing saved markers,
metadata-only stability, empty selections, stale loaded ORM and replacement.

Start with the exact repair/freshness failing HTTP regression before causal
inspection. Refine helper placement and tests from that feedback rather than
copying a second fingerprint implementation. Roll out source-mounted API/frontend
and rebuild only affected baked services. Owned *_test/UUID Redis/canary/cache
cleanup follows graceful worker drain. Rollback is code-only; data remains intact.
