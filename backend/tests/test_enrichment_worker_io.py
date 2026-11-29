"""Actual Redis/PG worker I/O ownership, cancellation and automatic publication."""

import asyncio
import os
from threading import Event, get_ident
from uuid import uuid4

import pytest
import redis
from sqlalchemy import create_engine, event
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session, sessionmaker

from app.database import Base
from app.job_intelligence.source_attributes import SourceJobAttributeEvidence, SourceJobAttributes
from app.messaging.event_envelope import build_event_envelope
from app.messaging.outbox_publisher import OutboxPublisher
from app.messaging.redis_stream_bus import RedisStreamBus
from app.messaging.topics import STREAM_CRAWL_PROGRESS, STREAM_JOB_LIFECYCLE
from app.models import Company, Job
from app.models.crawl_job import CrawlJob
from app.models.enrichment_run import EnrichmentRun, EnrichmentRunItem
from app.models.event_outbox import EventOutbox
from app.services.ai_runtime_settings_service import AIRuntimeSettingsService
from app.services.enrichment_run_service import EnrichmentRunService
from app.workers import run_enrichment_worker as module
from tests.db_test_helpers import bootstrap_database
from tests.e2e.manual_job_test_support import PrefixedRedis
from tests.e2e.settings_readiness_smoke_api import seed_ready_profiles


@pytest.fixture
def database():
    database_url = os.getenv("JOB_INTELLIGENCE_TEST_DATABASE_URL")
    if not database_url:
        pytest.skip("JOB_INTELLIGENCE_TEST_DATABASE_URL is not configured")
    if not (make_url(database_url).database or "").endswith("_test"):
        pytest.fail("Worker tests require a dedicated *_test database")
    engine = create_engine(database_url)
    bootstrap_database(db_engine=engine)
    factory = sessionmaker(bind=engine)
    with factory() as db:
        seed_ready_profiles(AIRuntimeSettingsService(db))
        company = Company(company_id="worker-source", source_site="jobsdb",
                          source_company_id="worker-source", name="Worker Source")
        crawl = CrawlJob(source_site="jobsdb", trigger_type="manual", status="running",
                         request_payload={}, metrics={"items_emitted": 1, "ingest_items_seen": 1})
        db.add_all([company, crawl])
        db.flush()
        job = Job(job_id="worker-source", source_site="jobsdb", source_job_id="worker-source",
                  company_id=company.id, title="Worker Source Engineer", description="Build Python platforms")
        db.add(job)
        db.flush()
        SourceJobAttributes(db).project(job.id, SourceJobAttributeEvidence(
            source_site="jobsdb", classification_paths=(), employment_labels=()))
        ids = str(crawl.id), str(job.id)
        db.commit()
    try:
        yield engine, factory, *ids
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


@pytest.fixture
def broker():
    url = os.getenv("MANUAL_JOB_TEST_REDIS_URL")
    if not url:
        pytest.skip("MANUAL_JOB_TEST_REDIS_URL is not configured")
    prefix = f"manual-lifecycle-test:worker-owner:{uuid4()}:"
    connection = redis.Redis.from_url(url, decode_responses=True, client_name=prefix)
    assert connection.ping()
    bus = RedisStreamBus(PrefixedRedis(connection, prefix))
    try:
        yield connection, bus, prefix
    finally:
        keys = list(connection.scan_iter(match=prefix + "*"))
        if keys:
            connection.delete(*keys)
        assert not list(connection.scan_iter(match=prefix + "*"))
        connection.close()


def envelope(kind, *, crawl=None, job=None):
    return build_event_envelope(event_type=kind, aggregate_type="crawl_job",
                                aggregate_id=crawl or "owned", payload={
                                    **({"crawl_job_id": crawl} if crawl else {}),
                                    **({"job_id": job} if job else {}),
                                })


def worker_for(database, broker, *, session_factory=None, provider=None):
    engine, factory, _crawl, _job = database
    _connection, bus, _prefix = broker
    return module.EnrichmentWorkerService(bus=bus, outbox_publisher=OutboxPublisher(stream_bus=bus),
                                         group_name="owners", consumer_name="owner",
                                         session_factory=session_factory or factory,
                                         enrichment_service=provider)


def pending_count(broker, topic):
    connection, _bus, prefix = broker
    return connection.xpending(prefix + topic, "owners")["pending"]


def claimed(broker, topic, value):
    _connection, bus, _prefix = broker
    bus.publish(topic, value)
    return bus.consume_group(topic, "owners", "owner", block_ms=10)[0]


