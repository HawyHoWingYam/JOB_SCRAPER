from __future__ import annotations

import threading
import weakref
from typing import Any

from sqlalchemy import func, inspect as sa_inspect, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, joinedload, undefer

from app.job_intelligence.read_state import resolve_job_intelligence_state
from app.job_intelligence.product_read_model import JobIntelligenceProductReadModel
from app.models.company import Company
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
from app.services.canonical_employer_service import (
    fold_suspected_cross_source_duplicates,
    normalize_employer_name,
)
from app.utils.job_urls import build_job_url
from app.utils.salary_currency import (
    SOURCE_DEFAULT_COUNTRY,
    resolve_effective_salary_and_monthly,
)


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


_ALTERNATE_SOURCES_CANDIDATE_LIMIT = 100
_TABLE_EXISTS_CACHE_LOCK = threading.Lock()
_TABLE_EXISTS_CACHE: weakref.WeakKeyDictionary[Any, dict[str, bool]] = (
    weakref.WeakKeyDictionary()
)


def reset_table_existence_cache() -> None:
    """Clear cached table-existence probes (used in tests)."""
    with _TABLE_EXISTS_CACHE_LOCK:
        _TABLE_EXISTS_CACHE.clear()


def _has_table_cached(db: Session, table_name: str) -> bool:
    try:
        raw_bind = db.get_bind()
    except Exception:  # noqa: BLE001
        raw_bind = getattr(db, "bind", None)
    engine = getattr(raw_bind, "engine", raw_bind) if raw_bind is not None else None
    if engine is not None:
        try:
            with _TABLE_EXISTS_CACHE_LOCK:
                per_engine = _TABLE_EXISTS_CACHE.get(engine)
                if per_engine is not None and table_name in per_engine:
                    return per_engine[table_name]
        except TypeError:
            engine = None

    exists = bool(sa_inspect(db.connection()).has_table(table_name))
    if engine is not None:
        try:
            with _TABLE_EXISTS_CACHE_LOCK:
                per_engine = _TABLE_EXISTS_CACHE.setdefault(engine, {})
                per_engine[table_name] = exists
        except TypeError:
            pass
    return exists


def _find_alternate_sources_for_job(
    db: Session,
    *,
    job: Job,
    company: Company | None,
    source_site: str,
    country_code: str,
    canonical_employer_id,
) -> list[dict]:
    """Find suspected cross-source duplicate siblings for a Job Detail view (bounded)."""
    if not job.title or company is None:
        return []
    try:
        sibling_company_ids: list = []
        if canonical_employer_id is not None:
            sibling_company_ids = list(
                db.scalars(
                    select(Company.id).where(
                        Company.canonical_employer_id == canonical_employer_id,
                        Company.is_deleted.is_(False),
                    )
                ).all()
            )
        else:
            normalized_name = normalize_employer_name(company.name)
            if not normalized_name:
                return []
            raw_lower = str(company.name or "").strip().lower()
            sibling_company_ids = list(
                db.scalars(
                    select(Company.id)
                    .where(
                        Company.is_deleted.is_(False),
                        func.lower(func.trim(Company.name)) == raw_lower,
                    )
                    .limit(50)
                ).all()
            )
        if not sibling_company_ids:
            return []

        stmt = (
            select(
                Job.id,
                Job.job_id,
                Job.source_site,
                Job.title,
                Job.country_code,
                Job.posted_date,
                Company.name,
                Company.canonical_employer_id,
            )
            .join(Company, Company.id == Job.company_id)
            .where(
                Job.company_id.in_(sibling_company_ids),
                Job.id != job.id,
                Job.is_deleted.is_(False),
                Job.source_site != source_site,
                Job.country_code == country_code,
            )
            .order_by(
                Job.posted_date.desc(),
                Job.created_at.desc(),
                Job.id.asc(),
            )
            .limit(_ALTERNATE_SOURCES_CANDIDATE_LIMIT)
        )
        sibling_rows = db.execute(stmt).all()
        if not sibling_rows:
            return []

        candidates = [
            {
                "id": job.id,
                "job_id": job.job_id,
                "source_site": source_site,
                "title": job.title,
                "country_code": country_code,
                "company_name": company.name,
                "canonical_employer_id": canonical_employer_id,
                "original_job_url": job.original_job_url
                or build_job_url(source_site, job.job_id),
                "posted_date": job.posted_date.isoformat()
                if job.posted_date is not None
                else None,
            }
        ]
        for (
            sib_id,
            sib_job_id,
            sib_source,
            sib_title,
            sib_country,
            sib_posted,
            sib_company_name,
            sib_ce_id,
        ) in sibling_rows:
            normalized_sib_source = str(sib_source or "jobsdb").strip().lower()
            candidates.append(
                {
                    "id": sib_id,
                    "job_id": sib_job_id,
                    "source_site": normalized_sib_source,
                    "title": sib_title,
                    "country_code": str(sib_country or country_code).strip().upper(),
                    "company_name": sib_company_name,
                    "canonical_employer_id": sib_ce_id,
                    "original_job_url": build_job_url(normalized_sib_source, sib_job_id),
                    "posted_date": sib_posted.isoformat()
                    if sib_posted is not None
                    else None,
                }
            )

        folded = fold_suspected_cross_source_duplicates(candidates)
        for entry in folded:
            if entry.get("id") == job.id or str(entry.get("id")) == str(job.id):
                return list(entry.get("alternate_sources") or [])
        return []
    except SQLAlchemyError:
        return []


