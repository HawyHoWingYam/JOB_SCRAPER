import asyncio
from threading import Event

import httpx
import pytest
from fastapi import FastAPI

from app.api.ai import router as ai_router
from app.api.companies import router as companies_router
from app.api.jobs import router as jobs_router
from app.api.stats import router as stats_router
from app.database import get_db
from app.services.enrichment_run_service import EnrichmentRunService
from app.services.company_enrichment_run_service import CompanyEnrichmentRunService
from app.services.retrieval_service import RetrievalService


@pytest.mark.asyncio
@pytest.mark.parametrize("path", [
    "/api/stats/overview", "/api/ai/overview", "/api/jobs/search", "/api/jobs/search/facets",
    "/api/companies/enrichment-runs/current",
])
async def test_slow_corpus_statistics_do_not_block_other_requests(monkeypatch, path):
    started, release = Event(), Event()
    counts = dict.fromkeys(
        (
            "total_jobs", "enriched_jobs", "eligible_enriched_jobs",
            "ai_eligible_jobs", "ineligible_jobs", "pending_jobs",
            "manual_pending_jobs", "needs_job_description", "running_runs",
            "active_runs", "failed_jobs", "failed_items",
        ),
        0,
    )
    counts["last_completed_run"] = None

    def slow_statistics(*_args, **_kwargs):
        started.set()
        # Bound the wait so a blocking implementation fails without hanging.
        release.wait(timeout=0.5)
        if path.startswith("/api/companies/"):
            return None
        if path == "/api/jobs/search/facets":
            return {}
        if path == "/api/jobs/search":
            return {"jobs": [], "total": 0, "page": 1, "page_size": 20, "total_pages": 0}
        return counts

    monkeypatch.setattr(EnrichmentRunService, "get_job_queue_counts", slow_statistics)
    monkeypatch.setattr(EnrichmentRunService, "get_overview", slow_statistics)
    monkeypatch.setattr(RetrievalService, "search", slow_statistics)
    monkeypatch.setattr(RetrievalService, "facets", slow_statistics)
    monkeypatch.setattr(CompanyEnrichmentRunService, "get_current_run", slow_statistics)
    app = FastAPI()
    app.include_router(stats_router)
    app.include_router(ai_router)
    app.include_router(jobs_router, prefix="/api")
    app.include_router(companies_router, prefix="/api")
    app.dependency_overrides[get_db] = lambda: object()

    @app.get("/health")
    async def health():
        return {"status": "healthy"}

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        request = (client.post(path, json={"scope": {"layers": []}})
                   if path.startswith("/api/jobs/") else client.get(path))
        statistics = asyncio.create_task(request)
        try:
            assert await asyncio.to_thread(started.wait, 1)
            response = await client.get("/health")
            assert response.json() == {"status": "healthy"}
            assert not statistics.done(), "Statistics blocked an unrelated request"
        finally:
            release.set()
            assert (await statistics).status_code == 200
