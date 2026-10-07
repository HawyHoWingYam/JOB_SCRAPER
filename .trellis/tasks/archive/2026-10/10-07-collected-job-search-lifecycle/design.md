# Design

Extract Manual intake's existing description projection synchronization into
`JobDescriptionProjection`. It compares the existing Description-only document
hash, deletes a superseded vector, and enqueues a caller-selected lifecycle event
without committing. Manual event names and payloads stay the same. Collected
writers use `job.description_changed`, consumed by the current embedding worker.

Repository upsert locks and reloads an existing Job before comparing or assigning
facts. Capture its old document hash, then synchronize before the caller's commit.
Creation flushes the Job identity before synchronizing. `skip_existing` remains a
no-write path. Preserve `job.ingested`: its crawl/AI metadata has separate consumers;
when both events occur, document-hash idempotence avoids duplicate model calls.

JobsDB repair validates evidence, reloads/locks its Job, captures the previous
document, applies repaired facts and Source attributes, then synchronizes. Outer
transactions still own commit. Both writers and embedding workers hold the same
Job lock through their vector commit, so a writer waiting for old encoding removes
that vector before committing new facts.

The new event needs no schema or Redis topic. Enrichment workers already acknowledge
unrecognized lifecycle events. No model/AI work runs inside write transactions.

Existing described Jobs are not scanned or rebuilt implicitly. These contracts
apply to supported writes; explicit historical rebuild remains a separate command.

Independent review also identified the unused public generic `update_job` writer.
Retire it before DB access, matching the already retired generic create/upsert
entry points. Source upsert and Manual intake remain the supported owners.
