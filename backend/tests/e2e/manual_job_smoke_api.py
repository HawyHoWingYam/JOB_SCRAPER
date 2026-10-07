"""Isolated real-ML API for manualJobWorkflow.spec.js.

Run in the ML image against an empty PostgreSQL *_test database, with the
backend source mounted at /app. VITE_PROXY_TARGET must point to this API.
Only the sandbox database and uniquely prefixed Redis keys are modified.
"""
from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
import sys
from uuid import uuid4

from fastapi import FastAPI
import redis
from sqlalchemy import inspect, text
from sqlalchemy.engine import make_url
import uvicorn


def create_app(*, service_name="manual-job-smoke-api"):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
    from app.config import settings

    if not (make_url(settings.database_url).database or "").endswith("_test"):
        raise RuntimeError("Manual Job smoke API requires a dedicated *_test database")
    settings.retrieval_api_url = "http://127.0.0.1:8011"

    from app.api.jobs import router as jobs_router
    from app.api.companies import router as companies_router
    from app.api.retrieval import router as retrieval_router
    from app.api.internal_recommendations import get_similar_jobs_internal
    from app.database import Base, SessionLocal, engine
    from app.job_intelligence.source_attributes import EMPLOYMENT_TYPE_SEEDS
    from app.messaging.outbox_publisher import OutboxPublisher
    from app.messaging.redis_stream_bus import RedisStreamBus
    from app.messaging.topics import (
        STREAM_JOB_LIFECYCLE,
        STREAM_JOB_INTELLIGENCE_PROJECTIONS,
        STREAM_JOB_EMBEDDING,
    )
    from app.models import Company, Job
    from app.models.source_job_attributes import EmploymentType, JobEmploymentType
    from app.workers.run_embedding_worker import EmbeddingWorkerService
    from manual_job_test_support import PrefixedRedis

    @asynccontextmanager
    async def lifespan(_app):
        if inspect(engine).get_table_names():
            raise RuntimeError("Smoke API requires an empty test database")
        with engine.begin() as connection:
            connection.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
            connection.execute(text("CREATE EXTENSION IF NOT EXISTS pg_trgm"))
        Base.metadata.create_all(engine)
        with SessionLocal() as db:
            db.add_all(
                EmploymentType(code=code, label=label, sort_order=order)
                for code, label, order in EMPLOYMENT_TYPE_SEEDS
            )
            company = Company(
                company_id="smoke-company",
                source_site="jobsdb",
                source_company_id="smoke-company",
                name="Smoke Existing Company",
            )
            db.add(company)
            db.flush()
            control = Job(
                job_id="smoke-collected",
                source_site="jobsdb",
                source_job_id="smoke-collected",
                company_id=company.id,
                title="Collected Control",
                description="Build Python platforms",
            )
            db.add(control)
            db.flush()
            db.add_all(
                JobEmploymentType(
                    job_id=control.id,
                    employment_type_code=code,
                    evidence_label_ids=[],
                    provenance={},
                )
                for code, _label, _order in EMPLOYMENT_TYPE_SEEDS
            )
            db.commit()
        connection = redis.Redis.from_url(settings.redis_url, decode_responses=True)
        prefix = f"manual-browser-test:{uuid4()}:"
        app.state.redis_prefix = prefix
        bus = RedisStreamBus(PrefixedRedis(connection, prefix))
        publisher = OutboxPublisher(stream_bus=bus)
        worker = EmbeddingWorkerService(bus=bus, outbox_publisher=publisher)

        def tick():
            with SessionLocal() as db:
                result = publisher.publish_pending_batch(db)
                if result.failed_count:
                    raise RuntimeError("Smoke outbox publication failed")
            asyncio.run(worker.run_once())

        stopped = asyncio.Event()

        async def work():
            while not stopped.is_set():
                await asyncio.to_thread(tick)
                await asyncio.sleep(0.25)

        task = asyncio.create_task(work())
        try:
            yield
        finally:
            stopped.set()
            await task
            connection.delete(
                *(
                    prefix + topic
                    for topic in (
                        STREAM_JOB_LIFECYCLE,
                        STREAM_JOB_INTELLIGENCE_PROJECTIONS,
                        STREAM_JOB_EMBEDDING,
                    )
                )
            )
            connection.close()
            engine.dispose()

    app = FastAPI(lifespan=lifespan)
    app.include_router(jobs_router, prefix="/api")
    app.include_router(companies_router, prefix="/api")
    app.include_router(retrieval_router, prefix="/api")
    app.add_api_route(
        "/api/jobs/{job_id}/similar", get_similar_jobs_internal, methods=["GET"]
    )

    @app.get("/api/capabilities")
    def capabilities():
        return {
            "search": {"semantic": {"available": True}, "hybrid": {"available": True}},
            "recommendations": {"similar_jobs": {"available": True}},
        }

    @app.get("/health")
    def health():
        return {"status": "healthy", "service": service_name}

    return app


if __name__ == "__main__":
    uvicorn.run(create_app(), host="0.0.0.0", port=8011)
