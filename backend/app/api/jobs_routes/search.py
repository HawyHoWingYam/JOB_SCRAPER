from __future__ import annotations

import re
from datetime import date
from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from sqlalchemy import and_, false, func, not_, or_, select
from sqlalchemy.orm import Session, selectinload

from app.api.job_search_parser import (
    ParsedSearchClause,
    SearchExpressionError,
    parse_search_expression,
)
from app.api.query_limits import POSTGRESQL_MAX_LIMIT, query_page_offset
from app.config import settings
from app.database import get_db
from app.job_intelligence.current_taxonomies import (
    CurrentTaxonomyReadError,
    CurrentTaxonomyReader,
)
from app.job_intelligence.read_state import read_job_intelligence_states
from app.job_intelligence.source_attributes import SourceJobAttributes
from app.models import Company, Job
from app.models.current_taxonomy import CurrentTaxonomyNodeRecord
from app.models.source_job_attributes import (
    EmploymentType,
    JobEmploymentType,
    JobSourceClassificationPath,
)
from app.schemas import JobSchema
from app.schemas.job_search import (
    JOB_ORIGIN_LABELS,
    EmploymentTypeOption,
    FilterOptionsResponse,
    JobSearchFacetsRequestSchema,
    JobSearchFacetsSchema,
    JobSearchFiltersSchema,
    JobSearchLayerSchema,
    JobSearchLayerSummarySchema,
    JobSearchRequestSchema,
    JobSearchResponse,
    JobSearchScopeSchema,
    JobWithCompanySchema,
    LocationHierarchyItem,
    SourceClassificationOption,
    SourceSiteFilter,
)
from app.search.browser_page_query import prepare_browser_page_query
from app.search.classification_catalog import source_classification_catalog_query
from app.search.deterministic_order import apply_deterministic_lexical_order
from app.search.posted_date_filters import apply_posted_date_filters
from app.services.job_search_facets import JobSearchFacets
from app.services.retrieval_client import (
    RetrievalClient,
    RetrievalClientResponseError,
    RetrievalClientUnavailableError,
    retrieval_api_invalid_response_detail,
)
from app.utils.async_work import run_sync_step
from app.utils.sql_patterns import escape_like_literal
from app.utils.location_normalizer import (
    DISTRICT_TO_REGION,
    REGION_ORDER,
    REGION_OTHER,
    SPECIAL_REGION_VALUES,
    normalize_location,
)

router = APIRouter()
SOURCE_SITE_LABELS = JOB_ORIGIN_LABELS


def _source_attribute_load_options(*, include_labels: bool = False):
    options = [
        selectinload(Job.source_classification_paths).options(
            selectinload(JobSourceClassificationPath.nodes),
        ),
        selectinload(Job.employment_type_assignments).joinedload(
            JobEmploymentType.employment_type
        ),
    ]
    if include_labels:
        options.append(selectinload(Job.source_employment_labels))
    return tuple(options)


def _validate_scope_expressions(request: JobSearchRequestSchema) -> None:
    for layer in request.scope.layers:
        try:
            parse_search_expression(layer.text_expression)
        except SearchExpressionError as exc:
            raise HTTPException(status_code=422, detail=exc.to_dict()) from exc


def _build_location_hierarchy(raw_locations: List[str]) -> List[LocationHierarchyItem]:
    districts_by_region: dict[str, set[str]] = {
        region: set() for region in REGION_ORDER
    }

    for raw_location in raw_locations:
        normalized = normalize_location(raw_location)
        if normalized.region not in districts_by_region:
            districts_by_region[normalized.region] = set()
        if normalized.district:
            districts_by_region[normalized.region].add(normalized.district)

    return [
        LocationHierarchyItem(
            region=region,
            districts=sorted(districts_by_region.get(region, set())),
        )
        for region in REGION_ORDER
    ]


def _location_matches_district(column, district: str):
    return or_(
        column == district,
        column.ilike(f"%, {district}"),
    )


def _recognized_non_other_location(column):
    exact_values = [
        raw_value
        for raw_value, normalized_value in SPECIAL_REGION_VALUES.items()
        if normalized_value != REGION_OTHER
    ]
    clauses = []
    if exact_values:
        clauses.append(column.in_(exact_values))
    clauses.extend(
        _location_matches_district(column, district) for district in DISTRICT_TO_REGION
    )
    return or_(*clauses) if clauses else false()


