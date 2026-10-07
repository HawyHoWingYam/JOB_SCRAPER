"""Manual AI concurrency canary with real API, PostgreSQL, Redis and worker.

Only external extraction is replaced. Requires an empty owned *_test database;
never clears a database. Test controls exist only in this isolated application.
"""

import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
import sys
from threading import Event
from uuid import uuid4

from fastapi import FastAPI
import redis
from sqlalchemy import inspect, text
from sqlalchemy.engine import make_url
import uvicorn


def create_app():
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
    from app.config import settings

    if not (make_url(settings.database_url).database or "").endswith("_test"):
        raise RuntimeError("Manual AI smoke API requires a dedicated *_test database")

    from app.api import ai as ai_api, companies as companies_api, jobs as jobs_api, stats as stats_api
    from app.api.internal_recommendations import get_similar_jobs_internal
    from app.database import Base, SessionLocal, engine
    from app.job_intelligence.source_attributes import (
        EMPLOYMENT_TYPE_SEEDS, SourceJobAttributeEvidence, SourceJobAttributes,
    )
    from app.messaging.outbox_publisher import OutboxPublisher
    from app.messaging.redis_stream_bus import RedisStreamBus
    from app.messaging.topics import (
        STREAM_JOB_LIFECYCLE, STREAM_CRAWL_PROGRESS,
        STREAM_JOB_INTELLIGENCE_PROJECTIONS, STREAM_JOB_EMBEDDING,
    )
    from app.models.current_taxonomy import (
        CurrentJobSkillAssignment, CurrentJobSkillMention, CurrentTaxonomyNodeRecord,
    )
    from app.models import Company
    from app.models.event_outbox import EventOutbox
    from app.models.manual_job import ManualJobEvidence
    from app.models.related_jobs_snapshot import JobRelatedJobsSnapshot
    from app.models.source_job_attributes import EmploymentType
    from app.repositories.job_repository import JobRepository
    from app.services import ai_enrichment_service
    from app.workers.run_enrichment_worker import EnrichmentWorkerService
    from manual_job_test_support import PrefixedRedis

    release = Event()
    inputs = []

    class ControlledExtractor:
        async def extract(self, **values):
            inputs.append({"title": values["title"], "description": values["description"]})
            if len(inputs) == 1 and not await asyncio.to_thread(release.wait, 90):
                raise RuntimeError("Canary did not release the first provider response")
            kubernetes = "Kubernetes" in values["description"]
            name = "Kubernetes" if kubernetes else "Python"
            code = "platform.kubernetes" if kubernetes else "backend.python"
            return {
                "summary": f"Current {name} platform role.",
                "skills": [{
                    "name": name, "disposition": "match_existing",
                    "existing_skill": code, "evidence": f"Requires {name}",
                }],
                "confidence": 0.8,
                "experience": {
                    "experience_level": "mid_level", "experience_min_years": 2,
                    "experience_max_years": 4, "summary": "Two to four years",
                    "evidence": ["Description requires platform experience"],
                },
                "related_jobs": [],
            }

    ai_api.ensure_profile_runtime_ready = lambda _scope: None
    ai_enrichment_service.get_job_insight_extractor = lambda: ControlledExtractor()
    ai_enrichment_service.get_llm_status = lambda _scope: {
        "active_provider": "canary", "active_model": "deterministic",
    }
    connection = redis.Redis.from_url(settings.redis_url, decode_responses=True)
    prefix = f"manual-ai-browser-test:{uuid4()}:"
    bus = RedisStreamBus(PrefixedRedis(connection, prefix))
    publisher = OutboxPublisher(stream_bus=bus)
    ai_api.OutboxPublisher = lambda: publisher

    @asynccontextmanager
    async def lifespan(_app):
        if inspect(engine).get_table_names():
            raise RuntimeError("Manual AI smoke API requires an empty test database")
        with engine.begin() as db_connection:
            db_connection.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
            db_connection.execute(text("CREATE EXTENSION IF NOT EXISTS pg_trgm"))
        Base.metadata.create_all(engine)
        with SessionLocal() as db:
            db.add_all(
                EmploymentType(code=code, label=label, sort_order=order)
                for code, label, order in EMPLOYMENT_TYPE_SEEDS
            )
            db.add_all(
                CurrentTaxonomyNodeRecord(
                    taxonomy="skill", code=code, level="skill", labels={"en": name},
                    sort_order=order, is_active=True, is_assignable=True,
                )
                for order, (code, name) in enumerate([
                    ("backend.python", "Python"), ("platform.kubernetes", "Kubernetes"),
                ])
            )
            db.commit()
        worker = EnrichmentWorkerService(
            bus=bus, outbox_publisher=publisher,
            enrichment_service=ai_enrichment_service.AIEnrichmentService(),
        )
        stopped = asyncio.Event()

        async def work():
            while not stopped.is_set():
                await asyncio.to_thread(lambda: asyncio.run(worker.run_once()))
                await asyncio.sleep(0.05)

        task = asyncio.create_task(work())
        try:
            yield
        finally:
            release.set()
            stopped.set()
            await task
            connection.delete(*(prefix + topic for topic in (
                STREAM_JOB_LIFECYCLE, STREAM_CRAWL_PROGRESS,
                STREAM_JOB_INTELLIGENCE_PROJECTIONS, STREAM_JOB_EMBEDDING,
            )))
            connection.close()
            engine.dispose()

    app = FastAPI(lifespan=lifespan)
    app.include_router(jobs_api.router, prefix="/api")
    app.include_router(companies_api.router, prefix="/api")
    app.include_router(ai_api.router)
    app.include_router(stats_api.router)
    app.add_api_route("/api/jobs/{job_id}/similar", get_similar_jobs_internal, methods=["GET"])

    @app.get("/api/test/manual-ai")
    def state(job_id: str | None = None):
        with SessionLocal() as db:
            evidence_query = db.query(ManualJobEvidence)
            snapshot_query = db.query(JobRelatedJobsSnapshot)
            assignment_query = db.query(CurrentJobSkillAssignment)
            if job_id:
                evidence_query = evidence_query.filter_by(job_id=job_id)
                snapshot_query = snapshot_query.filter_by(source_job_id=job_id)
                assignment_query = assignment_query.filter_by(job_id=job_id)
            evidence = evidence_query.first()
            snapshot = snapshot_query.first()
            assignments = assignment_query.all()
            return {
                "redis_prefix": prefix,
                "inputs": inputs,
                "evidence_hash": evidence.evidence_hash if evidence else None,
                "enriched_hash": evidence.enriched_evidence_hash if evidence else None,
                "snapshot_hash": snapshot.source_evidence_hash if snapshot else None,
                "skills": [{"code": row.skill_code, "provenance": row.provenance}
                           for row in assignments],
                "mention_count": db.query(CurrentJobSkillMention).count(),
                "success_events": db.query(EventOutbox).filter_by(event_type="job.enriched").count(),
                "event_count": db.query(EventOutbox).count(),
                "unpublished_events": db.query(EventOutbox).filter(EventOutbox.status != "published").count(),
            }

    @app.post("/api/test/manual-ai/source-fixture")
    def source_fixture():
        with SessionLocal() as db:
            identity = f"manual-readiness-source:{uuid4()}"
            company = Company(company_id=identity, source_site="jobsdb", name="Readiness Source Company")
            db.add(company)
            db.flush()
            job, _ = JobRepository().upsert_source_job(db, {
                "job_id": identity, "source_site": "jobsdb", "source_job_id": identity,
                "company_id": company.id, "title": "Collected readiness control",
                "description": "Build reliable Python platforms",
            }, auto_commit=False)
            SourceJobAttributes(db).project(job.id, SourceJobAttributeEvidence(
                source_site="jobsdb", classification_paths=(), employment_labels=(),
            ))
            db.commit()
            return {"id": str(job.id), "title": job.title}

    @app.post("/api/test/manual-ai/release")
    def release_provider():
        release.set()
        return {"released": True}

    @app.get("/api/capabilities")
    def capabilities():
        return {
            "search": {"semantic": {"available": False}, "hybrid": {"available": False}},
            "recommendations": {"similar_jobs": {"available": True}},
        }

    @app.get("/health")
    def health():
        return {"status": "healthy", "service": "manual-ai-smoke-api"}

    return app


if __name__ == "__main__":
    uvicorn.run(create_app(), host="0.0.0.0", port=8013)
