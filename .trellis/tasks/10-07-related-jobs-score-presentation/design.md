# Design

JobDetailModal result_source is the presentation authority. Render the score badge
only outside ai_ranked, while preserving returned array order and every existing
reason. Do not invent calibrated AI relevance or introduce backend numeric scores.
Show the reason as its own paragraph; metadata uses spaced wrapping so separate
facts do not run into the explanation at desktop or narrow widths.
For similarity, format only typeof number and Number.isFinite; zero is valid.
Missing, null, blank/string/boolean values remain Score unavailable. Existing API
schema numeric fields are numbers/null; accepting coerced values adds no benefit.

Keep API schema, snapshot persistence, fingerprints and deterministic ranking
unchanged. Add HTTP assertions to the existing retained PostgreSQL snapshot test
for serializer nulls/order/reasons. Frontend behavior tests use real wire shapes
and assert correct0/98% plus AI order/reasons without score badges.

Extend aiOriginWorkflow rather than copy its worker setup: successful original
Python run already yields current AI snapshot. Assert actual similar JSON nulls
and visible AI card at1366/760. Existing repair changes Description to Kubernetes,
making that Python snapshot stale; wait actual embedding worker builds the new
current document and inspect deterministic similarity JSON/UI percentage with no
old AI reason or second extractor invocation. No canary service change required.

Rollout source-mounted frontend restart and module hash verification only.
Rollback prior frontend code; stored snapshots/schema remain compatible. Owned
PG/UUID Redis/container/cache cleanup after worker drain; no shared data mutation.