def compose_current_job_detail(db: Session, job: Job) -> JobDetailSchema:
    """Compose Job Detail without touching retired governed ORM relationships."""
    has_social = _has_table_cached(db, SocialPostJobEvidence.__tablename__)
    has_canonical_employers = _has_table_cached(db, "canonical_employers")
    company_load = (
        joinedload(Job.company).joinedload(Company.canonical_employer)
        if has_canonical_employers
        else joinedload(Job.company)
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
                company_load,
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
                    company_load,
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
        if company is not None and has_canonical_employers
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
    canonical_employer_id = (
        getattr(company, "canonical_employer_id", None)
        if company is not None
        else None
    )
    source_site = str(getattr(job, "source_site", None) or "jobsdb").strip().lower()
    country_code = (
        getattr(job, "country_code", None)
        or SOURCE_DEFAULT_COUNTRY.get(source_site, "HK")
    )
    persisted_period = getattr(job, "salary_period", None)
    persisted_eff_curr = getattr(job, "effective_salary_currency", None)
    persisted_inferred = getattr(job, "currency_inferred", None)
    persisted_norm_min = getattr(job, "normalized_monthly_salary_min", None)
    persisted_norm_max = getattr(job, "normalized_monthly_salary_max", None)
    salary_projection = resolve_effective_salary_and_monthly(
        salary_label=job.salary_range,
        salary_min=job.salary_min,
        salary_max=job.salary_max,
        salary_currency=job.salary_currency,
        salary_period=persisted_period,
        country_code=country_code,
        source_site=source_site,
    )
    effective_salary_currency = (
        persisted_eff_curr
        if persisted_eff_curr is not None
        else salary_projection.effective_salary_currency
    )
    currency_inferred = (
        bool(persisted_inferred)
        if persisted_eff_curr is not None and persisted_inferred is not None
        else salary_projection.currency_inferred
    )
    if persisted_norm_min is not None or persisted_norm_max is not None:
        normalized_monthly_salary_min = persisted_norm_min
        normalized_monthly_salary_max = persisted_norm_max
    else:
        normalized_monthly_salary_min = salary_projection.normalized_monthly_salary_min
        normalized_monthly_salary_max = salary_projection.normalized_monthly_salary_max
    salary_period = persisted_period or salary_projection.salary_period
    alternate_sources = _find_alternate_sources_for_job(
        db,
        job=job,
        company=company,
        source_site=source_site,
        country_code=country_code,
        canonical_employer_id=canonical_employer_id,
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
            "country_code": country_code,
            "salary_period": salary_period,
            "effective_salary_currency": effective_salary_currency,
            "currency_inferred": currency_inferred,
            "normalized_monthly_salary_min": normalized_monthly_salary_min,
            "normalized_monthly_salary_max": normalized_monthly_salary_max,
            "company_name": company.name if company is not None else None,
            "company_ai_description": (
                company.ai_description if company is not None else None
            ),
            "company_website": (company.website if company is not None else None),
            "canonical_employer_id": canonical_employer_id,
            "employer_kind": employer_kind,
            "company_industry_code": company_industry_code,
            "alternate_sources": alternate_sources,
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


__all__ = ["compose_current_job_detail", "reset_table_existence_cache"]
