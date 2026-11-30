"""Real Redis/PG ingest ownership, invalid settlement and Source pipelines."""

import asyncio
from datetime import UTC, datetime, timedelta
import json
import os
from threading import Event, get_ident
from uuid import uuid4

import pytest
import redis
from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session, sessionmaker

from app.database import Base
from app.job_intelligence.foundation import Provenance
from app.job_intelligence.source_attributes import (
    JobsDBSourceEvidenceAdapter,
    SourceJobAttributeEvidence,
    SourceJobAttributes,
)
from app.messaging.event_envelope import build_event_envelope
from app.messaging.outbox_publisher import OutboxPublisher
from app.messaging.redis_stream_bus import RedisStreamBus
from app.messaging.topics import STREAM_JOB_INGEST, STREAM_JOB_INGEST_DEAD_LETTER, STREAM_JOB_EMBEDDING
from app.models import Company, Job, JobEmbedding
from app.models.crawl_job import CrawlJob, CrawlJobEvent
from app.models.crawl_job_listing import CrawlJobListing
from app.models.event_outbox import EventOutbox
from app.search.embedding_contract import EMBEDDING_DIMENSIONS
from app.utils.time import utc_now
from app.workers import run_ingest_worker as module
from app.workers.run_embedding_worker import EmbeddingWorkerService
from scripts.bootstrap_db import bootstrap_database
from tests.e2e.manual_job_test_support import PrefixedRedis


@pytest.fixture
def database():
    database_url = os.getenv("JOB_INTELLIGENCE_TEST_DATABASE_URL")
    if not database_url:
        pytest.skip("JOB_INTELLIGENCE_TEST_DATABASE_URL is not configured")
    if not (make_url(database_url).database or "").endswith("_test"):
        pytest.fail("Ingest worker tests require a dedicated *_test database")
    engine = create_engine(database_url)
    bootstrap_database(db_engine=engine)
    factory = sessionmaker(bind=engine)
    with factory() as db:
        crawl = CrawlJob(source_site="jobsdb", trigger_type="manual", status="running",
                         request_payload={}, metrics={})
        db.add(crawl)
        db.flush()
        listing = CrawlJobListing(crawl_job_id=crawl.id, source_site="jobsdb", source_job_id="owned",
                                  source_url="https://hk.jobsdb.com/job/owned", listing_payload={})
        db.add(listing)
        db.flush()
        ids = crawl.id, listing.id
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
    prefix = f"manual-lifecycle-test:ingest-owner:{uuid4()}:"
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


def canonical(source="jobsdb", *, description="Build Python platforms"):
    evidence = (JobsDBSourceEvidenceAdapter().extract(
        {"workTypes": ["Full-time", "Permanent"], "classifications": [{"classification": {
            "id": "6281", "description": "Information Technology"}}]},
        provenance=Provenance(method="owned", source_site="jobsdb", evidence_refs=(),
                              captured_at=datetime(2026, 10, 10, tzinfo=UTC)),
    ) if source == "jobsdb" else SourceJobAttributeEvidence(
        source_site=source, classification_paths=(), employment_labels=()))
    return {"source_site": source, "source_job_id": "owned", "title": "Platform Engineer",
            "description": description, "company_name": "Owned Source Company",
            "source_attribute_evidence": evidence.to_payload()}


def envelope(database, *, valid=True, ignored=False, source="jobsdb", description="Build Python platforms"):
    job = canonical(source, description=description)
    if not valid:
        job.pop("source_attribute_evidence")
    return build_event_envelope(event_type="owned.ignored" if ignored else "crawl.item_emitted",
                                aggregate_type="crawl_job", aggregate_id=str(database[2]),
                                payload={"crawl_job_id": str(database[2]), "listing_id": str(database[3]),
                                         "source_site": source, "job": job})


def worker_for(database, broker, *, factory=None):
    return module.IngestWorkerService(bus=broker[1], outbox_publisher=OutboxPublisher(stream_bus=broker[1]),
                                      session_factory=factory or database[1], group_name="owners", consumer_name="owner")