def _location_matches_region(column, region: str):
    if region == REGION_OTHER:
        other_exact_values = [
            raw_value
            for raw_value, normalized_value in SPECIAL_REGION_VALUES.items()
            if normalized_value == REGION_OTHER
        ]
        return or_(
            column.is_(None),
            column == "",
            column.in_(other_exact_values),
            and_(
                column.is_not(None),
                column != "",
                not_(_recognized_non_other_location(column)),
                not_(column.in_(other_exact_values)),
            ),
        )

    exact_values = [
        raw_value
        for raw_value, normalized_value in SPECIAL_REGION_VALUES.items()
        if normalized_value == region
    ]
    clauses = []
    if exact_values:
        clauses.append(column.in_(exact_values))
    clauses.extend(
        _location_matches_district(column, district)
        for district, district_region in DISTRICT_TO_REGION.items()
        if district_region == region
    )
    return or_(*clauses) if clauses else false()


def parse_search_tokens(query: Optional[str]) -> list[str]:
    """Normalize a raw query string into non-empty comma/space separated tokens."""
    if not query:
        return []

    return [token for token in re.split(r"[\s,]+", query.strip()) if token]


def _build_experience_query_window(
    experience_years_from: Optional[int],
    experience_years_to: Optional[int],
):
    # Inclusive query window: [from, to]. Any side may be unbounded (None).
    return (experience_years_from, experience_years_to)


def _build_job_experience_window(job_min_years_column, job_max_years_column):
    # Inclusive job window: [min, max]. Any side may be unbounded (NULL).
    return (job_min_years_column, job_max_years_column)


def _experience_windows_overlap_clause(query_window, job_window, job_level_column):
    """
    Build an overlap clause between a query window and a job window.

    Semantics (kept intentionally identical to prior inline implementation):
    - If any experience filter is active, treat `not_specified` + null bounds as a
      virtual `[0, 1]` interval.
    - Otherwise exclude jobs with both min/max unspecified.
    - For query lower bound: job.max is NULL OR job.max >= query.from
    - For query upper bound: job.min is NULL OR job.min <= query.to
    """
    query_from, query_to = query_window
    job_min_years, job_max_years = job_window
    has_explicit_bounds = or_(
        job_min_years.is_not(None),
        job_max_years.is_not(None),
    )
    unspecified_entry_level = and_(
        job_level_column == "not_specified",
        job_min_years.is_(None),
        job_max_years.is_(None),
    )

    clauses = [
        or_(
            has_explicit_bounds,
            unspecified_entry_level,
        )
    ]

    if query_from is not None:
        clauses.append(
            or_(
                and_(
                    has_explicit_bounds,
                    or_(
                        job_max_years.is_(None),
                        job_max_years >= query_from,
                    ),
                ),
                and_(
                    unspecified_entry_level,
                    query_from <= 1,
                ),
            )
        )
    if query_to is not None:
        clauses.append(
            or_(
                and_(
                    has_explicit_bounds,
                    or_(
                        job_min_years.is_(None),
                        job_min_years <= query_to,
                    ),
                ),
                unspecified_entry_level,
            )
        )

    return and_(*clauses)


def _normalize_code_list(values: Optional[List[str]]) -> tuple[str, ...]:
    normalized: list[str] = []
    for raw_value in values or []:
        value = str(raw_value or "").strip()
        if not value:
            continue
        if value not in normalized:
            normalized.append(value)
    return tuple(normalized)


