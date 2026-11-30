"""Source AI race/retry canary with real PostgreSQL, Redis and ML workers.

Only external insight extraction is controlled. Requires an empty owned *_test
DB; test routes invoke production repair and never clear existing databases.
"""
from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
import sys
from threading import Event
from uuid import uuid4

from fastapi import FastAPI
import redis
from sqlalchemy import func, inspect, text
from sqlalchemy.engine import make_url
import uvicorn


def create_app():
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
    from app.config import settings

    if not (make_url(settings.database_url).database or "").endswith("_test"):
        raise RuntimeError("Source AI smoke API requires a dedicated *_test database")

    from app.api import ai as ai_api, companies as companies_api, jobs as jobs_api
    from app.api.internal_recommendations import get_similar_jobs_internal
    from app.database import Base, SessionLocal, engine
    from app.job_intelligence.enrichment_evidence import JobEnrichmentEvidence
    from app.job_intelligence.source_attributes import (
        EMPLOYMENT_TYPE_SEEDS,
        SourceJobAttributeEvidence,
        SourceJobAttributes,
    )
    from app.messaging.outbox_publisher import OutboxPublisher
    from app.messaging.redis_stream_bus import RedisStreamBus
    from app.messaging.topics import (
        STREAM_JOB_LIFECYCLE,
        STREAM_CRAWL_PROGRESS,
        STREAM_JOB_INTELLIGENCE_PROJECTIONS,
        STREAM_JOB_EMBEDDING,
    )
    from app.models import Company, Job
    from app.models.current_taxonomy import (
        CurrentJobSkillAssignment,
        CurrentJobSkillMention,
        CurrentTaxonomyNodeRecord,
    )
    from app.models.event_outbox import EventOutbox
    from app.models.job_embedding import JobEmbedding
    from app.models.related_jobs_snapshot import JobRelatedJobsSnapshot
    from app.models.source_job_attributes import EmploymentType
    from app.repositories.job_repository import JobRepository
    from app.services import ai_enrichment_service
    from app.services.embedding_document_builder import EmbeddingDocumentBuilder
    from app.services.jobsdb_detail_repair_service import JobsDBDetailRepairService
    from app.workers.run_embedding_worker import EmbeddingWorkerService
    from app.workers.run_enrichment_worker import EnrichmentWorkerService
    from manual_job_test_support import PrefixedRedis

    release = Event()
    inputs = []
    identities = {}

    def evidence():
        return SourceJobAttributeEvidence(
            source_site="jobsdb",
            classification_paths=(),
            employment_labels=(),
        )

    class ControlledExtractor:
        async def extract(self, **values):
            inputs.append(
                {
                    "title": values["title"],
                    "description": values["description"],
                    "candidate_count": len(values["related_jobs_candidates"]),
                }
            )
            if len(inputs) == 1 and not await asyncio.to_thread(release.wait, 90):
                raise RuntimeError("Canary did not release the first provider response")
            name = "Kubernetes" if "Kubernetes" in values["description"] else "Python"
            code = "platform.kubernetes" if name == "Kubernetes" else "backend.python"
            return {
                "summary": f"Current {name} source role.",
                "skills": [
                    {
                        "name": name,
                        "disposition": "match_existing",
                        "existing_skill": code,
                        "evidence": f"Requires {name}",
                    }
                ],
                "confidence": 0.8,
                "experience": {
                    "experience_level": "mid_level",
                    "experience_min_years": 2,
                    "experience_max_years": 4,
                    "summary": "Two to four years",
                    "evidence": [f"Description requires {name}"],
                },
                "related_jobs": [
                    {
                        "job_id": str(values["related_jobs_candidates"][0]["id"]),
                        "reason": f"Current {name} responsibilities",
                    }
                ]
                if values["related_jobs_candidates"]
                else [],
            }

    ai_api.ensure_profile_runtime_ready = lambda _scope: None
    ai_enrichment_service.get_job_insight_extractor = lambda: ControlledExtractor()
    ai_enrichment_service.get_llm_status = lambda _scope: {
        "active_provider": "canary",
        "active_model": "deterministic",
    }
    connection = redis.Redis.from_url(settings.redis_url, decode_responses=True)
    prefix = f"source-ai-browser-test:{uuid4()}:"
    bus = RedisStreamBus(PrefixedRedis(connection, prefix))
    publisher = OutboxPublisher(stream_bus=bus)
    ai_api.OutboxPublisher = lambda: publisher

    @asynccontextmanager
    async def lifespan(_app):
        if inspect(engine).get_table_names():
            raise RuntimeError("Source AI smoke API requires an empty test database")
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
                    taxonomy="skill",
                    code=code,
                    level="skill",
                    labels={"en": name},
                    sort_order=order,
                    is_active=True,
                    is_assignable=True,
                )
                for order, (code, name) in enumerate(
                    [
                        ("backend.python", "Python"),
                        ("platform.kubernetes", "Kubernetes"),
                    ]
                )
            )
            company = Company(
                company_id="source-ai-company",
                source_site="jobsdb",
                source_company_id="source-ai-company",
                name="Source AI Canary Company",
            )
            db.add(company)
            db.flush()
            for kind, title, description in (
                (
                    "source",
                    "Source AI Platform Engineer",
                    "Build reliable Python platforms",
                ),
                (
                    "target",
                    "Kubernetes Platform Peer",
                    "Operate Kubernetes clusters and Python platforms",
                ),
            ):
                job, _ = JobRepository().upsert_source_job(
                    db,
                    {
                        "job_id": f"source-ai-{kind}",
                        "source_site": "jobsdb",
                        "source_job_id": f"source-ai-{kind}",
                        "company_id": company.id,
                        "title": title,
                        "description": description,
                    },
                    auto_commit=False,
                )
                identities[kind] = job.id
                if kind == "source":
                    SourceJobAttributes(db).project(job.id, evidence())
            db.commit()
        enrichment_worker = EnrichmentWorkerService(
            bus=bus,
            outbox_publisher=publisher,
            enrichment_service=ai_enrichment_service.AIEnrichmentService(),
        )
        embedding_worker = EmbeddingWorkerService(bus=bus, outbox_publisher=publisher)
        stopped = asyncio.Event()

        def tick(worker):
            with SessionLocal() as db:
                if publisher.publish_pending_batch(db).failed_count:
                    raise RuntimeError("Source AI canary outbox publication failed")
            asyncio.run(worker.run_once())

        async def work(worker):
            while not stopped.is_set():
                await asyncio.to_thread(tick, worker)
                await asyncio.sleep(0.05)

        tasks = [
            asyncio.create_task(work(worker))
            for worker in (enrichment_worker, embedding_worker)
        ]
        try:
            yield
        finally:
            release.set()
            stopped.set()
            await asyncio.gather(*tasks)
            connection.delete(
                *(
                    prefix + topic
                    for topic in (
                        STREAM_JOB_LIFECYCLE,
                        STREAM_CRAWL_PROGRESS,
                        STREAM_JOB_INTELLIGENCE_PROJECTIONS,
                        STREAM_JOB_EMBEDDING,
                    )
                )
            )
            connection.close()
            engine.dispose()

    app = FastAPI(lifespan=lifespan)
    app.include_router(jobs_api.router, prefix="/api")
    app.include_router(companies_api.router, prefix="/api")
    app.include_router(ai_api.router)
    app.add_api_route(
        "/api/jobs/{job_id}/similar", get_similar_jobs_internal, methods=["GET"]
    )

    @app.get("/api/test/source-ai")
    def state():
        with SessionLocal() as db:
            identity = identities["source"]
            job = db.get(Job, identity)
            snapshot = db.get(JobRelatedJobsSnapshot, identity)
            assignments = (
                db.query(CurrentJobSkillAssignment).filter_by(job_id=identity).all()
            )
            embedding = db.get(JobEmbedding, identity)
            target_embedding = db.get(JobEmbedding, identities["target"])
            return {
                "id": str(identity),
                "target_id": str(identities["target"]),
                "inputs": inputs,
                "attribute_hash": SourceJobAttributes(db).get(identity).evidence_hash,
                "input_fingerprint": JobEnrichmentEvidence(db)
                .inspect(job)
                .enrichment_input.input_fingerprint,
                "snapshot_hash": snapshot.source_evidence_hash if snapshot else None,
                "document_text": embedding.document_text if embedding else None,
                "embedding_current": embedding is not None
                and embedding.document_hash
                == (EmbeddingDocumentBuilder().build_for_job(job).document_hash),
                "target_indexed": target_embedding is not None,
                "stream_prefix": prefix,
                "event_counts": dict(
                    db.query(EventOutbox.event_type, func.count(EventOutbox.id))
                    .group_by(EventOutbox.event_type)
                    .all()
                ),
                "skills": [
                    {"code": row.skill_code, "provenance": row.provenance}
                    for row in assignments
                ],
                "mention_count": db.query(CurrentJobSkillMention)
                .filter_by(job_id=identity)
                .count(),
                "success_events": db.query(EventOutbox)
                .filter_by(event_type="job.enriched")
                .count(),
            }

    @app.post("/api/test/source-ai/target-availability")
    def target_availability(deleted: bool):
        with SessionLocal() as db:
            job = db.get(Job, identities["target"])
            job.is_deleted = deleted
            db.commit()
            return {"id": str(job.id), "is_deleted": job.is_deleted}

    @app.post("/api/test/source-ai/repair")
    def repair():
        with SessionLocal() as db:
            job = db.get(Job, identities["source"])
            JobsDBDetailRepairService(db).apply_parsed_detail(
                job,
                {
                    "description_html": "<p>Operate Kubernetes clusters</p>",
                    "source_attribute_evidence": evidence().to_payload(),
                },
            )
            db.commit()
            return {"id": str(job.id)}

    @app.post("/api/test/source-ai/release")
    def release_provider():
        release.set()
        return {"released": True}

    @app.get("/api/capabilities")
    def capabilities():
        return {
            "search": {
                "semantic": {"available": False},
                "hybrid": {"available": False},
            },
            "recommendations": {"similar_jobs": {"available": True}},
        }

    @app.get("/health")
    def health():
        return {"status": "healthy", "service": "source-ai-smoke-api"}

    return app


if __name__ == "__main__":
    uvicorn.run(create_app(), host="0.0.0.0", port=8014)