async def settle(pending, *, cancel=False):
    if cancel:
        with pytest.raises(asyncio.CancelledError):
            await pending
    else:
        await pending


@pytest.mark.asyncio
@pytest.mark.parametrize("topic", [STREAM_JOB_LIFECYCLE, STREAM_CRAWL_PROGRESS])
@pytest.mark.parametrize("cancel", [False, True])
async def test_actual_redis_poll_keeps_loop_and_drains_claim(database, broker, monkeypatch, topic, cancel):
    connection, bus, prefix = broker
    worker = worker_for(database, broker)
    original = bus.consume_group
    entered, finished = Event(), Event()
    threads = []

    def consume(active_topic, *args, **kwargs):
        if active_topic == topic:
            entered.set()
            threads.append(get_ident())
            kwargs["block_ms"] = 1200
        result = original(active_topic, *args, **kwargs)
        if active_topic == topic:
            finished.set()
        return result

    monkeypatch.setattr(bus, "consume_group", consume)
    if topic == STREAM_CRAWL_PROGRESS:
        bus.publish(STREAM_JOB_LIFECYCLE, envelope("owned.ignored"))
    pending = asyncio.create_task(worker.run_once())
    try:
        assert await asyncio.to_thread(entered.wait, 2)
        # Observe the real server-side blocking command for this exact owned client.
        for _ in range(50):
            clients = await asyncio.to_thread(connection.client_list)
            if any(client["name"] == prefix and client["cmd"] == "xreadgroup" for client in clients):
                break
            await asyncio.sleep(0.005)
        else:
            pytest.fail("Owned real XREADGROUP was not observed while async loop was available")
        assert not finished.is_set()
        assert threads[0] != get_ident() and not pending.done()
        if cancel:
            pending.cancel()
            await asyncio.sleep(0.02)
            pending.cancel()
            await asyncio.sleep(0.02)
            assert not pending.done() and not finished.is_set()
    finally:
        bus.publish(topic, envelope("owned.ignored"))
        await settle(pending, cancel=cancel)
    assert finished.is_set()
    if cancel:
        assert pending_count(broker, topic) == 1
        messages = original(topic, "owners", "reclaim-owner", block_ms=10, reclaim_idle_ms=0)
        assert len(messages) == 1
        handler = worker._handle_lifecycle_message if topic == STREAM_JOB_LIFECYCLE else worker._handle_progress_message
        await handler(messages[0])
    assert pending_count(broker, topic) == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("branch", ["lifecycle", "progress", "run"])
@pytest.mark.parametrize("cancel", [False, True])
async def test_actual_ack_drains_and_preserves_message_result(database, broker, monkeypatch, branch, cancel):
    worker = worker_for(database, broker)
    _connection, bus, _prefix = broker
    topic = STREAM_CRAWL_PROGRESS if branch == "progress" else STREAM_JOB_LIFECYCLE
    value = envelope("enrichment.run.requested" if branch == "run" else "owned.ignored")
    message = claimed(broker, topic, value)
    original = bus.ack
    entered, release, expired, finished = Event(), Event(), Event(), Event()
    threads = []

    def ack(*args):
        entered.set()
        threads.append(get_ident())
        if not release.wait(0.8):
            expired.set()
        result = original(*args)
        finished.set()
        return result

    monkeypatch.setattr(bus, "ack", ack)
    handler = worker._handle_progress_message if branch == "progress" else worker._handle_lifecycle_message
    pending = asyncio.create_task(handler(message))
    try:
        assert await asyncio.to_thread(entered.wait, 2)
        assert not expired.is_set() and threads[0] != get_ident()
        if cancel:
            pending.cancel()
            await asyncio.sleep(0.02)
            pending.cancel()
            await asyncio.sleep(0.02)
            assert not pending.done() and not finished.is_set()
    finally:
        release.set()
        await settle(pending, cancel=cancel)
    assert finished.is_set() and pending_count(broker, topic) == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("phase", ["ingest", "progress", "maintenance"])