def _apply_structured_filters(query, filters: JobSearchFiltersSchema):
    if filters.source_site:
        query = query.filter(Job.source_site == filters.source_site)
    if filters.location and not filters.region and not filters.district:
        query = query.filter(Job.location.ilike(f"%{filters.location}%"))
    query = SourceJobAttributes(query.session).build_filters(
        query,
        source_classification_ids=filters.source_classification_ids or [],
        employment_type_codes=filters.employment_type_codes or [],
    )
    query = apply_posted_date_filters(
        query,
        posted_date_from=filters.posted_date_from,
        posted_date_to=filters.posted_date_to,
    )
    if (
        filters.experience_years_from is not None
        or filters.experience_years_to is not None
    ):
        query_window = _build_experience_query_window(
            experience_years_from=filters.experience_years_from,
            experience_years_to=filters.experience_years_to,
        )
        job_window = _build_job_experience_window(
            job_min_years_column=Job.experience_min_years,
            job_max_years_column=Job.experience_max_years,
        )
        query = query.filter(
            _experience_windows_overlap_clause(
                query_window,
                job_window,
                Job.experience_level,
            )
        )

    skill_codes = _normalize_code_list(filters.skill_ids)
    technology_codes = _normalize_code_list(filters.technology_ids)
    skill_category_codes = _normalize_code_list(filters.skill_category_ids)
    current_reader = CurrentTaxonomyReader(query.session)
    selected_skill_codes = skill_codes or technology_codes or skill_category_codes
    if not selected_skill_codes and filters.skills:
        selected_skill_codes = tuple(
            query.session.scalars(
                select(CurrentTaxonomyNodeRecord.code).where(
                    CurrentTaxonomyNodeRecord.taxonomy == "skill",
                    CurrentTaxonomyNodeRecord.level == "skill",
                    CurrentTaxonomyNodeRecord.is_active.is_(True),
                    CurrentTaxonomyNodeRecord.labels["en"]
                    .as_string()
                    .in_(filters.skills),
                )
            )
        )
    if selected_skill_codes or filters.skills:
        try:
            query = query.filter(current_reader.job_skill_filter(selected_skill_codes))
        except CurrentTaxonomyReadError as exc:
            raise HTTPException(status_code=422, detail=exc.context) from exc

    if filters.district:
        query = query.filter(_location_matches_district(Job.location, filters.district))
    if filters.region:
        query = query.filter(_location_matches_region(Job.location, filters.region))
    if filters.salary_min is not None or filters.salary_max is not None:
        # These public windows are HKD, not exchange-rate comparisons.
        query = query.filter(Job.salary_currency == "HKD")
    if filters.salary_min is not None:
        query = query.filter(Job.salary_max >= filters.salary_min)
    if filters.salary_max is not None:
        query = query.filter(Job.salary_min <= filters.salary_max)

    return query


def _summarize_layer(layer: JobSearchLayerSchema) -> JobSearchLayerSummarySchema:
    parts = []
    for clause in parse_search_expression(layer.text_expression):
        if clause.clause_type == "broad":
            parts.append(f"Broad: {clause.value}")
        elif clause.clause_type == "exact":
            parts.append(f"Exact: ={clause.value}")
        elif clause.clause_type == "phrase":
            parts.append(f'Phrase: "{clause.value}"')

    filters = layer.structured_filters
    if filters.source_site:
        parts.append(
            f"Source: {SOURCE_SITE_LABELS.get(filters.source_site, filters.source_site)}"
        )
    if filters.employment_type_codes:
        parts.append("Employment Types: " + ", ".join(filters.employment_type_codes))

    return JobSearchLayerSummarySchema(
        client_id=layer.client_id,
        label=" | ".join(parts) if parts else "Structured filters only",
    )


def _apply_sql_text_clauses(query, clauses: list[ParsedSearchClause]):
    """Lightweight SQL text fallback across title, company name, and description.

    Used only when Meilisearch is unavailable/unconfigured (e.g. isolated SQLite
    unit tests). Primary search runs through Meilisearch (ADR-0006).
    """
    for clause in clauses:
        pattern = f"%{escape_like_literal(clause.value)}%"
        query = query.filter(
            or_(
                Job.title.ilike(pattern, escape="\\"),
                Job.description.ilike(pattern, escape="\\"),
                Job.company.has(Company.name.ilike(pattern, escape="\\")),
            )
        )
    return query


def _apply_scope_filters(query, scope: JobSearchScopeSchema):
    query = query.filter(Job.is_deleted.is_(False))
    for layer in scope.layers:
        query = _apply_sql_text_clauses(
            query, parse_search_expression(layer.text_expression)
        )
        query = _apply_structured_filters(query, layer.structured_filters)

    return query


def _build_query_from_scope(db: Session, scope: JobSearchScopeSchema):
    query = (
        db.query(Job, Company)
        .join(Company, Job.company_id == Company.id)
        .options(*_source_attribute_load_options())
    )
    return _apply_scope_filters(query, scope)


def _build_job_id_query_from_scope(db: Session, scope: JobSearchScopeSchema):
    # Facets consume IDs; the non-null Company FK already guarantees membership.
    return _apply_scope_filters(db.query(Job.id.label("job_id")), scope)


