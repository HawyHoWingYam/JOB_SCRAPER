from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session, undefer

from app.job_intelligence.enrichment_evidence import (
    source_enrichment_input_fingerprint,
)
from app.job_intelligence.product_read_model import JobIntelligenceProductReadModel
from app.models.job import Job
from app.models.manual_job import ManualJobEvidence
from app.models.related_jobs_snapshot import JobRelatedJobsSnapshot
from app.models.source_job_attributes import JobSourceAttributeProjection
from app.schemas.job import JobDetailSchema, JobSchema


_JOB_DETAIL_SCALAR_FIELDS = (
    "original_job_url",
    "ai_enriched_at",
    "experience_min_years",
    "experience_max_years",
    "experience_level",
    "experience_summary",
    "experience_evidence",
    "expiry_date",
    "is_expired",
)


def compose_current_job_detail(db: Session, job: Job) -> JobDetailSchema:
    """Compose Job Detail without touching retired governed ORM relationships."""

    # Read facts and their saved/current input markers from one database snapshot.
    # Source success writes a marker even when its Related Jobs selection is empty.
    job, saved_source_hash, attribute_hash, saved_manual_hash, manual_hash = db.execute(
        select(
            Job,
            JobRelatedJobsSnapshot.source_evidence_hash,
            JobSourceAttributeProjection.evidence_hash,
            ManualJobEvidence.enriched_evidence_hash,
            ManualJobEvidence.evidence_hash,
        )
        .outerjoin(JobRelatedJobsSnapshot, JobRelatedJobsSnapshot.source_job_id == Job.id)
        .outerjoin(JobSourceAttributeProjection, JobSourceAttributeProjection.job_id == Job.id)
        .outerjoin(ManualJobEvidence, ManualJobEvidence.job_id == Job.id)
        .where(Job.id == job.id)
        .options(undefer(Job.source_site), undefer(Job.source_job_id))
        .execution_options(populate_existing=True)
    ).one()
    is_manual = str(job.source_site or "").strip().lower() == "manual"
    if is_manual:
        is_stale = saved_manual_hash is not None and saved_manual_hash != manual_hash
    else:
        is_stale = job.ai_enriched_at is not None and (
            saved_source_hash is None
            or attribute_hash is None
            or source_enrichment_input_fingerprint(job, attribute_hash) != saved_source_hash
        )
    if is_stale:
        freshness = "stale"
    elif job.ai_enriched_at is not None:
        freshness = "current"
    else:
        freshness = "not_enriched"

    if is_manual and not str(job.description or "").strip():
        eligibility = "needs_job_description"
    elif is_stale:
        eligibility = "stale"
    elif job.ai_enriched_at is not None:
        eligibility = "current"
    else:
        eligibility = "pending"

    payload = JobSchema.model_validate(job).model_dump(mode="python")
    payload.update(
        {field: getattr(job, field, None) for field in _JOB_DETAIL_SCALAR_FIELDS}
    )
    payload.update(
        {
            "company_name": job.company.name if job.company is not None else None,
            "company_ai_description": (
                job.company.ai_description if job.company is not None else None
            ),
            "company_website": (
                job.company.website if job.company is not None else None
            ),
            "origin": "manual_entry" if is_manual else str(job.source_site),
            "manual_editable": is_manual,
            "enrichment_eligibility": eligibility,
            "job_intelligence_freshness": freshness,
        }
    )
    governed_payload = (
        JobIntelligenceProductReadModel(db)
        .get_job_detail(job_id=job.id, company_id=job.company_id)
        .to_payload()
    )
    if is_manual:
        # Manual Employment Types are operator-owned assignments. Manual Jobs
        # intentionally have no Source projection; its unavailable payload must
        # not replace those already composed assignments with an empty list.
        governed_payload["employment_types"] = payload["employment_types"]
    payload.update(governed_payload)
    return JobDetailSchema.model_validate(payload)


__all__ = ["compose_current_job_detail"]