@pytest.mark.parametrize("cancel", [False, True])
async def test_complete_event_sql_drains_before_close_and_ack(database, broker, phase, cancel):
    engine, factory, crawl, job = database
    order, threads = [], []
    entered, release, expired = Event(), Event(), Event()

    class OwnedSession(Session):
        def __init__(self, *args, **kwargs):
            order.append(("create", get_ident()))
            super().__init__(*args, **kwargs)

        def close(self):
            order.append(("close", get_ident()))
            return super().close()

    owned = sessionmaker(bind=engine, class_=OwnedSession)
    worker = worker_for(database, broker, session_factory=owned)
    _connection, bus, _prefix = broker
    if phase != "ingest":
        with factory() as db:
            EnrichmentRunService(db).append_job_to_crawl_auto_run(crawl_job_id=crawl, job_id=job)
            db.get(CrawlJob, crawl).status = "completed"
            db.commit()
    topic = STREAM_CRAWL_PROGRESS if phase == "progress" else STREAM_JOB_LIFECYCLE
    message = claimed(broker, topic, envelope("crawl.completed" if phase == "progress" else "job.ingested",
                                             crawl=crawl, job=job))

    def hold(*_args):
        threads.append(get_ident())
        if not entered.is_set():
            entered.set()
            if not release.wait(0.8):
                expired.set()
            order.append(("sql-released", get_ident()))

    event.listen(engine, "before_cursor_execute", hold)
    operation = worker._handle_progress_message(message) if phase == "progress" else worker._handle_lifecycle_message(message) if phase == "ingest" else worker.run_once()
    # Maintenance uses an empty consume result without changing actual Redis/SQL operations.
    if phase == "maintenance":
        bus.ack(topic, "owners", message.message_id)
    pending = asyncio.create_task(operation)
    try:
        assert await asyncio.to_thread(entered.wait, 2)
        assert not expired.is_set() and threads[0] != get_ident()
        if cancel:
            pending.cancel()
            await asyncio.sleep(0.02)
            pending.cancel()
            await asyncio.sleep(0.02)
            assert not pending.done() and not any(kind == "close" for kind, _ in order)
    finally:
        release.set()
        await settle(pending, cancel=cancel)
        event.remove(engine, "before_cursor_execute", hold)
    assert all(thread != get_ident() for thread in threads)
    assert order.index(next(entry for entry in order if entry[0] == "sql-released")) < order.index(next(entry for entry in order if entry[0] == "close"))
    assert all(thread != get_ident() for kind, thread in order if kind in {"create", "close"})
    assert pending_count(broker, topic) == (1 if cancel and phase != "maintenance" else 0)
    with factory() as db:
        run = EnrichmentRunService(db).get_crawl_auto_run(crawl)
        assert run.total_items == 1
        assert run.status == ("waiting" if phase == "ingest" else "pending")


@pytest.mark.asyncio
@pytest.mark.parametrize("phase", ["startup", "groups"])
@pytest.mark.parametrize("cancel", [False, True])
async def test_main_owns_startup_and_group_construction(database, broker, monkeypatch, phase, cancel):
    engine, factory, _crawl, _job = database
    _connection, bus, _prefix = broker
    entered, release, expired = Event(), Event(), Event()
    threads = []
    monkeypatch.setattr(module, "SessionLocal", factory)
    monkeypatch.setattr(module, "RedisStreamBus", lambda: bus)
    original_publisher = module.OutboxPublisher
    monkeypatch.setattr(module, "OutboxPublisher", lambda **kwargs: original_publisher(stream_bus=bus))
    original_group = bus.ensure_group
    held = [False]

    def hold():
        if not held[0]:
            held[0] = True
            entered.set()
            threads.append(get_ident())
            if not release.wait(0.8):
                expired.set()

    def sql(*_args):
        if phase == "startup":
            hold()

    def group(*args, **kwargs):
        if phase == "groups":
            hold()
        return original_group(*args, **kwargs)

    monkeypatch.setattr(bus, "ensure_group", group)
    event.listen(engine, "before_cursor_execute", sql)
    task = asyncio.create_task(module.main())
    try:
        assert await asyncio.to_thread(entered.wait, 2)
        assert not expired.is_set() and threads[0] != get_ident()
        if cancel:
            task.cancel()
            await asyncio.sleep(0.02)
            task.cancel()
            await asyncio.sleep(0.02)
            assert not task.done()
    finally:
        release.set()
        if not task.done():
            task.cancel()
        await settle(task, cancel=True)
        event.remove(engine, "before_cursor_execute", sql)