def _build_legacy_scope(
    *,
    q: Optional[str],
    source_site: Optional[SourceSiteFilter | str],
    location: Optional[str],
    region: Optional[str],
    district: Optional[str],
    employment_type: Optional[str],
    source_classification_ids: Optional[List[str]],
    employment_type_codes: Optional[List[str]],
    posted_date_from: Optional[date],
    posted_date_to: Optional[date],
    experience_years_from: Optional[int],
    experience_years_to: Optional[int],
    skills: Optional[List[str]],
    skill_ids: Optional[List[str]],
    technology_ids: Optional[List[str]],
    skill_category_ids: Optional[List[str]],
    salary_min: Optional[int],
    salary_max: Optional[int],
):
    return JobSearchScopeSchema(
        layers=[
            JobSearchLayerSchema(
                client_id="legacy-root",
                text_expression=q or "",
                structured_filters=JobSearchFiltersSchema(
                    source_site=source_site,
                    location=location,
                    region=region,
                    district=district,
                    employment_type=employment_type,
                    source_classification_ids=source_classification_ids,
                    employment_type_codes=employment_type_codes,
                    posted_date_from=posted_date_from,
                    posted_date_to=posted_date_to,
                    experience_years_from=experience_years_from,
                    experience_years_to=experience_years_to,
                    skills=skills,
                    skill_ids=skill_ids,
                    technology_ids=technology_ids,
                    skill_category_ids=skill_category_ids,
                    salary_min=salary_min,
                    salary_max=salary_max,
                ),
            )
        ]
    )


def _build_search_response(
    query,
    *,
    page: int,
    page_size: int,
    applied_scope: Optional[JobSearchScopeSchema] = None,
    layer_summaries: Optional[List[JobSearchLayerSummarySchema]] = None,
    preserve_query_order: bool = False,
    include_facets: bool = False,
    facet_scope: Optional[JobSearchScopeSchema] = None,
    facets_override: Optional[JobSearchFacetsSchema] = None,
):
    results, total = execute_search_page(
        query,
        page=page,
        page_size=page_size,
        preserve_query_order=preserve_query_order,
    )
    facets = facets_override
    if (
        facets is None
        and include_facets
        and (facet_scope is not None or applied_scope is not None)
    ):
        facets = JobSearchFacets(query.session).build(facet_scope or applied_scope)
    return _build_search_response_from_results(
        results,
        total=total,
        page=page,
        page_size=page_size,
        applied_scope=applied_scope,
        layer_summaries=layer_summaries,
        facets=facets,
        db=query.session,
    )


def execute_search_page(
    query,
    *,
    page: int,
    page_size: int,
    preserve_query_order: bool = False,
):
    offset = (page - 1) * page_size
    results_query = prepare_browser_page_query(query)
    if not preserve_query_order:
        results_query = apply_deterministic_lexical_order(results_query)
    windowed_rows = (
        results_query.add_columns(func.count().over().label("_search_total"))
        .offset(offset)
        .limit(page_size)
        .all()
    )
    if windowed_rows:
        return (
            [(row[0], row[1]) for row in windowed_rows],
            int(windowed_rows[0][2]),
        )

    total = query.order_by(None).count() if offset else 0
    return [], total


def _build_search_response_from_results(
    results,
    *,
    total: int,
    page: int,
    page_size: int,
    applied_scope: Optional[JobSearchScopeSchema] = None,
    layer_summaries: Optional[List[JobSearchLayerSummarySchema]] = None,
    facets: Optional[JobSearchFacetsSchema] = None,
    db: Session | None = None,
    result_kind: Literal["exhaustive", "ranked"] = "exhaustive",
    result_limit: int | None = None,
    ranked_candidate_count: int | None = None,
):
    results = list(results)
    intelligence_states = (
        read_job_intelligence_states(db, (job.id for job, _company in results))
        if db is not None
        else {}
    )
    jobs = []
    for job, company in results:
        jobs.append(
            JobWithCompanySchema(
                id=job.id,
                job_id=job.job_id,
                title=job.title,
                description=job.description[:200] + "..."
                if job.description and len(job.description) > 200
                else job.description,
                location=job.location,
                salary_range=job.salary_range,
                salary_min=job.salary_min,
                salary_max=job.salary_max,
                salary_currency=job.salary_currency,
                employment_type=job.employment_type,
                company_name=company.name if company else None,
                posted_date=job.posted_date.isoformat() if job.posted_date else None,
                experience_level=job.experience_level,
                experience_min_years=job.experience_min_years,
                experience_max_years=job.experience_max_years,
                experience_evidence=job.experience_evidence,
                source_classification_paths=job.source_classification_paths,
                employment_types=job.employment_types,
                job_intelligence_freshness=(
                    intelligence_states[job.id].freshness
                    if job.id in intelligence_states
                    else None
                ),
            )
        )

    total_pages = (total + page_size - 1) // page_size
    return JobSearchResponse(
        jobs=jobs,
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
        result_kind=result_kind,
        result_limit=result_limit,
        ranked_candidate_count=ranked_candidate_count,
        applied_scope=applied_scope,
        layer_summaries=layer_summaries,
        facets=facets,
    )