def claim(database, broker, **kwargs):
    bus = broker[1]
    bus.publish(STREAM_JOB_INGEST, envelope(database, **kwargs))
    return bus.consume_group(STREAM_JOB_INGEST, "owners", "owner", block_ms=10)[0]


def pending_count(broker):
    return broker[0].xpending(broker[2] + STREAM_JOB_INGEST, "owners")["pending"]


def reclaimed(broker):
    messages = broker[1].consume_group(STREAM_JOB_INGEST, "owners", "reclaim", block_ms=10, reclaim_idle_ms=0)
    assert len(messages) == 1
    return messages[0]


async def settle(task, *, cancel=False):
    if cancel:
        with pytest.raises(asyncio.CancelledError):
            await task
    else:
        return await task


async def cancel_twice(task):
    task.cancel()
    await asyncio.sleep(0.02)
    task.cancel()
    await asyncio.sleep(0.02)
    assert not task.done()


@pytest.mark.asyncio
@pytest.mark.parametrize("cancel", [False, True])
async def test_actual_poll_is_off_loop_and_cancelled_claim_reclaims(database, broker, monkeypatch, cancel):
    connection, bus, prefix = broker
    worker = worker_for(database, broker)
    original = bus.consume_group
    entered, finished = Event(), Event()
    threads = []

    def consume(*args, **kwargs):
        threads.append(get_ident())
        entered.set()
        kwargs["block_ms"] = 1200
        result = original(*args, **kwargs)
        finished.set()
        return result

    monkeypatch.setattr(bus, "consume_group", consume)
    task = asyncio.create_task(worker.run_once())
    requested_cancel = False
    try:
        assert await asyncio.to_thread(entered.wait, 2)
        for _ in range(60):
            clients = await asyncio.to_thread(connection.client_list)
            if any(c["name"] == prefix and c["cmd"] == "xreadgroup" for c in clients):
                break
            await asyncio.sleep(0.005)
        else:
            pytest.fail("Owned actual XREADGROUP was not observable while async loop was available")
        assert not finished.is_set() and threads[0] != get_ident()
        if cancel:
            requested_cancel = True
            await cancel_twice(task)
    finally:
        bus.publish(STREAM_JOB_INGEST, envelope(database, ignored=True))
        await settle(task, cancel=requested_cancel)
    if cancel:
        assert pending_count(broker) == 1
        messages = original(STREAM_JOB_INGEST, "owners", "reclaim", block_ms=10, reclaim_idle_ms=0)
        await worker._handle_message(messages[0])
    assert pending_count(broker) == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("branch", ["valid", "invalid", "ignored"])
@pytest.mark.parametrize("cancel", [False, True])
async def test_each_real_ack_follows_closed_phase_and_drains(database, broker, monkeypatch, branch, cancel):
    engine, _factory, _crawl, _listing = database
    trace = []

    class OwnedSession(Session):
        def __init__(self, *args, **kwargs):
            trace.append(("create", get_ident()))
            super().__init__(*args, **kwargs)

        def rollback(self):
            trace.append(("rollback", get_ident()))
            return super().rollback()

        def commit(self):
            trace.append(("commit", get_ident()))
            return super().commit()

        def close(self):
            trace.append(("close", get_ident()))
            return super().close()

    worker = worker_for(database, broker, factory=sessionmaker(bind=engine, class_=OwnedSession))
    message = claim(database, broker, valid=branch != "invalid", ignored=branch == "ignored")
    bus = broker[1]
    original = bus.ack
    entered, release, expired, finished = Event(), Event(), Event(), Event()
    loop_thread = get_ident()
    threads = []

    def ack(*args):
        steps = [step[0] for step in trace]
        if branch != "ignored":
            # Durable outbox publication commits each published row separately.
            assert steps[0] == "create" and steps[-1] == "close"
            assert steps[1:-1] and set(steps[1:-1]) == {"commit"}
        else:
            assert steps == []
        assert not trace or len({step[1] for step in trace}) == 1 and trace[0][1] != loop_thread
        threads.append(get_ident())
        entered.set()
        if not release.wait(1):
            expired.set()
        result = original(*args)
        finished.set()
        return result

    monkeypatch.setattr(bus, "ack", ack)
    task = asyncio.create_task(worker._handle_message(message))
    requested_cancel = False
    try:
        assert await asyncio.to_thread(entered.wait, 2)
        assert not expired.is_set() and threads[0] != get_ident()
        if cancel:
            requested_cancel = True
            await cancel_twice(task)
    finally:
        release.set()
        await settle(task, cancel=requested_cancel)
    assert finished.is_set() and pending_count(broker) == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("valid", [False, True])
