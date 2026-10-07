# Design

Keep the existing pending candidate query as authority. Select Job ID plus lower
Job.source_site in its subquery, then start the option query from those candidates.
LEFT JOIN classification paths and nodes; classify each resulting row by Origin
and path ID. Empty/no-node rows supply Origin with nodes=[], while populated paths
preserve exact source-qualified IDs/labels/order. API formatter already merges
these rows and the UI already retains source-only scope. Remove the Manual-only
count/compensation query. One statement reads population and hierarchy together.

Do not change evidence eligibility, freshness, reservation, scope validation,
run scheduling, all-pending acknowledgement, persistence or worker semantics.
Use a guarded strict-bootstrap PostgreSQL HTTP fixture for option/preview tests.
Reuse the existing real Source AI smoke app for browser selection and successful
worker execution; release its controlled extractor without Source repair. This
runs the complete product path with no paid provider call.

Rollout restarts source-mounted backend API and rebuilds services that import the
changed baked EnrichmentRunService module (determine import consumers). No schema
migration. Rollback is the previous application code; owned tests are cleaned only
once disconnected and no shared state is rebuilt.
