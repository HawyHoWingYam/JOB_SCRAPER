"""REST API endpoints for the LinkedIn Hiring Posts Lead Inbox (Stage 5 Surface B)."""

from __future__ import annotations

import hashlib
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func
from sqlalchemy.orm import Session, sessionmaker

from app.config import settings
from app.database import get_db
from app.leads.discovery import (
    DiscoveredSocialPost,
    SerperBraveSerpProvider,
    extract_activity_urn,
)
from app.leads.promotion_service import LeadPromotionError, LeadPromotionService
from app.leads.triage_service import (
    SocialHiringTriageService,
    linkedin_hiring_posts_triage_flow,
)
from app.manual_actions.live_browser_registry import get_live_browser_registry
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
from app.sources.linkedin.request import resolve_linkedin_browser_profile_path
from app.workflows.prefect_runtime import PrefectOrchestrator

router = APIRouter(prefix="/leads", tags=["leads"])
DB_SESSION = Depends(get_db)
OPTIONAL_PROMOTE_BODY = Body(default=None)
OPTIONAL_DISMISS_BODY = Body(default=None)
OPTIONAL_TRIAGE_BODY = Body(default=None)


class LeadTriageTriggerRequest(BaseModel):
    """Trigger LinkedIn Hiring Posts discovery and/or pending post triage."""

    model_config = ConfigDict(extra="forbid")

    queries: list[str] = Field(default_factory=list)
    provider: Literal["serper", "brave", "apify"] | None = None
    limit_per_query: int = Field(default=20, ge=1, le=100)
    include_pending: bool = True


class ManualSocialPostIngestItem(BaseModel):
    """One operator-submitted LinkedIn hiring post URL or copied post payload."""

    model_config = ConfigDict(extra="forbid")

    post_url: str = Field(min_length=1, max_length=2048)
    raw_text: str | None = None
    author_name: str | None = None
    author_headline: str | None = None
    author_profile_url: str | None = None
    image_urls: list[str] = Field(default_factory=list)


class ManualSocialPostIngestRequest(BaseModel):
    """Batch direct import of LinkedIn hiring post URLs or pasted content."""

    model_config = ConfigDict(extra="forbid")

    posts: list[ManualSocialPostIngestItem] = Field(min_length=1, max_length=50)
    run_triage: bool = True


def _discovery_provider_status() -> dict[str, Any]:
    providers = {
        "serper": {
            "configured": bool(str(settings.serper_api_key or "").strip()),
            "env_var": "SERPER_API_KEY",
        },
        "brave": {
            "configured": bool(str(settings.brave_search_api_key or "").strip()),
            "env_var": "BRAVE_SEARCH_API_KEY",
        },
        "apify": {
            "configured": bool(str(settings.apify_api_token or "").strip()),
            "env_var": "APIFY_API_TOKEN",
        },
    }
    configured_providers = [
        name for name, info in providers.items() if info["configured"]
    ]
    default_provider = (
        str(settings.linkedin_posts_discovery_provider or "serper").strip().lower()
        or "serper"
    )
    profile_path = resolve_linkedin_browser_profile_path()
    live_session = (
        get_live_browser_registry().get(profile_path) if profile_path else None
    )
    live_browser_available = bool(
        live_session is not None
        and str(getattr(live_session, "status", "")).lower() == "live"
        and int(getattr(live_session, "debug_port", 0) or 0) > 0
    )
    return {
        "configured_providers": configured_providers,
        "default_provider": default_provider,
        "providers": providers,
        "linkedin_live_browser": {
            "available": live_browser_available,
            "status": (
                str(live_session.status) if live_session is not None else "unavailable"
            ),
            "browser_profile_path": profile_path,
        },
        "manual_ingest_available": True,
    }


def _session_factory_from_db(db: Session):
    bind = db.get_bind()
    return sessionmaker(bind=bind, expire_on_commit=False)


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


@router.get("/providers")
@router.get("/discovery-status")
def get_leads_discovery_providers() -> dict[str, Any]:
    """Report configured LinkedIn hiring post discovery providers and live browser readiness."""
    return _discovery_provider_status()


@router.post("/triage")
async def trigger_leads_triage(
    request: LeadTriageTriggerRequest | None = OPTIONAL_TRIAGE_BODY,
    db: Session = DB_SESSION,
) -> dict[str, Any]:
    """Trigger LinkedIn Hiring Posts cookieless discovery and 3-stage Lead Inbox triage."""
    req = request or LeadTriageTriggerRequest()
    cleaned_queries = [
        " ".join(str(q).split()) for q in (req.queries or []) if str(q or "").strip()
    ]
    provider_status = _discovery_provider_status()
    selected_provider = (req.provider or provider_status["default_provider"]).lower()

    if cleaned_queries:
        provider_info = provider_status["providers"].get(selected_provider)
        if not provider_info or not provider_info["configured"]:
            env_var = provider_info["env_var"] if provider_info else "SERPER_API_KEY"
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "DISCOVERY_PROVIDER_NOT_CONFIGURED",
                    "provider": selected_provider,
                    "message": (
                        f"LinkedIn post discovery provider '{selected_provider}' is not configured "
                        f"({env_var} is missing). Configure {env_var}, pick another configured "
                        "provider, or submit LinkedIn post URLs directly via POST /api/leads/ingest-posts."
                    ),
                    "configured_providers": provider_status["configured_providers"],
                },
            )

    orchestrator = PrefectOrchestrator()
    trigger_fn = getattr(orchestrator, "trigger_linkedin_posts_triage_flow", None)
    if callable(trigger_fn) and orchestrator.enabled:
        trigger_result = trigger_fn(
            queries=cleaned_queries,
            provider=selected_provider,
            limit_per_query=req.limit_per_query,
            include_pending=req.include_pending,
        )
        if trigger_result.triggered:
            return {
                "status": "queued",
                "triggered": True,
                "execution": "prefect",
                "provider": selected_provider,
                "queries": cleaned_queries,
                "include_pending": req.include_pending,
                "flow_run_id": trigger_result.flow_run_id,
                "prefect_ui_url": trigger_result.prefect_ui_url,
            }
        return {
            "status": "not_dispatched",
            "triggered": False,
            "execution": "prefect",
            "provider": selected_provider,
            "queries": cleaned_queries,
            "include_pending": req.include_pending,
            "reason": trigger_result.reason,
        }

    # Prefect disabled: execute the triage flow inline cleanly.
    flow_fn = getattr(
        linkedin_hiring_posts_triage_flow,
        "fn",
        linkedin_hiring_posts_triage_flow,
    )
    summary = await flow_fn(
        queries=cleaned_queries,
        provider_name=selected_provider,
        limit_per_query=req.limit_per_query,
        include_pending=req.include_pending,
        session_factory=_session_factory_from_db(db),
    )
    return {
        "status": "completed",
        "triggered": False,
        "execution": "inline",
        "provider": selected_provider,
        "queries": cleaned_queries,
        "include_pending": req.include_pending,
        **summary,
    }


