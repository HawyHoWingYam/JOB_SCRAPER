from fastapi import APIRouter, BackgroundTasks, Body, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import case
from sqlalchemy.orm import Session
from uuid import UUID
import uuid
from app.ai.llm_client import safe_llm_error_message
from app.database import SessionLocal, get_db
from app.job_intelligence.product_read_model import JobIntelligenceProductReadModel
from app.models import Company
from app.models.company_enrichment_run import CompanyEnrichmentRunItem
from app.schemas import CompanyCreateSchema, CompanyProductSchema, CompanySchema
from app.services.company_enrichment_service import CompanyEnrichmentService
from app.services.company_enrichment_run_service import CompanyEnrichmentRunService
from app.utils.company_descriptions import (
    company_description_present_clause,
    has_company_description,
)
from app.services.ai_runtime_settings_service import (
    AIRuntimeSettingsService,
    ProfileRuntimeNotReadyError,
    ensure_profile_runtime_ready,
)

router = APIRouter(prefix="/companies", tags=["companies"])


def _company_product_response(
    db: Session,
    company: Company,
    *,
    product_payload: dict[str, object] | None = None,
) -> CompanyProductSchema:
    payload = CompanySchema.model_validate(company).model_dump(mode="python")
    payload.update(
        product_payload
        or JobIntelligenceProductReadModel(db).get_company_detail(company.id)
    )
    return CompanyProductSchema.model_validate(payload)


class CompanyListResponse(BaseModel):
    """Paginated company listing response."""

    items: list[CompanyProductSchema]
    total: int
    page: int
    page_size: int
    total_pages: int


class CompanyEnrichmentRunSchema(BaseModel):
    """Serialized company enrichment run response."""

    id: str
    status: str
    total_items: int
    pending_items: int
    completed_items: int
    failed_items: int
    mode: str
    requested_limit: int
    web_search_enabled: bool = False
    started_at: str | None = None
    completed_at: str | None = None
    current_company_id: str | None = None
    current_company_name: str | None = None
    error_message: str | None = None
    created_at: str | None = None


class CompanyEnrichmentResult(BaseModel):
    """Minimal response for company enrichment actions."""

    model_config = ConfigDict(from_attributes=True)

    company_id: UUID
    ai_description: str


class CompanyBatchEnrichmentRequest(BaseModel):
    """Request payload for batch company description enrichment."""

    company_ids: list[UUID] = Field(..., min_length=1, max_length=50)


class CompanyEnrichmentRunRequest(BaseModel):
    """Options for a persisted global Company Enrichment run."""

    model_config = ConfigDict(extra="forbid")

    web_search_enabled: bool = False
    mode: str = Field(default="generate_missing", pattern="^(generate_missing|regenerate_existing)$")
    requested_limit: int = Field(gt=0)
    regenerate_confirmed: bool = False

    @model_validator(mode="after")
    def require_regenerate_confirmation(self):
        if self.mode == "regenerate_existing" and not self.regenerate_confirmed:
            raise ValueError("regenerate_confirmed must be true for Regenerate")
        return self


class CompanyBatchEnrichmentResponse(BaseModel):
    """Response payload for batch company enrichment."""

    processed_count: int
    companies: list[CompanyEnrichmentResult]


def _resolve_current_company_id(db: Session | None, run) -> str | None:
    if db is None:
        return None
    if str(getattr(run, "status", "") or "").lower() not in {"pending", "running"}:
        return None

    row = (
        db.query(CompanyEnrichmentRunItem.company_id)
        .filter(
            CompanyEnrichmentRunItem.run_id == run.id,
            CompanyEnrichmentRunItem.status == "running",
        )
        .order_by(
            CompanyEnrichmentRunItem.started_at.desc(),
            CompanyEnrichmentRunItem.position.desc(),
            CompanyEnrichmentRunItem.id.desc(),
        )
        .first()
    )
    return str(row[0]) if row and row[0] else None


def _serialize_run(run, db: Session | None = None) -> dict:
    current_company_id = _resolve_current_company_id(db, run)
    current_company_name = run.current_company_name
    if str(getattr(run, "status", "") or "").lower() not in {"pending", "running"}:
        current_company_name = None
    elif db is not None and current_company_id is None:
        current_company_name = None

    return {
        "id": run.id,
        "status": run.status,
        "total_items": run.total_items,
        "pending_items": run.pending_items,
        "completed_items": run.completed_items,
        "failed_items": run.failed_items,
        "mode": getattr(run, "mode", "generate_missing"),
        "requested_limit": int(getattr(run, "requested_limit", run.total_items) or 0),
        "web_search_enabled": bool(getattr(run, "web_search_enabled", False)),
        "started_at": run.started_at.isoformat() if run.started_at else None,
        "completed_at": run.completed_at.isoformat() if run.completed_at else None,
        "current_company_id": current_company_id,
        "current_company_name": current_company_name,
        "error_message": run.error_message,
        "created_at": run.created_at.isoformat() if run.created_at else None,
    }


