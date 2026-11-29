from __future__ import annotations

from sqlalchemy.orm import Session

from app.messaging.topics import STREAM_JOB_LIFECYCLE
from app.models.job import Job
from app.repositories.event_outbox_repository import EventOutboxRepository
from app.search.meilisearch_service import schedule_post_commit_job_sync
from app.services.embedding_document_builder import EmbeddingDocumentBuilder


class JobDescriptionProjection:
    """Schedule Meilisearch search synchronization and lifecycle events on Job write."""

    def __init__(self, db: Session):
        self.db = db

    def sync(
        self,
        job: Job,
        *,
        previous_hash: str | None = None,
        event_type: str = "job.description_changed",
        source_service: str = "job-description-projection",
    ) -> None:
        """Caller holds the existing Job lock and owns the surrounding commit."""
        document = EmbeddingDocumentBuilder().build_for_job(job)
        if document.document_hash == previous_hash:
            return
        schedule_post_commit_job_sync(self.db, job.id)
        if not document.document_text:
            return
        EventOutboxRepository().enqueue(
            self.db,
            topic=STREAM_JOB_LIFECYCLE,
            aggregate_type="job",
            aggregate_id=str(job.id),
            event_type=event_type,
            payload={"job_id": str(job.id)},
            source_service=source_service,
            auto_commit=False,
        )
