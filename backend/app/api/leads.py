"""REST API endpoints for the LinkedIn Hiring Posts Lead Inbox (Stage 5 Surface B)."""

from __future__ import annotations

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db
from app.leads.promotion_service import LeadPromotionError, LeadPromotionService
from app.models.canonical_employer import CanonicalEmployer
from app.models.social_hiring import SocialHiringLead, SocialHiringPost
from app.schemas.job import HiringContactEvidenceSchema
from app.schemas.leads import (
    LeadDismissRequestSchema,
    LeadDismissResponseSchema,
    LeadListResponseSchema,
    LeadPromoteRequestSchema,
    LeadPromoteResponseSchema,
    SocialHiringLeadItemSchema,
)
from app.services.ai_runtime_settings_service import AIRuntimeSettingsService
from app.services.job_detail_read_service import compose_current_job_detail

router = APIRouter(prefix="/leads", tags=["leads"])
DB_SESSION = Depends(get_db)
OPTIONAL_PROMOTE_BODY = Body(default=None)
OPTIONAL_DISMISS_BODY = Body(default=None)


def _serialize_lead(
    lead: SocialHiringLead,
    post: SocialHiringPost,
    employer: CanonicalEmployer | None,
) -> SocialHiringLeadItemSchema:
    return SocialHiringLeadItemSchema(
        id=lead.id,
        post_id=lead.post_id,
        activity_urn=post.activity_urn,
        provider=post.provider,
        role_index=lead.role_index,
        status=lead.status,
        confidence=float(lead.confidence or 0.0),
        title=lead.title,
        company_name=lead.company_name,
        matched_company_id=lead.matched_company_id,
        matched_canonical_employer_id=lead.matched_canonical_employer_id,
        matched_employer_kind=(
            employer.employer_kind if employer is not None else None
        ),
        matched_employer_name=(
            employer.canonical_name if employer is not None else None
        ),
        location=lead.location,
        country_code=lead.country_code,
        description=lead.description,
        salary_range=lead.salary_range,
        salary_min=lead.salary_min,
        salary_max=lead.salary_max,
        salary_currency=lead.salary_currency,
        employment_type_codes=list(lead.employment_type_codes or []),
        experience_min_years=lead.experience_min_years,
        experience_max_years=lead.experience_max_years,
        hiring_contact_evidence=HiringContactEvidenceSchema(
            author_name=post.author_name,
            author_headline=post.author_headline,
            author_profile_url=post.author_profile_url,
            post_url=post.post_url,
            application_cta=lead.application_cta,
        ),
        operator_edited_fields=list(lead.operator_edited_fields or []),
        promoted_job_id=lead.promoted_job_id,
        auto_promoted=bool(lead.auto_promoted),
        published_at=post.published_at,
        created_at=lead.created_at,
        updated_at=lead.updated_at,
        reviewed_at=lead.reviewed_at,
    )


def _load_serialized_lead(
    db: Session,
    lead_id: UUID,
) -> SocialHiringLeadItemSchema:
    row = (
        db.query(SocialHiringLead, SocialHiringPost, CanonicalEmployer)
        .join(SocialHiringPost, SocialHiringPost.id == SocialHiringLead.post_id)
        .outerjoin(
            CanonicalEmployer,
            CanonicalEmployer.id == SocialHiringLead.matched_canonical_employer_id,
        )
        .filter(SocialHiringLead.id == lead_id)
        .one_or_none()
    )
    if row is None:
        raise HTTPException(
            status_code=404,
            detail={
                "code": "LEAD_NOT_FOUND",
                "message": f"Social Hiring Lead {lead_id} was not found",
            },
        )
    lead, post, employer = row
    return _serialize_lead(lead, post, employer)


@router.get("", response_model=LeadListResponseSchema)
def list_leads(
    status: Literal["pending_review", "promoted", "dismissed"] | None = Query(
        default=None,
        description="Filter leads by triage status",
    ),
    country_code: str | None = Query(
        default=None,
        description="Filter leads by two-letter country code (e.g. HK, SG)",
    ),
    min_confidence: float | None = Query(
        default=None,
        ge=0.0,
        le=1.0,
        description="Minimum extraction confidence",
    ),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = DB_SESSION,
) -> LeadListResponseSchema:
    base_query = (
        db.query(SocialHiringLead, SocialHiringPost, CanonicalEmployer)
        .join(SocialHiringPost, SocialHiringPost.id == SocialHiringLead.post_id)
        .outerjoin(
            CanonicalEmployer,
            CanonicalEmployer.id == SocialHiringLead.matched_canonical_employer_id,
        )
    )
    if status is not None:
        base_query = base_query.filter(SocialHiringLead.status == status)
    if country_code is not None and country_code.strip():
        base_query = base_query.filter(
            SocialHiringLead.country_code == country_code.strip().upper()
        )
    if min_confidence is not None:
        base_query = base_query.filter(SocialHiringLead.confidence >= min_confidence)

    total = base_query.count()
    rows = (
        base_query.order_by(
            SocialHiringLead.created_at.desc(),
            SocialHiringLead.role_index.asc(),
        )
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )

    counts_raw = (
        db.query(SocialHiringLead.status, func.count(SocialHiringLead.id))
        .group_by(SocialHiringLead.status)
        .all()
    )
    counts_by_status = {
        "pending_review": 0,
        "promoted": 0,
        "dismissed": 0,
    }
    for status_key, count_val in counts_raw:
        counts_by_status[str(status_key)] = int(count_val or 0)

    auto_promote = AIRuntimeSettingsService(
        db
    ).is_auto_promote_high_confidence_leads_enabled()

    return LeadListResponseSchema(
        items=[_serialize_lead(lead, post, employer) for lead, post, employer in rows],
        total=total,
        page=page,
        page_size=page_size,
        counts_by_status=counts_by_status,
        auto_promote_high_confidence_leads=auto_promote,
    )


@router.post("/{lead_id}/promote", response_model=LeadPromoteResponseSchema)
def promote_lead(
    lead_id: UUID,
    request: LeadPromoteRequestSchema | None = OPTIONAL_PROMOTE_BODY,
    db: Session = DB_SESSION,
) -> LeadPromoteResponseSchema:
    overrides = (
        request.model_dump(exclude_unset=True) if request is not None else None
    )
    service = LeadPromotionService(db)
    try:
        result = service.promote(lead_id, overrides=overrides, auto_promoted=False)
    except LeadPromotionError as exc:
        db.rollback()
        raise HTTPException(
            status_code=exc.status_code,
            detail=exc.to_detail(),
        ) from exc

    job_detail = compose_current_job_detail(db, result.job)
    serialized_lead = _load_serialized_lead(db, result.lead.id)
    return LeadPromoteResponseSchema(
        lead=serialized_lead,
        job=job_detail,
        operator_authored_fields=list(result.evidence.operator_authored_fields or []),
        already_promoted=result.already_promoted,
    )


@router.post("/{lead_id}/dismiss", response_model=LeadDismissResponseSchema)
def dismiss_lead(
    lead_id: UUID,
    request: LeadDismissRequestSchema | None = OPTIONAL_DISMISS_BODY,
    db: Session = DB_SESSION,
) -> LeadDismissResponseSchema:
    service = LeadPromotionService(db)
    try:
        lead = service.dismiss(
            lead_id,
            reason=request.reason if request is not None else None,
        )
    except LeadPromotionError as exc:
        db.rollback()
        raise HTTPException(
            status_code=exc.status_code,
            detail=exc.to_detail(),
        ) from exc

    return LeadDismissResponseSchema(lead=_load_serialized_lead(db, lead.id))


__all__ = ["router"]