@router.post("/ingest-posts")
async def ingest_manual_social_posts(
    request: ManualSocialPostIngestRequest,
    db: Session = DB_SESSION,
) -> dict[str, Any]:
    """Directly ingest public LinkedIn post URL(s) or pasted hiring post text into Lead Inbox."""
    discovered: list[DiscoveredSocialPost] = []
    skipped: list[dict[str, str]] = []
    hydrator = SerperBraveSerpProvider(
        provider="serper",
        serper_api_key="unused-for-direct-hydration",
        hydrate_public_posts=True,
    )

    for item in request.posts:
        post_url = item.post_url.strip()
        raw_text = str(item.raw_text or "").strip()
        author_name = str(item.author_name or "").strip() or None
        author_headline = str(item.author_headline or "").strip() or None
        author_profile_url = str(item.author_profile_url or "").strip() or None
        image_urls = [
            str(u).strip()
            for u in (item.image_urls or [])
            if isinstance(u, str) and str(u).strip().startswith(("http://", "https://"))
        ]
        hydration_mode = "operator_submitted"
        blocked_reason: str | None = None

        if not raw_text and post_url.startswith(("http://", "https://")):
            hydrated, blocked_reason = await hydrator.fetch_public_post_json_ld(post_url)
            if isinstance(hydrated, dict):
                hydration_mode = hydrated.pop("_hydration_mode", "public_json_ld")
                raw_text = str(hydrated.get("raw_text") or "").strip()
                author_name = author_name or hydrated.get("author_name")
                author_headline = author_headline or hydrated.get("author_headline")
                author_profile_url = author_profile_url or hydrated.get(
                    "author_profile_url"
                )
                for img in hydrated.get("image_urls") or []:
                    if img not in image_urls:
                        image_urls.append(img)
                if hydrated.get("post_url"):
                    post_url = str(hydrated["post_url"]).strip()

        if not raw_text and not image_urls:
            skipped.append(
                {
                    "post_url": post_url,
                    "reason": blocked_reason or "empty_post_content",
                    "message": (
                        "Could not fetch public post content automatically. "
                        "Open LinkedIn in your verification browser or paste the post text directly."
                    ),
                }
            )
            continue

        activity_urn = extract_activity_urn(post_url)
        if not activity_urn:
            digest = hashlib.sha256(
                f"{post_url}\n{raw_text[:256]}".encode("utf-8")
            ).hexdigest()[:16]
            activity_urn = f"urn:li:manual:{digest}"

        raw_payload: dict[str, Any] = {
            "hydration_mode": hydration_mode,
            "submitted_url": item.post_url.strip(),
        }
        if blocked_reason:
            raw_payload["hydration_blocked_reason"] = blocked_reason

        discovered.append(
            DiscoveredSocialPost(
                activity_urn=activity_urn,
                provider=(
                    "live_browser"
                    if hydration_mode == "live_browser_cdp"
                    else "manual_import"
                ),
                post_url=post_url,
                author_name=author_name,
                author_headline=author_headline,
                author_profile_url=author_profile_url,
                raw_text=raw_text,
                image_urls=image_urls,
                raw_payload=raw_payload,
            )
        )

    service = SocialHiringTriageService(db)
    persisted = service.ingest_discovered_posts(discovered)
    persisted_ids = [str(post.id) for post in persisted]
    duplicate_count = max(0, len(discovered) - len(persisted))

    triage_results: list[dict[str, Any]] = []
    if request.run_triage and persisted_ids:
        flow_fn = getattr(
            linkedin_hiring_posts_triage_flow,
            "fn",
            linkedin_hiring_posts_triage_flow,
        )
        triage_summary = await flow_fn(
            post_ids=persisted_ids,
            include_pending=False,
            session_factory=_session_factory_from_db(db),
        )
        triage_results = list(triage_summary.get("results") or [])

    return {
        "ingested_count": len(persisted_ids),
        "duplicate_count": duplicate_count,
        "skipped": skipped,
        "post_ids": persisted_ids,
        "triage_results": triage_results,
        "leads_created": sum(
            int(item.get("leads_created") or 0) for item in triage_results
        ),
        "auto_promoted_count": sum(
            int(item.get("auto_promoted_count") or 0) for item in triage_results
        ),
    }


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
            SocialHiringLead.id.asc(),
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
