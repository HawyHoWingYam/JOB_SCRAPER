"""Real public AI commands, scoped Redis worker and held PostgreSQL run phases."""

import asyncio
from contextlib import asynccontextmanager
from threading import Event, get_ident
from uuid import uuid4

from fastapi import FastAPI
import redis
from sqlalchemy import event, inspect, text
from sqlalchemy.engine import make_url


def create_app():
    from app.config import settings

    database_url = settings.database_url
    if not (make_url(database_url).database or "").endswith("_test"):
        raise RuntimeError("AI run canary requires a dedicated *_test database")
    from app.ai.job_insight_extractor import CapturedJobInsight
    from app.api import ai as ai_api, jobs as jobs_api
    from app.database import Base, SessionLocal, engine
    from app.messaging.outbox_publisher import OutboxPublisher
    from app.messaging.redis_stream_bus import RedisStreamBus
    from app.messaging.topics import STREAM_JOB_LIFECYCLE, STREAM_CRAWL_PROGRESS
    from app.models import Company, Job
    from app.models.manual_job import ManualJobEvidence
    from app.services.ai_enrichment_service import AIEnrichmentService
    from app.services.ai_runtime_settings_service import AIRuntimeSettingsService
    from app.workers.run_enrichment_worker import EnrichmentWorkerService
    from manual_job_test_support import PrefixedRedis
    from settings_readiness_smoke_api import seed_ready_profiles
    from tests.test_ai_run_dispatch import matches

    state = {"phase": None, "entered": False, "expired": False, "threads": [], "ids": [], "calls": []}
    release = Event()
    prefix = f"ai-run-browser-test:{uuid4()}:"
    connection = redis.Redis.from_url(settings.redis_url, decode_responses=True)
    bus = RedisStreamBus(PrefixedRedis(connection, prefix))
    publisher = OutboxPublisher(stream_bus=bus)
    ai_api.OutboxPublisher = lambda: publisher

    class Extractor:
        async def extract_with_runtime(self, **inputs):
            state["calls"].append(inputs["title"])
            await asyncio.sleep(0)
            return CapturedJobInsight({
                "summary": f"Published {inputs['title']}", "skills": [], "related_jobs": [],
                "experience": {"experience_level": "not_specified", "experience_min_years": None,
                               "experience_max_years": None, "summary": None, "evidence": []},
                "confidence": 0.5,
            }, {"active_provider": "owned", "active_model": "run-dispatch"})

    def hold(_connection, _cursor, statement, parameters, _context, _many):
        if _connection.info.get("ai_run_worker") and state["phase"] and not state["entered"] and matches(state["phase"], statement, parameters):
            state["threads"].append(get_ident())
            state["entered"] = True
            if not release.wait(20):
                state["expired"] = True

    def tag(session, _transaction, active_connection):
        active_connection.info["ai_run_worker"] = session.info.get("ai_run_worker", False)

    def worker_session():
        db = SessionLocal()
        db.info["ai_run_worker"] = True
        return db

    @asynccontextmanager
    async def lifespan(_app):
        assert not inspect(engine).get_table_names(), "Requires empty owned schema"
        with engine.begin() as db:
            db.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
            db.execute(text("CREATE EXTENSION IF NOT EXISTS pg_trgm"))
        Base.metadata.create_all(engine)
        with SessionLocal() as db:
            seed_ready_profiles(AIRuntimeSettingsService(db))
            db.commit()
        service = AIEnrichmentService()
        service.insight_extractor = Extractor()
        worker = EnrichmentWorkerService(bus=bus, outbox_publisher=publisher,
                                         session_factory=worker_session, enrichment_service=service)
        stopped = asyncio.Event()
        event.listen(engine, "before_cursor_execute", hold)
        event.listen(SessionLocal.class_, "after_begin", tag)

        async def work():
            while not stopped.is_set():
                await worker.run_once()
                await asyncio.sleep(0.02)

        task = asyncio.create_task(work())
        try:
            yield
        finally:
            release.set()
            stopped.set()
            await task
            event.remove(engine, "before_cursor_execute", hold)
            event.remove(SessionLocal.class_, "after_begin", tag)
            connection.delete(*(prefix + stream for stream in (STREAM_JOB_LIFECYCLE, STREAM_CRAWL_PROGRESS)))
            assert not list(connection.scan_iter(match=prefix + "*"))
            connection.close()
            engine.dispose()

    app = FastAPI(lifespan=lifespan)
    app.include_router(ai_api.router)
    app.include_router(jobs_api.router, prefix="/api")

    @app.post("/api/test/run/prepare/{phase}")
    def prepare(phase: str):
        assert phase in {"claim", "preflight", "start", "finish", "final"}
        release.clear()
        state.update(phase=None, entered=False, expired=False, threads=[], ids=[], calls=[])
        with SessionLocal() as db:
            token = uuid4().hex
            company = Company(company_id=token, source_site="manual", source_company_id=token, name="Run Browser Company")
            db.add(company)
            db.flush()
            for index in range(2):
                job = Job(job_id=f"{token}-{index}", source_site="manual", source_job_id=f"{token}-{index}",
                          title=f"Run Browser {token[:6]} {index}", description="Build Python platforms", company_id=company.id)
                db.add(job)
                db.flush()
                state["ids"].append(str(job.id))
                db.add(ManualJobEvidence(job_id=job.id, evidence_hash=token * 2, operator_authored_fields=["title", "description"]))
            db.commit()
        state["phase"] = phase
        return {"ids": state["ids"]}

    @app.get("/api/test/run/state")
    async def current():
        return {**state, "loop_thread": get_ident(), "released": release.is_set()}

    @app.post("/api/test/run/release")
    async def finish():
        release.set()
        return {"released": True}

    @app.get("/health")
    async def health():
        return {"status": "healthy"}

    return app