async def _run_persisted_company_enrichment(run_id: str) -> None:
    db = SessionLocal()
    try:
        await CompanyEnrichmentRunService(db).execute_run(run_id)
        db.commit()
    except Exception as exc:
        safe_error = safe_llm_error_message(exc)
        db.rollback()
        try:
            CompanyEnrichmentRunService(db).mark_run_failed(
                run_id,
                safe_error,
            )
            db.commit()
        except Exception:
            db.rollback()
        raise RuntimeError(safe_error) from None
    finally:
        db.close()


def _ensure_company_web_search_available(db: Session, enabled: bool) -> None:
    if not enabled:
        return
    metadata = AIRuntimeSettingsService(db).get_profile_runtime_metadata("companies")
    if not metadata.web_search_available:
        raise HTTPException(
            status_code=409,
            detail=metadata.web_search_reason
            or "Company Web Search is unavailable for this profile.",
        )


@router.post("/enrichment-runs")
def create_company_enrichment_run(
    background_tasks: BackgroundTasks,
    request: CompanyEnrichmentRunRequest | None = Body(default=None),
    db: Session = Depends(get_db),
):
    """Create or resume a persisted company enrichment run."""
    try:
        ensure_profile_runtime_ready("companies")
    except ProfileRuntimeNotReadyError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc

    service = CompanyEnrichmentRunService(db)
    active_run = service.get_active_run()
    if active_run is not None:
        return _serialize_run(active_run, db)

    if request is None:
        raise HTTPException(status_code=422, detail="Company Enrichment run options are required")
    web_search_enabled = bool(request.web_search_enabled)
    _ensure_company_web_search_available(db, web_search_enabled)

    run = service.create_pending_run(
        mode=request.mode,
        requested_limit=request.requested_limit,
        web_search_enabled=web_search_enabled,
    )
    if run is None:
        return {"status": "empty", "run": None}

    run_id = run.id
    db.commit()
    background_tasks.add_task(_run_persisted_company_enrichment, run_id)
    db.refresh(run)
    return _serialize_run(run, db)


