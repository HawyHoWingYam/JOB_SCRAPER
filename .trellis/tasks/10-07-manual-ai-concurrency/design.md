# Design

AIEnrichmentService owns its session transaction. For Manual Jobs, refresh and
lock only the Job row before inspecting Manual evidence and building prompt
inputs. Capture plain values, then roll back this read-only transaction before
awaiting the provider. This releases the lock and expires cached ORM evidence.

After strict response validation, refresh and lock the Job again, expire Manual
evidence/Employment Type relationships, and inspect the current input. Require
the same origin, evidence hash, and operator-authored field set. An unavailable
or changed input returns `status=error`, `error_code=job_evidence_changed` after
rollback, before any intelligence mutation. The successful writer retains its
lock through the existing single commit.

The initial short lock prevents stale preloaded Job facts being combined with
new Manual evidence. The final lock closes the compare/write race with intake.
The provider await is outside both locking transactions. Collected Source Job
behavior stays within its existing contract in this task.

No extra freshness read gate is needed: the writer rejects the whole obsolete
response. Retained prior intelligence remains visible with its existing stale
metadata. Existing run failure handling persists the stable code and supports
Retry Failed without automatic second provider calls.

Tests use guarded owned PostgreSQL databases, real production routers and
scoped Redis streams. Provider extraction is the only deferred substitute.
The browser canary uses real persisted run execution in an isolated API.
