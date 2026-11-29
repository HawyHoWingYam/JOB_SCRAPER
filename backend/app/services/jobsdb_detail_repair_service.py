from __future__ import annotations

from datetime import datetime

from sqlalchemy.orm import Session

from app.job_intelligence.source_attributes import (
    SourceJobAttributeEvidence,
    SourceJobAttributes,
)
from app.models import Job
from app.search.meilisearch_service import schedule_post_commit_job_sync
from app.services.embedding_document_builder import EmbeddingDocumentBuilder
from app.services.job_description_projection import JobDescriptionProjection
from app.utils.data_mapper import parse_listing_date, parse_salary_range


class JobsDBDetailRepairService:
    def __init__(self, db: Session):
        self.db = db

    def list_candidate_jobs(self, *, limit: int = 100) -> list[Job]:
        return (
            self.db.query(Job)
            .filter(Job.source_site == "jobsdb", Job.is_deleted.is_(False))
            .order_by(Job.updated_at.desc(), Job.created_at.desc(), Job.id.desc())
            .limit(limit)
            .all()
        )

    def is_degraded_job(self, job: Job) -> bool:
        if getattr(job, "source_site", None) != "jobsdb":
            return False

        description = str(job.description or "").strip()
        if not description:
            return True
        if len(description) < 250:
            return True
        if not str(job.source_subclassification_name or "").strip():
            return True
        return False

    def apply_parsed_detail(self, job: Job, parsed_detail: dict) -> None:
        source_attribute_payload = parsed_detail.get("source_attribute_evidence")
        if source_attribute_payload is None:
            raise ValueError("JobsDB repaired detail has no Source Job Attribute evidence")
        evidence = SourceJobAttributeEvidence.from_payload(source_attribute_payload)
        self.db.refresh(job, with_for_update={"of": Job})
        if job.source_site != "jobsdb" or job.is_deleted:
            raise ValueError("JobsDB repair requires a current JobsDB Job")
        previous_document = EmbeddingDocumentBuilder().build_for_job(job)
        description = parsed_detail.get("description_html") or parsed_detail.get("abstract")
        salary_range = parsed_detail.get("salary")
        salary_min, salary_max, salary_currency = parse_salary_range(salary_range)
        posted_date = parse_listing_date(parsed_detail.get("listing_date"))

        if description:
            job.description = description
        if parsed_detail.get("title"):
            job.title = parsed_detail["title"]
        job.location = parsed_detail.get("location")
        job.salary_range = salary_range
        job.salary_min = salary_min
        job.salary_max = salary_max
        job.salary_currency = salary_currency
        job.posted_date = posted_date

        existing_raw = dict(job.raw_data or {})
        existing_raw.update(parsed_detail)
        job.raw_data = existing_raw
        job.updated_at = datetime.utcnow()

        SourceJobAttributes(self.db).project(job.id, evidence)
        JobDescriptionProjection(self.db).sync(
            job, previous_hash=previous_document.document_hash,
        )
        schedule_post_commit_job_sync(self.db, job.id)

    def iter_repair_candidates(self, *, limit: int = 100) -> list[Job]:
        return [job for job in self.list_candidate_jobs(limit=limit) if self.is_degraded_job(job)]
