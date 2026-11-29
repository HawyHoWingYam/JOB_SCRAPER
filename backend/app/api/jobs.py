"""Thin aggregator and compatibility facade for /api/jobs routes."""

from __future__ import annotations

from fastapi import APIRouter

from app.api.jobs_routes.detail import get_job, router as detail_router
from app.api.jobs_routes.export import (
    JOB_SEARCH_EXPORT_FIELDNAMES,
    _build_csv_export_response,
    _build_export_rows,
    _build_export_rows_from_results,
    _build_original_job_url,
    _csv_export_response,
    _export_lexical_scope,
    _export_retrieval_scope,
    _export_via_retrieval_api,
    _serialize_export_rows,
    _strip_html_text,
    _validate_export_row_limit,
    export_jobs_search_scope,
    router as export_router,
)
from app.api.jobs_routes.manual import (
    _execute_manual_job_mutation,
    create_job,
    create_manual_job,
    router as manual_router,
    update_manual_job,
)
from app.api.jobs_routes.search import (
    SOURCE_SITE_LABELS,
    _apply_scope_filters,
    _apply_structured_filters,
    _build_experience_query_window,
    _build_job_experience_window,
    _build_job_id_query_from_scope,
    _build_legacy_scope,
    _build_location_hierarchy,
    _build_query_from_scope,
    _build_search_response,
    _build_search_response_from_results,
    _experience_windows_overlap_clause,
    _location_matches_district,
    _location_matches_region,
    _normalize_code_list,
    _recognized_non_other_location,
    _search_via_retrieval_api,
    _source_attribute_load_options,
    _summarize_layer,
    _validate_scope_expressions,
    execute_search_page,
    get_filter_options,
    list_jobs,
    parse_search_tokens,
    router as search_router,
    search_job_facets,
    search_jobs,
    search_jobs_post,
)
from app.schemas.job_search import JobSearchResponse
from app.services.job_detail_read_service import compose_current_job_detail
from app.services.manual_job_intake import ManualJobIntake
from app.services.retrieval_client import RetrievalClient
from app.services.retrieval_service import RetrievalService

router = APIRouter(tags=["jobs"])

# Route order is critical: mount detail_router (GET "/{job_id}") LAST so it
# never shadows GET "/search" or GET "/filters".
router.include_router(search_router, prefix="/jobs")
router.include_router(export_router, prefix="/jobs")
router.include_router(manual_router, prefix="/jobs")
router.include_router(detail_router, prefix="/jobs")

__all__ = [
    "JOB_SEARCH_EXPORT_FIELDNAMES",
    "JobSearchResponse",
    "ManualJobIntake",
    "RetrievalClient",
    "RetrievalService",
    "SOURCE_SITE_LABELS",
    "_apply_scope_filters",
    "_apply_structured_filters",
    "_build_csv_export_response",
    "_build_experience_query_window",
    "_build_export_rows",
    "_build_export_rows_from_results",
    "_build_job_experience_window",
    "_build_job_id_query_from_scope",
    "_build_legacy_scope",
    "_build_location_hierarchy",
    "_build_original_job_url",
    "_build_query_from_scope",
    "_build_search_response",
    "_build_search_response_from_results",
    "_csv_export_response",
    "_execute_manual_job_mutation",
    "_experience_windows_overlap_clause",
    "_export_lexical_scope",
    "_export_retrieval_scope",
    "_export_via_retrieval_api",
    "_location_matches_district",
    "_location_matches_region",
    "_normalize_code_list",
    "_recognized_non_other_location",
    "_search_via_retrieval_api",
    "_serialize_export_rows",
    "_source_attribute_load_options",
    "_strip_html_text",
    "_summarize_layer",
    "_validate_export_row_limit",
    "_validate_scope_expressions",
    "compose_current_job_detail",
    "create_job",
    "create_manual_job",
    "execute_search_page",
    "export_jobs_search_scope",
    "get_filter_options",
    "get_job",
    "list_jobs",
    "parse_search_tokens",
    "router",
    "search_job_facets",
    "search_jobs",
    "search_jobs_post",
    "update_manual_job",
]
