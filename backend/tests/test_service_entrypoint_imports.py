from __future__ import annotations

import importlib
from pathlib import Path
import sys
from uuid import UUID, uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from app.api import jobs as jobs_api
from app.api import recommendations as recommendations_api
from app.database import get_db
from app.main import app as main_app
from app.schemas.job_search import JobSearchResponse
from app.search.csv_export import JobSearchCsvExport
from app.services import runtime_capabilities_service

REPO_ROOT = Path(__file__).resolve().parents[2]


@pytest.mark.parametrize(
    "module_name",
    [
        "app.retrieval_main",
        "app.recommendation_main",
        "app.api.crawl_admin",
        "app.services.scrapyd_client",
        "app.services.crawl_run_projection_service",
        "app.repositories.crawl_run_repository",
        "app.sources.offertoday.research",
        "app.messaging.redis_stream_bus",
        "app.messaging.outbox_publisher",
        "app.services.startup_recovery_service",
        "app.services.crawl_job_execution_launcher",
        "app.services.scheduler_service",
        "app.services.headed_crawl_runtime",
        "app.workers.run_ingest_worker",
        "app.workers.run_enrichment_worker",
        "app.workers.run_scheduler_worker",
    ],
)
def test_retired_microservices_scrapyd_and_in_app_research_modules_are_removed(
    module_name: str,
) -> None:
    with pytest.raises(ModuleNotFoundError):
        importlib.import_module(module_name)


def _iter_flattened_routes(routes, prefix: str = ""):
    for route in routes:
        original_router = getattr(route, "original_router", None)
        include_context = getattr(route, "include_context", None)
        if original_router is not None and include_context is not None:
            sub_prefix = prefix + (getattr(include_context, "prefix", "") or "")
            yield from _iter_flattened_routes(original_router.routes, sub_prefix)
            continue
        route_path = getattr(route, "path", None)
        if route_path is not None:
            yield prefix + route_path, getattr(route, "methods", set()) or set()


def test_main_app_mounts_in_process_retrieval_and_recommendations_without_crawl_admin() -> (
    None
):
    route_paths = {path for path, _methods in _iter_flattened_routes(main_app.routes)}

    assert "/api/internal/jobs/search" in route_paths
    assert "/api/internal/jobs/search/export" in route_paths
    assert "/api/internal/jobs/{job_id}/similar" in route_paths
    assert "/api/internal/recommendations/jobs" in route_paths
    assert "/api/jobs/{job_id}/similar" in route_paths
    assert "/api/recommendations/jobs" in route_paths
    assert not any(path.startswith("/api/crawl-admin") for path in route_paths)


def test_jobs_router_mounts_static_routes_before_dynamic_job_id() -> None:
    get_paths = [
        path
        for path, methods in _iter_flattened_routes(jobs_api.router.routes)
        if "GET" in methods
    ]

    assert "/jobs/search" in get_paths
    assert "/jobs/filters" in get_paths
    assert "/jobs/{job_id}" in get_paths
    assert get_paths.index("/jobs/search") < get_paths.index("/jobs/{job_id}")
    assert get_paths.index("/jobs/filters") < get_paths.index("/jobs/{job_id}")


def test_runtime_capabilities_report_in_process_search_and_recommendations(
    monkeypatch,
) -> None:
    monkeypatch.setattr(
        runtime_capabilities_service.settings, "retrieval_api_url", None
    )
    monkeypatch.setattr(
        runtime_capabilities_service.settings, "recommendation_api_url", None
    )
    monkeypatch.setattr(
        runtime_capabilities_service,
        "_runtime_status",
        lambda _scope: {"available": False},
    )
    monkeypatch.setattr(
        runtime_capabilities_service,
        "get_prefect_runtime_status",
        lambda: {
            "engine": "prefect",
            "enabled": True,
            "available": True,
            "running": True,
            "status": "running",
            "api_url": "http://127.0.0.1:4200/api",
            "ui_url": "http://127.0.0.1:4200",
            "work_pools": {
                "default": {"name": "default", "available": True, "status": "ready"},
                "crawler": {"name": "crawler", "available": False, "status": "not_ready"},
            },
            "reason": None,
        },
    )
    monkeypatch.setattr(
        runtime_capabilities_service,
        "_source_capabilities",
        dict,
    )
    monkeypatch.setattr(
        runtime_capabilities_service,
        "_probe_meilisearch_health",
        lambda: {
            "available": True,
            "configured": True,
            "url": "http://127.0.0.1:7700",
            "index_name": "jobs",
            "embedding_backend": "gemini",
            "vector_support": True,
            "reason": None,
        },
    )

    capabilities = runtime_capabilities_service.build_runtime_capabilities()

    assert capabilities["search"]["semantic"]["available"] is True
    assert capabilities["search"]["semantic"]["reason"] is None
    assert capabilities["search"]["hybrid"]["available"] is True
    assert capabilities["search"]["hybrid"]["reason"] is None
    assert capabilities["search"]["export"]["semantic"]["available"] is True
    assert capabilities["search"]["export"]["hybrid"]["available"] is True
    assert capabilities["recommendations"]["similar_jobs"]["available"] is True
    assert capabilities["recommendations"]["similar_jobs"]["reason"] is None