@pytest.mark.parametrize("cancel", [False, True])
async def test_actual_crawl_sql_lock_drains_complete_valid_or_failure_transaction(database, broker, valid, cancel):
    engine, factory, crawl, listing = database
    trace = []

    class OwnedSession(Session):
        def __init__(self, *args, **kwargs):
            trace.append(("create", get_ident()))
            super().__init__(*args, **kwargs)

        def close(self):
            trace.append(("close", get_ident()))
            return super().close()

    # Reapply after every begin: invalid ingestion rolls back its first transaction.
    def bound_statement(session, transaction, connection):
        connection.execute(text("SET LOCAL statement_timeout='1500ms'"))

    event.listen(OwnedSession, "after_begin", bound_statement)
    worker = worker_for(database, broker, factory=sessionmaker(bind=engine, class_=OwnedSession))
    message = claim(database, broker, valid=valid)
    holder = factory()
    holder.query(CrawlJob).filter_by(id=crawl).with_for_update().one()
    task = asyncio.create_task(worker._handle_message(message))
    requested_cancel = False
    try:
        for _ in range(100):
            def observed():
                with engine.connect() as db:
                    return db.execute(text("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() "
                                           "AND wait_event_type='Lock' AND cardinality(pg_blocking_pids(pid))>0")).first() is not None
            if await asyncio.to_thread(observed):
                break
            await asyncio.sleep(0.005)
        else:
            pytest.fail("Actual crawl SQL lock wait was not observed while async loop was available")
        assert len(trace) == 1 and trace[0][1] != get_ident()
        if cancel:
            requested_cancel = True
            await cancel_twice(task)
    finally:
        holder.rollback()
        holder.close()
        await settle(task, cancel=requested_cancel)
    assert [step[0] for step in trace] == ["create", "close"]
    assert trace[0][1] == trace[1][1] != get_ident()
    assert pending_count(broker) == int(cancel)
    with factory() as db:
        metrics = db.get(CrawlJob, crawl).metrics
        assert metrics["ingest_items_settled"] == 1
        assert db.query(Job).count() == int(valid)
        assert (db.get(CrawlJobListing, listing).published_job_id is not None) == valid
    if cancel:
        await worker._handle_message(reclaimed(broker))
        with factory() as db:
            # Started work committed a receipt before cancellation prevented ACK.
            assert db.get(CrawlJob, crawl).metrics["ingest_items_settled"] == 1
            assert db.query(Job).count() == int(valid)
    assert pending_count(broker) == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("cancel", [False, True])
async def test_real_dead_letter_publication_is_off_loop_and_drains(database, broker, monkeypatch, cancel):
    worker = worker_for(database, broker)
    message = claim(database, broker, valid=False)
    connection, bus, prefix = broker
    original = bus.publish
    entered, release, expired, finished = Event(), Event(), Event(), Event()
    threads = []

    def publish(topic, value):
        if topic == STREAM_JOB_INGEST_DEAD_LETTER:
            threads.append(get_ident())
            entered.set()
            if not release.wait(1):
                expired.set()
        result = original(topic, value)
        finished.set()
        return result

    monkeypatch.setattr(bus, "publish", publish)
    task = asyncio.create_task(worker._handle_message(message))
    requested_cancel = False
    try:
        assert await asyncio.to_thread(entered.wait, 2)
        assert not expired.is_set() and threads[0] != get_ident()
        if cancel:
            requested_cancel = True
            await cancel_twice(task)
    finally:
        release.set()
        await settle(task, cancel=requested_cancel)
    assert finished.is_set() and pending_count(broker) == int(cancel)
    rows = connection.xrange(prefix + STREAM_JOB_INGEST_DEAD_LETTER)
    assert len(rows) == 1
    dead_letter = json.loads(rows[0][1]["data"])
    assert dead_letter["event_type"] == "ingest.message_dead_lettered"
    assert dead_letter["payload"]["reason"] == "missing_source_attribute_evidence"
    assert dead_letter["payload"]["original_message_id"] == message.message_id
    assert dead_letter["payload"]["original_event_id"] == message.event.event_id
    assert dead_letter["payload"]["original_event"] == message.event.to_dict()
    with database[1]() as db:
        assert db.query(Job).count() == db.query(Company).count() == 0
        assert db.get(CrawlJob, database[2]).metrics["ingest_dead_lettered"] == 1