@router.post("/enrichment-runs/{run_id}/retry-failed")
def retry_failed_company_enrichment_run(
    run_id: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    service = CompanyEnrichmentRunService(db)
    active_run = service.get_active_run()
    if active_run is not None:
        return _serialize_run(active_run, db)
    original = service.get_run(run_id)
    if original is None:
        raise HTTPException(status_code=404, detail="Run not found")
    try:
        ensure_profile_runtime_ready("companies")
    except ProfileRuntimeNotReadyError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    _ensure_company_web_search_available(db, bool(original.web_search_enabled))
    try:
        run = service.create_retry_run_from_failed_items(run_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if run is None:
        raise HTTPException(status_code=404, detail="Run not found")
    db.commit()
    background_tasks.add_task(_run_persisted_company_enrichment, run.id)
    db.refresh(run)
    return _serialize_run(run, db)


@router.get("/enrichment-runs/current")
def get_current_company_enrichment_run(db: Session = Depends(get_db)):
    """Return the active company enrichment run or latest terminal run."""
    run = CompanyEnrichmentRunService(db).get_current_run()
    if run is None:
        return None
    return _serialize_run(run, db)


@router.get("/enrichment-runs/{run_id}")
def get_company_enrichment_run(run_id: str, db: Session = Depends(get_db)):
    """Get a specific company enrichment run."""
    run = CompanyEnrichmentRunService(db).get_run(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="Run not found")
    return _serialize_run(run, db)


@router.get("/enrichment-runs/{run_id}/items")
def get_company_enrichment_run_items(run_id: str, db: Session = Depends(get_db)):
    """Get item rows for a company enrichment run."""
    service = CompanyEnrichmentRunService(db)
    items = service.list_run_items_or_none(run_id)
    if items is None:
        raise HTTPException(status_code=404, detail="Run not found")
    return {
        "items": [
            {
                "id": item.id,
                "run_id": item.run_id,
                "company_id": str(item.company_id),
                "position": item.position,
                "status": item.status,
                "error_message": item.error_message,
                "started_at": item.started_at.isoformat() if item.started_at else None,
                "completed_at": item.completed_at.isoformat() if item.completed_at else None,
                "created_at": item.created_at.isoformat() if item.created_at else None,
            }
            for item in items
        ]
    }


@router.get("", response_model=CompanyListResponse)
def list_companies(
    q: str | None = Query(None),
    status: str = Query("pending"),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    db: Session = Depends(get_db),
):
    """List all companies with pagination."""
    ai_missing_clause = ~company_description_present_clause(Company.ai_description)
    query = db.query(Company).filter(Company.is_deleted.is_(False))
    if q:
        query = query.filter(Company.name.ilike(f"%{q}%"))
    if status == "pending":
        query = query.filter(ai_missing_clause)
    elif status == "ready":
        query = query.filter(~ai_missing_clause)
    elif status != "all":
        raise HTTPException(status_code=422, detail="Unsupported company status filter")

    sort_pending_first = case((ai_missing_clause, 0), else_=1)
    companies = (
        query.order_by(sort_pending_first.asc(), Company.created_at.desc(), Company.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )

    current_offset = (page - 1) * page_size
    if len(companies) < page_size and not (page > 1 and len(companies) == 0):
        total = current_offset + len(companies)
    else:
        total = query.count()
    total_pages = (total + page_size - 1) // page_size if total else 0

    product_payloads = JobIntelligenceProductReadModel(db).get_company_details(
        [company.id for company in companies]
    )
    return {
        "items": [
            _company_product_response(
                db,
                company,
                product_payload=product_payloads[company.id],
            )
            for company in companies
        ],
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
    }


@router.get("/{company_id}", response_model=CompanyProductSchema)
def get_company(company_id: UUID, db: Session = Depends(get_db)):
    """Get a specific company by ID."""
    company = db.query(Company).filter(
        Company.id == company_id, Company.is_deleted.is_(False)
    ).first()
    if not company:
        raise HTTPException(status_code=404, detail="Company not found")
    return _company_product_response(db, company)


@router.post("", response_model=CompanySchema)
def create_company(company: CompanyCreateSchema, db: Session = Depends(get_db)):
    """Create a new company.

    The company_id field is optional; when omitted the server
    auto-generates one (manual:<uuid>).
    """
    company_id = company.company_id or f"manual:{uuid.uuid4()}"
    # Check if company already exists
    existing = db.query(Company).filter(
        Company.company_id == company_id
    ).first()
    if existing:
        raise HTTPException(status_code=400, detail="Company already exists")

    try:
        db_company = Company(
            company_id=company_id,
            source_site="manual",
            source_company_id=company_id,
            **company.model_dump(exclude={"company_id"}),
        )
        db.add(db_company)
        db.flush()
        db.commit()
        db.refresh(db_company)
        return db_company
    except Exception:
        db.rollback()
        raise


@router.post("/{company_id}/enrich-description")
async def enrich_company_description(
    company_id: UUID,
    force: bool = Query(False),
    db: Session = Depends(get_db),
):
    """Generate a concise AI description for a company."""
    try:
        ensure_profile_runtime_ready("companies")
    except ProfileRuntimeNotReadyError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc

    company = db.query(Company).filter(
        Company.id == company_id,
        Company.is_deleted.is_(False),
    ).first()
    if not company:
        raise HTTPException(status_code=404, detail="Company not found")

    return await CompanyEnrichmentService().enrich_company_description(company, db, force=force)


@router.post("/enrich-descriptions", response_model=CompanyBatchEnrichmentResponse)
async def batch_enrich_company_descriptions(
    payload: CompanyBatchEnrichmentRequest = Body(...),
    db: Session = Depends(get_db),
):
    """Generate concise AI descriptions for multiple companies in a single request."""
    try:
        ensure_profile_runtime_ready("companies")
    except ProfileRuntimeNotReadyError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc

    requested_ids = payload.company_ids
    companies = (
        db.query(Company)
        .filter(
            Company.id.in_(requested_ids),
            Company.is_deleted.is_(False),
        )
        .all()
    )
    company_map = {company.id: company for company in companies}
    ordered_companies = [company_map[company_id] for company_id in requested_ids if company_id in company_map]

    if len(ordered_companies) != len(requested_ids):
        raise HTTPException(status_code=404, detail="One or more companies were not found")

    pending_companies = [
        company
        for company in ordered_companies
        if not has_company_description(company.ai_description)
    ]

    return await CompanyEnrichmentService().enrich_company_descriptions(pending_companies, db)
