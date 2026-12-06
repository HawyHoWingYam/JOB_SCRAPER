from __future__ import annotations

import logging
import time
from collections.abc import Sequence
from threading import Lock
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from meilisearch.errors import MeilisearchError

from app.job_intelligence.current_taxonomies.read_model import CurrentTaxonomyReadError
from app.models import Company, Job
from app.search.browser_page_query import prepare_browser_page_query
from app.search.csv_export import JOB_SEARCH_EXPORT_MAX_ROWS, JobSearchCsvExport
from app.search.embedding_contract import (
    EMBEDDING_MODEL_NAME,
    RANKED_RESULT_LIMIT,
)
from app.search.export_query import prepare_csv_export_query
from app.search.lexical_query import build_lexical_query
from app.search.meilisearch_service import (
    MeilisearchSyncService,
    OnnxEmbeddingProvider,
    _is_sqlite_session,
    get_meilisearch_service,
)
from app.search.semantic_query import (
    build_semantic_candidate_scope,
    extract_semantic_query_text,
)

logger = logging.getLogger(__name__)


def _build_default_query_embedding_model():
    return OnnxEmbeddingProvider(model_name=EMBEDDING_MODEL_NAME)


class QueryEmbeddingModelProvider:
    """Own one lazily initialized query embedding provider for the retrieval process."""

    def __init__(self, *, factory=_build_default_query_embedding_model):
        self.factory = factory
        self._model = None
        self._lock = Lock()

    def get(self):
        if self._model is not None:
            return self._model
        with self._lock:
            if self._model is None:
                started_at = time.perf_counter()
                self._model = self.factory()
                logger.info(
                    "Initialized query embedding provider model=%s duration_ms=%.1f",
                    EMBEDDING_MODEL_NAME,
                    (time.perf_counter() - started_at) * 1000,
                )
        return self._model


DEFAULT_QUERY_EMBEDDING_MODEL_PROVIDER = QueryEmbeddingModelProvider()


