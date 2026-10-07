# Design

The existing retry HTTP route remains the operation boundary. Inspect its source
run's persisted intent before creation, apply the same current runtime and Web
Search availability semantics as ordinary creation, then let the existing run
service freeze only the original failed identities. Reject before commit/task
schedule. Existing active-run reuse remains unchanged; no new schema or operation.
Readiness is current execution capability, independent of the historical attempt.

The Companies hook owns run identity and item projections. Associate item outcomes
with that identity, clear old outcomes synchronously on a new run, and check run
ownership before late item responses commit. Never infer a Company's membership
in the new frozen retry merely because it failed in an older run. Preserve same-ID
outcomes while polling. Display the actual backend operation rejection reason and
keep explicit user retry semantics without automatic mutation retries.

Regression seams: existing real PostgreSQL Company HTTP lifecycle suite with only
external LLM/profile execution boundaries controlled; saved capability settings
use production metadata/fingerprint evaluation. Existing CompaniesPage tests with
deferred item reads and public action errors; extend the existing Company smoke
API/browser workflow for failure -> rejection -> recovery -> successful retry.
No second browser harness and no live paid/external search.

Rollout only runtime owners of changed API/hook (source-mounted backend/frontend);
rebuild other baked owners only if import evidence proves they are affected.
Keep existing ML services/cache. Drain owned canary work before guarded *_test
cleanup; rollback is code-only and retained descriptions/data stay intact.
