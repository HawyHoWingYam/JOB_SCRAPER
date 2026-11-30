from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload, undefer

from app.job_intelligence.read_state import resolve_job_intelligence_state
from app.job_intelligence.product_read_model import JobIntelligenceProductReadModel
from app.models.job import Job
from app.models.manual_job import ManualJobEvidence
from app.models.related_jobs_snapshot import JobRelatedJobsSnapshot
from app.models.source_job_attributes import (
    EmploymentType,
    JobEmploymentType,
    JobSourceAttributeProjection,
)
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
        .outerjoin(
            JobRelatedJobsSnapshot, JobRelatedJobsSnapshot.source_job_id == Job.id
        )
        .outerjoin(
            JobSourceAttributeProjection, JobSourceAttributeProjection.job_id == Job.id
        )
        .outerjoin(ManualJobEvidence, ManualJobEvidence.job_id == Job.id)
        .where(Job.id == job.id)
        .options(
            joinedload(Job.company),
            undefer(Job.source_site),
            undefer(Job.source_job_id),
        )
        .execution_options(populate_existing=True)
    ).one()
    state = resolve_job_intelligence_state(
        job,
        saved_source_hash=saved_source_hash,
        attribute_hash=attribute_hash,
        saved_manual_hash=saved_manual_hash,
        manual_hash=manual_hash,
    )
    is_manual = state.is_manual

    # Governed collections come from the product reader below. Validating the
    # ORM Job first would load those relationships only to discard their values.
    payload = {
        field: getattr(job, field)
        for field in JobSchema.model_fields
        if field not in {"source_classification_paths", "employment_types"}
    }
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
            "enrichment_eligibility": state.eligibility,
            "job_intelligence_freshness": state.freshness,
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
        # not replace the operator's assignments with an empty list. One join
        # also avoids per-assignment lazy reads when the Session starts cold.
        governed_payload["employment_types"] = db.scalars(
            select(EmploymentType)
            .join(
                JobEmploymentType,
                JobEmploymentType.employment_type_code == EmploymentType.code,
            )
            .where(JobEmploymentType.job_id == job.id)
            .order_by(EmploymentType.sort_order)
        ).all()
    payload.update(governed_payload)
    return JobDetailSchema.model_validate(payload)


__all__ = ["compose_current_job_detail"]