@pytest.mark.asyncio
@pytest.mark.parametrize("failure", ["precommit", "publisher", "deadletter", "ack"])
async def test_failure_pending_reclaim_preserves_existing_commit_boundaries(database, broker, monkeypatch, failure):
    engine = database[0]
    trace = []

    class OwnedSession(Session):
        def __init__(self, *args, **kwargs):
            trace.append(("create", get_ident()))
            super().__init__(*args, **kwargs)

        def rollback(self):
            trace.append(("rollback", get_ident()))
            return super().rollback()

        def close(self):
            trace.append(("close", get_ident()))
            return super().close()

    worker = worker_for(database, broker, factory=sessionmaker(bind=engine, class_=OwnedSession))
    message = claim(database, broker, valid=failure != "deadletter")
    target, name = ({"precommit": (worker, "project_source_attributes"),
                     "publisher": (worker.outbox_publisher, "publish_pending_batch"),
                     "deadletter": (worker.bus, "publish"), "ack": (worker.bus, "ack")})[failure]
    original = getattr(target, name)
    threads = []

    def fail(*args, **kwargs):
        threads.append(get_ident())
        raise RuntimeError("Owned phase failure")

    monkeypatch.setattr(target, name, fail)
    if failure == "deadletter":
        # Ordinary transport failure is durable pending outbox work, then ACK.
        await worker._handle_message(message)
    else:
        with pytest.raises(RuntimeError, match="Owned phase failure"):
            await worker._handle_message(message)
    assert threads and all(thread != get_ident() for thread in threads)
    assert [step[0] for step in trace] == (["create", "close"] if failure in {"ack", "deadletter"} else ["create", "rollback", "close"])
    assert len({step[1] for step in trace}) == 1 and trace[0][1] != get_ident()
    assert pending_count(broker) == int(failure != "deadletter")
    with database[1]() as db:
        assert db.query(Job).count() == int(failure in {"publisher", "ack"})
        assert db.query(Company).count() == int(failure in {"publisher", "ack"})
    monkeypatch.setattr(target, name, original)
    if failure == "deadletter":
        worker.bus.publish(STREAM_JOB_INGEST, message.event)
        duplicate = worker.bus.consume_group(STREAM_JOB_INGEST, "owners", "owner", block_ms=10)[0]
        await worker._handle_message(duplicate)
        with database[1]() as db:
            worker.outbox_publisher.publish_pending_batch(db, now=utc_now() + timedelta(minutes=10))
            assert db.query(EventOutbox).filter_by(event_type="ingest.message_dead_lettered").one().status == "published"
    else:
        await worker._handle_message(reclaimed(broker))
    assert pending_count(broker) == 0
    with database[1]() as db:
        assert db.query(Job).count() == int(failure != "deadletter")
        metrics = db.get(CrawlJob, database[2]).metrics
        assert metrics["ingest_items_settled"] == 1
        if failure == "deadletter":
            assert metrics["ingest_dead_lettered"] == 1
        assert (db.get(CrawlJobListing, database[3]).published_job_id is not None) == (failure != "deadletter")