class RetrievalService:
    """Execute lexical, semantic, hybrid search, facets, and CSV export via Meilisearch + PG hydration."""

    def __init__(
        self,
        db,
        *,
        meilisearch_service: MeilisearchSyncService | None = None,
        query_embedding_model: Any | None = None,
        query_embedding_model_provider: QueryEmbeddingModelProvider | None = None,
    ):
        self.db = db
        self._explicit_meilisearch_service = meilisearch_service
        self.query_embedding_model = query_embedding_model
        self.query_embedding_model_provider = (
            query_embedding_model_provider or DEFAULT_QUERY_EMBEDDING_MODEL_PROVIDER
        )

    def _get_query_embedding_model(self):
        if self.query_embedding_model is None:
            self.query_embedding_model = self.query_embedding_model_provider.get()
        return self.query_embedding_model

    def _resolve_meilisearch_service(self) -> MeilisearchSyncService | None:
        if self._explicit_meilisearch_service is not None:
            return self._explicit_meilisearch_service
        if _is_sqlite_session(self.db):
            return None
        service = get_meilisearch_service()
        if service.is_available():
            return service
        return None

    def _encode_optional_query_vector(
        self,
        query_text: str,
    ) -> list[float] | None:
        if not query_text or self.query_embedding_model is None:
            return None
        model = self.query_embedding_model
        if hasattr(model, "embed_query"):
            return [float(v) for v in model.embed_query(query_text)]
        if hasattr(model, "encode"):
            return [
                float(v)
                for v in model.encode(query_text, normalize_embeddings=True)
            ]
        return None

    def _hydrate_jobs_in_order(
        self,
        hits: Sequence[dict[str, Any]],
        *,
        for_export: bool = False,
    ) -> list[tuple[Job, Company]]:
        if not hits:
            return []

        from app.api.jobs_routes.search import _source_attribute_load_options

        db_ids: list[UUID] = []
        raw_job_ids: list[str] = []
        for hit in hits:
            raw_db_id = hit.get("db_id")
            if raw_db_id:
                try:
                    db_ids.append(UUID(str(raw_db_id)))
                    continue
                except ValueError:
                    pass
            raw_job_id = hit.get("job_id") or hit.get("id")
            if raw_job_id:
                raw_job_ids.append(str(raw_job_id))

        base_query = (
            self.db.query(Job, Company)
            .join(Company, Job.company_id == Company.id)
            .filter(Job.is_deleted.is_(False))
        )
        if for_export:
            base_query = prepare_csv_export_query(base_query)
        else:
            base_query = prepare_browser_page_query(
                base_query.options(*_source_attribute_load_options())
            )

        rows: list[tuple[Job, Company]] = []
        if db_ids:
            rows.extend(base_query.filter(Job.id.in_(list(dict.fromkeys(db_ids)))).all())
        if raw_job_ids:
            rows.extend(
                base_query.filter(
                    Job.job_id.in_(list(dict.fromkeys(raw_job_ids)))
                ).all()
            )

        by_db_id = {str(job.id): (job, company) for job, company in rows}
        by_job_id = {job.job_id: (job, company) for job, company in rows}

        ordered: list[tuple[Job, Company]] = []
        seen_ids: set[UUID] = set()
        for hit in hits:
            pair = None
            raw_db_id = hit.get("db_id")
            if raw_db_id and str(raw_db_id) in by_db_id:
                pair = by_db_id[str(raw_db_id)]
            else:
                raw_job_id = hit.get("job_id") or hit.get("id")
                if raw_job_id and str(raw_job_id) in by_job_id:
                    pair = by_job_id[str(raw_job_id)]
            if pair is not None and pair[0].id not in seen_ids:
                seen_ids.add(pair[0].id)
                ordered.append(pair)
        return ordered

    def facets(self, request):
        retrieval_mode = getattr(request, "retrieval_mode", "lexical")
        meili = self._resolve_meilisearch_service()
        if meili is not None:
            try:
                return meili.build_facets_for_scope(
                    self.db,
                    request.scope,
                    retrieval_mode=retrieval_mode,
                )
            except CurrentTaxonomyReadError as exc:
                raise HTTPException(status_code=422, detail=exc.context) from exc
            except MeilisearchError as exc:
                if self._explicit_meilisearch_service is not None:
                    raise
                logger.warning(
                    "Meilisearch facets failed; falling back to SQL facets: %s", exc
                )

        from app.services.job_search_facets import JobSearchFacets

        facet_scope = request.scope
        if retrieval_mode in {"semantic", "hybrid"} and extract_semantic_query_text(
            request.scope
        ):
            facet_scope = build_semantic_candidate_scope(request.scope)
        return JobSearchFacets(self.db).build(facet_scope)

    def search(self, request, *, layer_summaries=None):
        from app.api import jobs as jobs_api

        retrieval_mode = getattr(request, "retrieval_mode", "lexical")
        if retrieval_mode not in {"lexical", "semantic", "hybrid"}:
            raise ValueError(f"Unsupported retrieval_mode: {retrieval_mode}")

        include_facets = getattr(request, "include_facets", True)
        fold_duplicates = getattr(request, "fold_duplicates", True)
        sort_by = getattr(request, "sort_by", "relevance") or "relevance"
        query_text = extract_semantic_query_text(request.scope)

        meili = self._resolve_meilisearch_service()
        if meili is not None:
            try:
                query_vector = (
                    self._encode_optional_query_vector(query_text)
                    if retrieval_mode in {"semantic", "hybrid"}
                    else None
                )
                use_fold_buffer = bool(
                    fold_duplicates
                    and isinstance(meili, MeilisearchSyncService)
                    and request.page == 1
                    and request.page_size < 100
                )
                extra_hits = 12 if use_fold_buffer else 0
                search_kwargs: dict[str, Any] = {
                    "retrieval_mode": retrieval_mode,
                    "page": request.page,
                    "page_size": request.page_size,
                    "include_facets": include_facets,
                    "query_vector": query_vector,
                }
                if sort_by != "relevance":
                    search_kwargs["sort_by"] = sort_by
                if extra_hits > 0:
                    search_kwargs["extra_hits"] = extra_hits

                search_result = meili.search_scope(
                    self.db,
                    request.scope,
                    **search_kwargs,
                )
                hydrated_rows = self._hydrate_jobs_in_order(
                    search_result.hits, for_export=False
                )
                fetch_target = (
                    min(request.page_size + extra_hits, 100)
                    if extra_hits > 0
                    else request.page_size
                )
                total = search_result.total
                if (
                    request.page == 1
                    and len(search_result.hits) < fetch_target
                    and len(hydrated_rows) < len(search_result.hits)
                ):
                    total = len(hydrated_rows)
                total = max(total, len(hydrated_rows))

                effective_mode = getattr(search_result, "effective_mode", None)
                if effective_mode is not None:
                    is_ranked = effective_mode in {"semantic", "hybrid"} and bool(
                        query_text
                    )
                else:
                    is_ranked = (
                        retrieval_mode in {"semantic", "hybrid"}
                        and bool(query_text)
                        and search_result.ranked_candidate_count is not None
                    )
                ranked_candidate_count = search_result.ranked_candidate_count
                if is_ranked and ranked_candidate_count is not None:
                    ranked_candidate_count = max(ranked_candidate_count, total)

                return jobs_api._build_search_response_from_results(
                    hydrated_rows,
                    total=total,
                    page=request.page,
                    page_size=request.page_size,
                    applied_scope=request.scope,
                    layer_summaries=layer_summaries,
                    facets=search_result.facets,
                    db=self.db,
                    result_kind="ranked" if is_ranked else "exhaustive",
                    result_limit=RANKED_RESULT_LIMIT if is_ranked else None,
                    ranked_candidate_count=ranked_candidate_count if is_ranked else None,
                    fold_duplicates=fold_duplicates,
                )
            except CurrentTaxonomyReadError as exc:
                raise HTTPException(status_code=422, detail=exc.context) from exc
            except MeilisearchError as exc:
                if self._explicit_meilisearch_service is not None:
                    raise
                logger.warning(
                    "Meilisearch search failed; falling back to SQL search: %s", exc
                )

        # Graceful SQL fallback ONLY when Meilisearch is disconnected/unconfigured
        # (e.g. isolated SQLite unit tests).
        if retrieval_mode == "lexical" or not query_text:
            query = build_lexical_query(self.db, request.scope)
            response_kwargs: dict[str, Any] = {
                "page": request.page,
                "page_size": request.page_size,
                "applied_scope": request.scope,
                "layer_summaries": layer_summaries,
                "include_facets": include_facets,
                "preserve_query_order": False,
                "facets_override": None,
                "fold_duplicates": fold_duplicates,
            }
            if sort_by != "relevance":
                response_kwargs["sort_by"] = sort_by
            return jobs_api._build_search_response(
                query,
                **response_kwargs,
            )

        from app.search.deterministic_order import apply_deterministic_lexical_order
        from app.services.job_search_facets import JobSearchFacets

        candidate_scope = request.scope
        candidate_query = apply_deterministic_lexical_order(
            prepare_browser_page_query(build_lexical_query(self.db, candidate_scope)),
            sort_by=sort_by,
        )
        ranked_rows = candidate_query.limit(RANKED_RESULT_LIMIT).all()
        offset = (request.page - 1) * request.page_size
        return jobs_api._build_search_response_from_results(
            ranked_rows[offset : offset + request.page_size],
            total=len(ranked_rows),
            page=request.page,
            page_size=request.page_size,
            applied_scope=request.scope,
            layer_summaries=layer_summaries,
            facets=(
                JobSearchFacets(self.db).build(
                    build_semantic_candidate_scope(request.scope)
                )
                if include_facets
                else None
            ),
            db=self.db,
            result_kind="ranked",
            result_limit=RANKED_RESULT_LIMIT,
            ranked_candidate_count=len(ranked_rows),
            fold_duplicates=fold_duplicates,
        )

    def export_csv(self, request) -> JobSearchCsvExport:
        from app.api import jobs as jobs_api

        rows = self._collect_export_rows(request)
        jobs_api._validate_export_row_limit(len(rows))
        return JobSearchCsvExport(jobs_api._serialize_export_rows(rows), len(rows))

    def _collect_export_rows(self, request):
        from app.api import jobs as jobs_api

        retrieval_mode = getattr(request, "retrieval_mode", "lexical")
        if retrieval_mode not in {"lexical", "semantic", "hybrid"}:
            raise ValueError(f"Unsupported retrieval_mode: {retrieval_mode}")

        sort_by = getattr(request, "sort_by", "relevance") or "relevance"
        query_text = extract_semantic_query_text(request.scope)
        meili = self._resolve_meilisearch_service()
        if meili is not None:
            try:
                query_vector = (
                    self._encode_optional_query_vector(query_text)
                    if retrieval_mode in {"semantic", "hybrid"}
                    else None
                )
                collect_kwargs: dict[str, Any] = {
                    "retrieval_mode": retrieval_mode,
                    "max_rows": JOB_SEARCH_EXPORT_MAX_ROWS,
                    "query_vector": query_vector,
                }
                if sort_by != "relevance":
                    collect_kwargs["sort_by"] = sort_by
                hits, total = meili.collect_scope_hits(
                    self.db,
                    request.scope,
                    **collect_kwargs,
                )
                jobs_api._validate_export_row_limit(total)
                hydrated_rows = self._hydrate_jobs_in_order(hits, for_export=True)
                jobs_api._validate_export_row_limit(len(hydrated_rows))
                return jobs_api._build_export_rows_from_results(
                    hydrated_rows, db=self.db
                )
            except CurrentTaxonomyReadError as exc:
                raise HTTPException(status_code=422, detail=exc.context) from exc
            except MeilisearchError as exc:
                if self._explicit_meilisearch_service is not None:
                    raise
                logger.warning(
                    "Meilisearch CSV export failed; falling back to SQL export: %s",
                    exc,
                )

        if retrieval_mode == "lexical" or not query_text:
            query = build_lexical_query(self.db, request.scope)
            jobs_api._validate_export_row_limit(query.order_by(None).count())
            if sort_by == "relevance":
                return jobs_api._build_export_rows(query)
            return jobs_api._build_export_rows(query, sort_by=sort_by)

        from app.search.deterministic_order import apply_deterministic_lexical_order

        candidate_scope = request.scope
        candidate_query = apply_deterministic_lexical_order(
            prepare_csv_export_query(build_lexical_query(self.db, candidate_scope)),
            sort_by=sort_by,
        )
        ranked_rows = candidate_query.limit(RANKED_RESULT_LIMIT).all()
        jobs_api._validate_export_row_limit(len(ranked_rows))
        return jobs_api._build_export_rows_from_results(ranked_rows, db=self.db)