async def _search_via_retrieval_api(
    request: JobSearchRequestSchema,
    *,
    layer_summaries: List[JobSearchLayerSummarySchema],
) -> JobSearchResponse:
    import app.api.jobs as jobs_api

    payload = request.model_dump(mode="json")
    payload["layer_summaries"] = [
        layer_summary.model_dump(mode="json") for layer_summary in layer_summaries
    ]

    client = jobs_api.RetrievalClient(base_url=settings.retrieval_api_url)
    try:
        response_payload = await client.search_jobs(payload)
    except RetrievalClientResponseError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    except RetrievalClientUnavailableError as exc:
        raise HTTPException(
            status_code=503,
            detail={
                "code": "retrieval_api_unavailable",
                "message": str(exc),
            },
        ) from exc

    try:
        return JobSearchResponse.model_validate(response_payload)
    except ValidationError as exc:
        raise HTTPException(
            status_code=502,
            detail=retrieval_api_invalid_response_detail(),
        ) from exc


@router.get("", response_model=list[JobSchema])
def list_jobs(
    skip: int = Query(0, ge=0, le=POSTGRESQL_MAX_LIMIT),
    limit: int = Query(10, ge=1, le=100),
    db: Session = Depends(get_db),
):
    """List all jobs with pagination."""
    jobs_query = (
        db.query(Job)
        .options(*_source_attribute_load_options())
        .filter(Job.is_deleted.is_(False))
    )
    return apply_deterministic_lexical_order(jobs_query).offset(skip).limit(limit).all()


@router.get("/search", response_model=JobSearchResponse)
def search_jobs(
    q: Optional[str] = Query(None, description="Full-text search query"),
    source_site: Optional[
        Literal["jobsdb", "ctgoodjobs", "offertoday", "manual", ""]
    ] = Query(
        None,
        description="Filter by job source site",
    ),
    location: Optional[str] = Query(None, description="Filter by location"),
    region: Optional[str] = Query(None, description="Filter by normalized region"),
    district: Optional[str] = Query(None, description="Filter by normalized district"),
    employment_type: Optional[str] = Query(
        None, description="Filter by employment type"
    ),
    source_classification_ids: Optional[List[str]] = Query(
        None,
        description="Filter by Source Classification identities",
    ),
    employment_type_codes: Optional[List[str]] = Query(
        None,
        description="Filter by governed Employment Type codes",
    ),
    posted_date_from: Optional[date] = Query(
        None, description="Filter by posted date from"
    ),
    posted_date_to: Optional[date] = Query(
        None, description="Filter by posted date to"
    ),
    experience_years_from: Optional[int] = Query(
        None, ge=0, description="Filter by minimum required experience years"
    ),
    experience_years_to: Optional[int] = Query(
        None, ge=0, description="Filter by maximum required experience years"
    ),
    skills: Optional[List[str]] = Query(None, description="Filter by skills"),
    skill_ids: Optional[List[str]] = Query(
        None, description="Filter by skill IDs (L3)"
    ),
    technology_ids: Optional[List[str]] = Query(
        None, description="Filter by technology IDs (L2)"
    ),
    skill_category_ids: Optional[List[str]] = Query(
        None, description="Filter by skill category IDs (L1)"
    ),
    salary_min: Optional[int] = Query(None, ge=0, description="Minimum salary (HKD)"),
    salary_max: Optional[int] = Query(None, ge=0, description="Maximum salary (HKD)"),
    page: int = Query(1, ge=1, description="Page number"),
    page_size: int = Query(20, ge=1, le=100, description="Items per page"),
    db: Session = Depends(get_db),
):
    """Search jobs with filters and pagination."""
    query_page_offset(page, page_size)
    try:
        scope = _build_legacy_scope(
            q=q,
            source_site=source_site,
            location=location,
            region=region,
            district=district,
            employment_type=employment_type,
            source_classification_ids=source_classification_ids,
            employment_type_codes=employment_type_codes,
            posted_date_from=posted_date_from,
            posted_date_to=posted_date_to,
            experience_years_from=experience_years_from,
            experience_years_to=experience_years_to,
            skills=skills,
            skill_ids=skill_ids,
            technology_ids=technology_ids,
            skill_category_ids=skill_category_ids,
            salary_min=salary_min,
            salary_max=salary_max,
        )
    except ValidationError as exc:
        raise RequestValidationError(exc.errors()) from exc
    import app.api.jobs as jobs_api

    search_request = JobSearchRequestSchema(
        scope=scope,
        retrieval_mode="lexical",
        page=page,
        page_size=page_size,
        include_facets=False,
    )
    _validate_scope_expressions(search_request)
    return jobs_api.RetrievalService(db).search(search_request)