@pytest.mark.asyncio
@pytest.mark.parametrize("cancel", [False, True])
async def test_async_main_drains_real_group_construction(database, broker, monkeypatch, cancel):
    entered, release, expired, finished = Event(), Event(), Event(), Event()
    threads = []
    constructor = module.IngestWorkerService
    original_group = broker[1].ensure_group
    group_threads = []

    def ensure_group(*args):
        group_threads.append(get_ident())
        return original_group(*args)

    def build():
        threads.append(get_ident())
        entered.set()
        if not release.wait(1):
            expired.set()
        worker = constructor(bus=broker[1], session_factory=database[1], group_name="owners", consumer_name="owner")
        finished.set()
        return worker

    monkeypatch.setattr(broker[1], "ensure_group", ensure_group)
    monkeypatch.setattr(module, "IngestWorkerService", build)
    task = asyncio.create_task(module.main())
    try:
        assert await asyncio.to_thread(entered.wait, 2)
        assert not expired.is_set() and threads[0] != get_ident()
        if cancel:
            await cancel_twice(task)
    finally:
        release.set()
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
    assert finished.is_set() and group_threads == threads
    assert broker[0].xinfo_groups(broker[2] + STREAM_JOB_INGEST)[0]["name"] == "owners"


@pytest.mark.asyncio
@pytest.mark.parametrize("source", ["jobsdb", "ctgoodjobs", "offertoday"])
async def test_real_source_ingestion_update_skip_and_embedding_pipeline(database, broker, source):
    _engine, factory, crawl, listing = database
    with factory() as db:
        db.get(CrawlJob, crawl).source_site = source
        db.get(CrawlJobListing, listing).source_site = source
        db.commit()
    worker = worker_for(database, broker)
    inputs = []

    class Model:
        def encode(self, document, *, normalize_embeddings):
            assert normalize_embeddings is True
            inputs.append(document)
            return [1.0] + [0.0] * (EMBEDDING_DIMENSIONS - 1)

    embedding = EmbeddingWorkerService(bus=broker[1], outbox_publisher=worker.outbox_publisher,
                                       session_factory=factory, embedding_model=Model())
    await worker._handle_message(claim(database, broker, source=source))
    assert await embedding.run_once() >= 1
    with factory() as db:
        job = db.query(Job).one()
        identity = job.id
        assert job.source_site == source and job.source_job_id == "owned"
        assert job.ai_enriched_at is None
        assert db.get(CrawlJobListing, listing).published_job_id == identity
        assert db.get(JobEmbedding, identity).document_text == "Build Python platforms"
        view = SourceJobAttributes(db).get(identity)
        assert bool(view.evidence_hash)
        if source == "jobsdb":
            assert [item.code for item in view.employment_types] == ["full_time", "permanent"]
            assert view.source_classification_paths[0].nodes[0].source_classification_id == "jobsdb:6281"
        db.get(CrawlJob, crawl).request_payload = {"skip_existing": True}
        db.commit()
    await worker._handle_message(claim(database, broker, source=source, description="Operate Kubernetes clusters"))
    with factory() as db:
        assert db.get(Job, identity).description == "Build Python platforms"
        assert db.get(CrawlJob, crawl).metrics["ingest_jobs_skipped"] == 1
        db.get(CrawlJob, crawl).request_payload = {"skip_existing": False}
        db.commit()
    await worker._handle_message(claim(database, broker, source=source, description="Operate Kubernetes clusters"))
    with factory() as db:
        assert db.get(JobEmbedding, identity) is None
        assert db.get(Job, identity).description == "Operate Kubernetes clusters"
        assert db.get(CrawlJob, crawl).metrics == {"ingest_items_seen": 3, "ingest_items_settled": 3,
                                                  "ingest_jobs_created": 1, "ingest_jobs_skipped": 1, "ingest_jobs_updated": 1}
        assert db.query(CrawlJobEvent).filter_by(crawl_job_id=crawl).count() == 3
    assert await embedding.run_once() >= 1
    with factory() as db:
        assert db.get(JobEmbedding, identity).document_text == "Operate Kubernetes clusters"
        assert db.query(Job).count() == db.query(Company).count() == 1
        assert db.query(EventOutbox).filter_by(event_type="job.ingested").count() == 2
        assert db.query(EventOutbox).filter_by(event_type="job.embedded").count() == 2
    assert inputs == ["Build Python platforms", "Operate Kubernetes clusters"]
    assert pending_count(broker) == 0
    assert broker[0].xlen(broker[2] + STREAM_JOB_EMBEDDING) == 2
