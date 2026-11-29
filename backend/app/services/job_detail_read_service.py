from __future__ import annotations

from sqlalchemy import inspect as sa_inspect, select
from sqlalchemy.orm import Session, joinedload, undefer

from app.job_intelligence.read_state import resolve_job_intelligence_state
from app.job_intelligence.product_read_model import JobIntelligenceProductReadModel
from app.models.job import Job
from app.models.manual_job import ManualJobEvidence
from app.models.related_jobs_snapshot import JobRelatedJobsSnapshot
from app.models.social_hiring import SocialPostJobEvidence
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
    has_social = sa_inspect(db.connection()).has_table(
        SocialPostJobEvidence.__tablename__
    )

    # Read facts and their saved/current input markers from one database snapshot.
    # Source success writes a marker even when its Related Jobs selection is empty.
    if has_social:
        (
            job,
            saved_source_hash,
            attribute_hash,
            saved_manual_hash,
            manual_hash,
            social_post_evidence,
        ) = db.execute(
            select(
                Job,
                JobRelatedJobsSnapshot.source_evidence_hash,
                JobSourceAttributeProjection.evidence_hash,
                ManualJobEvidence.enriched_evidence_hash,
                ManualJobEvidence.evidence_hash,
                SocialPostJobEvidence,
            )
            .outerjoin(
                JobRelatedJobsSnapshot, JobRelatedJobsSnapshot.source_job_id == Job.id
            )
            .outerjoin(
                JobSourceAttributeProjection,
                JobSourceAttributeProjection.job_id == Job.id,
            )
            .outerjoin(ManualJobEvidence, ManualJobEvidence.job_id == Job.id)
            .outerjoin(SocialPostJobEvidence, SocialPostJobEvidence.job_id == Job.id)
            .where(Job.id == job.id)
            .options(
                joinedload(Job.company),
                undefer(Job.source_site),
                undefer(Job.source_job_id),
            )
            .execution_options(populate_existing=True)
        ).one()
    else:
        job, saved_source_hash, attribute_hash, saved_manual_hash, manual_hash = (
            db.execute(
                select(
                    Job,
                    JobRelatedJobsSnapshot.source_evidence_hash,
                    JobSourceAttributeProjection.evidence_hash,
                    ManualJobEvidence.enriched_evidence_hash,
                    ManualJobEvidence.evidence_hash,
                )
                .outerjoin(
                    JobRelatedJobsSnapshot,
                    JobRelatedJobsSnapshot.source_job_id == Job.id,
                )
                .outerjoin(
                    JobSourceAttributeProjection,
                    JobSourceAttributeProjection.job_id == Job.id,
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
        )
        social_post_evidence = None

    state = resolve_job_intelligence_state(
        job,
        saved_source_hash=saved_source_hash,
        attribute_hash=attribute_hash,
        saved_manual_hash=saved_manual_hash,
        manual_hash=manual_hash,
        saved_social_post_hash=(
            social_post_evidence.enriched_evidence_hash
            if social_post_evidence is not None
            else None
        ),
        social_post_hash=(
            social_post_evidence.evidence_hash
            if social_post_evidence is not None
            else None
        ),
    )
    is_manual = state.is_manual
    is_social_post = state.is_social_post

    hiring_contact_evidence = (
        {
            "author_name": social_post_evidence.author_name,
            "author_headline": social_post_evidence.author_headline,
            "author_profile_url": social_post_evidence.author_profile_url,
            "post_url": social_post_evidence.post_url,
            "application_cta": social_post_evidence.application_cta,
        }
        if social_post_evidence is not None
        else None
    )

    # Governed collections come from the product reader below. Validating the
    # ORM Job first would load those relationships only to discard their values.
    company = job.company
    canonical_employer = (
        getattr(company, "canonical_employer", None)
        if company is not None
        and sa_inspect(db.connection()).has_table("canonical_employers")
        else None
    )
    employer_kind = (
        getattr(canonical_employer, "employer_kind", None)
        if canonical_employer is not None
        else None
    )
    company_industry_code = (
        None
        if employer_kind == "agency"
        else (
            getattr(canonical_employer, "primary_industry_code", None)
            if canonical_employer is not None
            else None
        )
    )
    derived_schema_fields = {
        "source_classification_paths",
        "employment_types",
        "canonical_employer_id",
        "employer_kind",
        "company_industry_code",
        "alternate_sources",
    }
    payload = {
        field: getattr(job, field, None)
        for field in JobSchema.model_fields
        if field not in derived_schema_fields
    }
    payload.update(
        {field: getattr(job, field, None) for field in _JOB_DETAIL_SCALAR_FIELDS}
    )
    payload.update(
        {
            "company_name": company.name if company is not None else None,
            "company_ai_description": (
                company.ai_description if company is not None else None
            ),
            "company_website": (company.website if company is not None else None),
            "canonical_employer_id": (
                getattr(company, "canonical_employer_id", None)
                if company is not None
                else None
            ),
            "employer_kind": employer_kind,
            "company_industry_code": company_industry_code,
            "alternate_sources": [],
            "origin": (
                "manual_entry"
                if is_manual
                else ("social_post" if is_social_post else str(job.source_site))
            ),
            "manual_editable": is_manual,
            "hiring_contact_evidence": hiring_contact_evidence,
            "enrichment_eligibility": state.eligibility,
            "job_intelligence_freshness": state.freshness,
        }
    )
    governed_payload = (
        JobIntelligenceProductReadModel(db)
        .get_job_detail(job_id=job.id, company_id=job.company_id)
        .to_payload()
    )
    if is_manual or is_social_post:
        # Manual and social_post Employment Types are not backed by a Source
        # projection; load them directly so the unavailable Source payload does
        # not overwrite them with an empty list.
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