def test_recommendations_endpoints_execute_related_jobs_service_in_process(
    monkeypatch,
) -> None:
    source_id = uuid4()
    target_id = uuid4()
    captured: list[tuple[UUID, int]] = []

    class FakeRelatedJobsService:
        def __init__(self, db) -> None:
            self.db = db

        def recommend_for_job(self, job_id: UUID, *, limit: int = 5):
            captured.append((job_id, limit))
            return {
                "result_source": "similarity",
                "recommendations": [
                    {
                        "id": target_id,
                        "job_id": "jobsdb-related-1",
                        "origin": "jobsdb",
                        "title": "Backend Engineer",
                        "company_name": "Acme",
                        "location": "Central",
                        "employment_types": [],
                        "posted_date": None,
                        "reason": "Shared Python stack",
                    }
                ],
            }

    monkeypatch.setattr(
        recommendations_api, "RelatedJobsService", FakeRelatedJobsService
    )

    test_app = FastAPI()
    test_app.include_router(recommendations_api.router, prefix="/api")
    test_app.dependency_overrides[get_db] = lambda: object()

    client = TestClient(test_app)
    similar_resp = client.get(f"/api/jobs/{source_id}/similar?limit=3")
    rec_resp = client.get(f"/api/recommendations/jobs?job_id={source_id}&limit=4")

    assert similar_resp.status_code == 200
    assert similar_resp.json()["source_job_id"] == str(source_id)
    assert similar_resp.json()["result_source"] == "similarity"
    assert len(similar_resp.json()["recommendations"]) == 1
    assert rec_resp.status_code == 200
    assert captured == [(source_id, 3), (source_id, 4)]


@pytest.mark.parametrize("mode", ["semantic", "hybrid"])
def test_jobs_search_and_export_execute_retrieval_service_in_process(
    monkeypatch,
    mode: str,
) -> None:
    captured: list[tuple[str, str]] = []

    class FakeRetrievalService:
        def __init__(self, db) -> None:
            self.db = db

        def search(self, request, *, layer_summaries=None):
            captured.append(("search", request.retrieval_mode))
            return JobSearchResponse(
                jobs=[],
                total=0,
                page=1,
                page_size=20,
                total_pages=0,
                result_kind="ranked",
                result_limit=1000,
                ranked_candidate_count=0,
                applied_scope=request.scope,
                layer_summaries=layer_summaries,
            )

        def export_csv(self, request) -> JobSearchCsvExport:
            captured.append(("export", request.retrieval_mode))
            return JobSearchCsvExport("job_id,title\n", 0)

    monkeypatch.setattr(jobs_api, "RetrievalService", FakeRetrievalService)

    test_app = FastAPI()
    test_app.include_router(jobs_api.router, prefix="/api")
    test_app.dependency_overrides[get_db] = lambda: object()

    client = TestClient(test_app)
    payload = {"scope": {"layers": []}, "retrieval_mode": mode}
    search_resp = client.post("/api/jobs/search", json=payload)
    export_resp = client.post("/api/jobs/search/export", json=payload)

    assert search_resp.status_code == 200
    assert export_resp.status_code == 200
    assert export_resp.headers["x-export-row-count"] == "0"
    assert captured == [("search", mode), ("export", mode)]


def test_relocated_offertoday_research_package_and_scripts_import_cleanly() -> None:
    if str(REPO_ROOT) not in sys.path:
        sys.path.insert(0, str(REPO_ROOT))

    artifacts = importlib.import_module("research.offertoday.artifacts")
    research_script = importlib.import_module("scripts.offertoday_research")
    census_script = importlib.import_module("scripts.offertoday_research_census")

    assert "research/offertoday" in artifacts.DEFAULT_RELEVANT_SOURCE_PATHS
    assert hasattr(research_script, "main")
    assert hasattr(census_script, "build_parser")