@router.post("/search", response_model=JobSearchResponse)
async def search_jobs_post(
    request: JobSearchRequestSchema,
    db: Session = Depends(get_db),
):
    import app.api.jobs as jobs_api

    _validate_scope_expressions(request)
    layer_summaries = [_summarize_layer(layer) for layer in request.scope.layers]

    if request.retrieval_mode != "lexical" and (
        jobs_api._search_via_retrieval_api is not _search_via_retrieval_api
        or jobs_api.RetrievalClient is not RetrievalClient
    ):
        return await jobs_api._search_via_retrieval_api(
            request,
            layer_summaries=layer_summaries,
        )

    try:
        return await run_sync_step(
            jobs_api.RetrievalService(db).search,
            request,
            layer_summaries=layer_summaries,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/search/facets", response_model=JobSearchFacetsSchema)
def search_job_facets(
    request: JobSearchFacetsRequestSchema,
    db: Session = Depends(get_db),
):
    import app.api.jobs as jobs_api

    _validate_scope_expressions(request)
    return jobs_api.RetrievalService(db).facets(request)


@router.get("/filters", response_model=FilterOptionsResponse)
def get_filter_options(
    db: Session = Depends(get_db),
    include_source_classifications: bool = True,
    include_all_employment_types: bool = False,
):
    """Get retained filter metadata or the complete Manual authoring registry."""
    locations = (
        db.query(Job.location)
        .filter(Job.is_deleted.is_(False), Job.location.isnot(None), Job.location != "")
        .distinct()
        .order_by(Job.location.asc())
        .all()
    )

    employment_type_query = db.query(EmploymentType)
    if not include_all_employment_types:
        employment_type_query = (
            employment_type_query.join(
                JobEmploymentType,
                JobEmploymentType.employment_type_code == EmploymentType.code,
            )
            .join(Job, Job.id == JobEmploymentType.job_id)
            .filter(Job.is_deleted.is_(False))
            .distinct()
        )
    employment_types = employment_type_query.order_by(EmploymentType.sort_order).all()

    classification_rows = []
    if include_source_classifications:
        classification_rows = source_classification_catalog_query(db).all()
    source_classifications: list[SourceClassificationOption] = []
    seen_classification_ids: set[str] = set()
    current_path_id = None
    breadcrumb: list[str] = []
    for row in classification_rows:
        if row.id != current_path_id:
            current_path_id = row.id
            breadcrumb = []
        breadcrumb.append(row.label)
        if row.source_classification_id in seen_classification_ids:
            continue
        seen_classification_ids.add(row.source_classification_id)
        source_classifications.append(
            SourceClassificationOption(
                id=row.source_classification_id,
                label=row.label,
                source=row.source_site,
                path=" / ".join(breadcrumb),
            )
        )

    raw_locations = [loc[0] for loc in locations if loc[0]]

    return FilterOptionsResponse(
        locations=raw_locations,
        regions=REGION_ORDER,
        location_hierarchy=_build_location_hierarchy(raw_locations),
        employment_types=[
            EmploymentTypeOption(
                code=item.code,
                label=item.label,
                order=item.sort_order,
            )
            for item in employment_types
        ],
        source_classifications=source_classifications,
        industries=[],
    )
