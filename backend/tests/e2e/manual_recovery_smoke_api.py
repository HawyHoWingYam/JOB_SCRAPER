"""Read-only state observations for the real Manual save recovery browser canary."""
from __future__ import annotations

from uuid import UUID

import uvicorn

from manual_job_smoke_api import create_app as create_manual_app


def create_app():
    # The base factory checks the parsed *_test URL before importing the engine,
    # refuses non-empty schemas, and owns the prefixed Redis/real ML worker.
    app = create_manual_app(service_name="manual-recovery-smoke-api")
    from app.database import SessionLocal
    from app.models import Company, Job
    from app.models.event_outbox import EventOutbox
    from app.models.job_embedding import JobEmbedding
    from app.models.manual_job import ManualJobMutationReceipt
    from app.services.embedding_document_builder import EmbeddingDocumentBuilder

    @app.get("/api/test/manual-recovery")
    def state(job_id: UUID):
        with SessionLocal() as db:
            job = db.get(Job, job_id)
            embedding = db.get(JobEmbedding, job_id)
            events = db.query(EventOutbox).filter_by(aggregate_id=str(job_id)).all()
            receipts = db.query(ManualJobMutationReceipt).filter_by(job_id=job_id).all()
            return {
                "redis_prefix": app.state.redis_prefix,
                "manual_jobs": db.query(Job).filter_by(source_site="manual").count(),
                "companies": db.query(Company).count(),
                "receipts": [
                    {"key": row.idempotency_key, "kind": row.command_kind}
                    for row in receipts
                ],
                "created_events": sum(row.event_type == "job.manual_created" for row in events),
                "updated_events": sum(row.event_type == "job.manual_updated" for row in events),
                "document_text": embedding.document_text if embedding else None,
                "embedding_current": embedding is not None and job is not None
                and embedding.document_hash == EmbeddingDocumentBuilder().build_for_job(job).document_hash,
            }

    return app


if __name__ == "__main__":
    uvicorn.run(create_app(), host="0.0.0.0", port=8011)