@pytest.mark.asyncio
@pytest.mark.parametrize("phase", ["ingest", "progress", "maintenance"])
async def test_transaction_failure_keeps_existing_retry_semantics(database, broker, monkeypatch, phase):
    engine, factory, crawl, job = database
    worker = worker_for(database, broker)
    _connection, bus, _prefix = broker
    original = OutboxPublisher.publish_pending_batch
    calls = []

    def fail(self, db, **kwargs):
        calls.append(get_ident())
        raise RuntimeError("Owned outbox failure")

    monkeypatch.setattr(OutboxPublisher, "publish_pending_batch", fail)
    if phase == "maintenance":
        assert await worker.run_once() == 0
    else:
        topic = STREAM_CRAWL_PROGRESS if phase == "progress" else STREAM_JOB_LIFECYCLE
        message = claimed(broker, topic, envelope("crawl.completed" if phase == "progress" else "job.ingested", crawl=crawl, job=job))
        handler = worker._handle_progress_message if phase == "progress" else worker._handle_lifecycle_message
        with pytest.raises(RuntimeError, match="Owned outbox failure"):
            await handler(message)
        assert pending_count(broker, topic) == 1
    assert len(calls) == 1 and calls[0] != get_ident()
    monkeypatch.setattr(OutboxPublisher, "publish_pending_batch", original)


@pytest.mark.asyncio
@pytest.mark.parametrize("terminal", ["completed", "failed"])
async def test_actual_auto_pipeline_and_late_ingest_remain_idempotent(database, broker, terminal):
    from app.ai.job_insight_extractor import CapturedJobInsight
    from app.services.ai_enrichment_service import AIEnrichmentService
    engine, factory, crawl, job = database
    _connection, bus, _prefix = broker
    calls = []

    class Extractor:
        async def extract_with_runtime(self, **inputs):
            calls.append((inputs["title"], get_ident()))
            return CapturedJobInsight({
                "summary": "Published automatic Source role", "skills": [], "related_jobs": [],
                "experience": {"experience_level": "not_specified", "experience_min_years": None,
                               "experience_max_years": None, "summary": None, "evidence": []},
                "confidence": 0.5,
            }, {"active_provider": "owned", "active_model": "worker-io"})

    provider = AIEnrichmentService()
    provider.insight_extractor = Extractor()
    worker = worker_for(database, broker, provider=provider)
    bus.publish(STREAM_JOB_LIFECYCLE, envelope("job.ingested", crawl=crawl, job=job))
    assert await worker.run_once() == 1
    with factory() as db:
        run = EnrichmentRunService(db).get_crawl_auto_run(crawl)
        run_id = run.id
        assert run.status == "waiting" and run.total_items == 1
        db.get(CrawlJob, crawl).status = terminal
        db.commit()
    bus.publish(STREAM_CRAWL_PROGRESS, envelope("crawl." + terminal, crawl=crawl))
    await worker.run_once()
    await worker.run_once()
    with factory() as db:
        run = db.get(EnrichmentRun, run_id)
        assert run.status == "completed" and run.completed_items == 1
        assert db.get(Job, job).ai_summary == "Published automatic Source role"
        assert db.query(EnrichmentRunItem).filter_by(run_id=run_id).count() == 1
        assert db.query(EventOutbox).filter_by(event_type="enrichment.run.requested").count() == 1
        assert db.query(EventOutbox).filter_by(event_type="job.enriched").count() == 1
    assert calls == [("Worker Source Engineer", get_ident())]
    bus.publish(STREAM_JOB_LIFECYCLE, envelope("job.ingested", crawl=crawl, job=job))
    await worker.run_once()
    with factory() as db:
        late = Job(job_id="worker-late", source_site="jobsdb", source_job_id="worker-late",
                   company_id=db.get(Job, job).company_id,
                   title="Late Source Engineer", description="Late Python role")
        db.add(late)
        db.flush()
        late_id = str(late.id)
        SourceJobAttributes(db).project(late.id, SourceJobAttributeEvidence(
            source_site="jobsdb", classification_paths=(), employment_labels=()))
        db.commit()
    bus.publish(STREAM_JOB_LIFECYCLE, envelope("job.ingested", crawl=crawl, job=late_id))
    await worker.run_once()
    with factory() as db:
        assert db.query(EnrichmentRun).count() == 1
        assert db.query(EnrichmentRunItem).count() == 1
        assert db.get(EnrichmentRun, run_id).job_ids == [job]
        assert db.get(Job, late_id).ai_summary is None
    assert len(calls) == 1 and pending_count(broker, STREAM_JOB_LIFECYCLE) == 0
    assert pending_count(broker, STREAM_CRAWL_PROGRESS) == 0
