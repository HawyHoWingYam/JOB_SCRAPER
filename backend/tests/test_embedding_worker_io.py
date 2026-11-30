"""Real Redis/PG embedding ownership, cancellation and current-document fencing."""

import asyncio
import os
from threading import Event, get_ident
from uuid import uuid4

import pytest
import redis
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session, sessionmaker

from app.database import Base
from app.messaging.event_envelope import build_event_envelope
from app.messaging.outbox_publisher import OutboxPublisher
from app.messaging.redis_stream_bus import RedisStreamBus
from app.messaging.topics import (
    STREAM_JOB_EMBEDDING,
    STREAM_JOB_INTELLIGENCE_PROJECTIONS,
    STREAM_JOB_LIFECYCLE,
)
from app.models import Company, Job, JobEmbedding
from app.models.event_outbox import EventOutbox
from app.repositories.job_repository import JobRepository
from app.search.embedding_contract import EMBEDDING_DIMENSIONS
from app.workers import run_embedding_worker as module
from scripts.bootstrap_db import bootstrap_database
from tests.e2e.manual_job_test_support import PrefixedRedis


@pytest.fixture
def database():
    database_url = os.getenv("JOB_INTELLIGENCE_TEST_DATABASE_URL")
    if not database_url:
        pytest.skip("JOB_INTELLIGENCE_TEST_DATABASE_URL is not configured")
    if not (make_url(database_url).database or "").endswith("_test"):
        pytest.fail("Embedding worker tests require a dedicated *_test database")
    engine = create_engine(database_url)
    bootstrap_database(db_engine=engine)
    factory = sessionmaker(bind=engine)
    with factory() as db:
        company = Company(company_id="embedding-owner", source_site="jobsdb",
                          source_company_id="embedding-owner", name="Embedding Owner")
        db.add(company)
        db.flush()
        job = Job(job_id="embedding-owner", source_site="jobsdb", source_job_id="embedding-owner",
                  company_id=company.id, title="Platform Engineer", description="Build Python platforms")
        db.add(job)
        db.flush()
        identity = job.id
        db.commit()
    try:
        yield engine, factory, identity
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


@pytest.fixture
def broker():
    url = os.getenv("MANUAL_JOB_TEST_REDIS_URL")
    if not url:
        pytest.skip("MANUAL_JOB_TEST_REDIS_URL is not configured")
    prefix = f"manual-lifecycle-test:embedding-owner:{uuid4()}:"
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


class Model:
    def __init__(self):
        self.inputs = []
        self.threads = []

    def encode(self, document, *, normalize_embeddings):
        assert normalize_embeddings is True
        self.inputs.append(document)
        self.threads.append(get_ident())
        return [1.0] + [0.0] * (EMBEDDING_DIMENSIONS - 1)


def worker_for(database, broker, *, model=None, factory=None):
    _engine, default_factory, _identity = database
    _connection, bus, _prefix = broker
    return module.EmbeddingWorkerService(
        bus=bus, outbox_publisher=OutboxPublisher(stream_bus=bus),
        session_factory=factory or default_factory, embedding_model=model or Model(),
        group_name="owners", consumer_name="owner",
    )


def envelope(identity, kind="job.description_changed"):
    return build_event_envelope(event_type=kind, aggregate_type="job",
                                aggregate_id=str(identity), payload={"job_id": str(identity)})


def claim(broker, identity, *, topic=STREAM_JOB_LIFECYCLE, kind="job.description_changed"):
    _connection, bus, _prefix = broker
    bus.publish(topic, envelope(identity, kind))
    return bus.consume_group(topic, "owners", "owner", block_ms=10)[0]


def pending_count(broker, topic=STREAM_JOB_LIFECYCLE):
    connection, _bus, prefix = broker
    return connection.xpending(prefix + topic, "owners")["pending"]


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
@pytest.mark.parametrize("topic", [STREAM_JOB_LIFECYCLE, STREAM_JOB_INTELLIGENCE_PROJECTIONS])
@pytest.mark.parametrize("cancel", [False, True])
async def test_actual_redis_poll_is_off_loop_and_cancelled_claim_is_reclaimable(
    database, broker, monkeypatch, topic, cancel,
):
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
            pytest.fail("Actual owned XREADGROUP was not observed while the loop was available")
        assert not finished.is_set() and len(threads) == 1
        assert threads[0] != get_ident()
        if cancel:
            requested_cancel = True
            await cancel_twice(task)
    finally:
        bus.publish(topic, envelope(database[2], "owned.ignored"))
        await settle(task, cancel=requested_cancel)
    assert finished.is_set()
    if cancel:
        assert pending_count(broker, topic) == 1
        messages = original(topic, "owners", "reclaim-owner", block_ms=10, reclaim_idle_ms=0)
        assert len(messages) == 1
        await worker._handle_message(messages[0], topic=topic)
    assert pending_count(broker, topic) == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("branch", ["ignored", "blank", "current", "changed"])
@pytest.mark.parametrize("cancel", [False, True])
async def test_each_real_ack_is_off_loop_and_started_ack_drains(
    database, broker, monkeypatch, branch, cancel,
):
    engine, factory, identity = database
    ownership = []

    class OwnedSession(Session):
        def __init__(self, *args, **kwargs):
            ownership.append(("create", get_ident()))
            super().__init__(*args, **kwargs)

        def close(self):
            ownership.append(("close", get_ident()))
            return super().close()

    worker = worker_for(database, broker, factory=sessionmaker(bind=engine, class_=OwnedSession))
    if branch == "blank":
        with factory() as db:
            db.get(Job, identity).description = None
            db.commit()
    if branch == "current":
        await worker._handle_message(claim(broker, identity))
    ownership.clear()
    message = claim(broker, identity, kind="owned.ignored" if branch == "ignored" else "job.description_changed")
    _connection, bus, _prefix = broker
    original = bus.ack
    entered, release, expired, finished = Event(), Event(), Event(), Event()
    threads = []

    def ack(*args):
        assert [entry[0] for entry in ownership] == ([] if branch == "ignored" else ["create", "close"])
        if ownership:
            assert ownership[0][1] == ownership[1][1] != loop_thread
        threads.append(get_ident())
        entered.set()
        if not release.wait(1):
            expired.set()
        result = original(*args)
        finished.set()
        return result

    monkeypatch.setattr(bus, "ack", ack)
    loop_thread = get_ident()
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
@pytest.mark.parametrize("branch", ["ignored", "blank", "current", "changed"])
async def test_ack_failure_retains_pending_and_replay_does_not_duplicate_encoding(
    database, broker, monkeypatch, branch,
):
    _engine, factory, identity = database
    worker = worker_for(database, broker)
    if branch == "blank":
        with factory() as db:
            db.get(Job, identity).description = None
            db.commit()
    if branch == "current":
        await worker._handle_message(claim(broker, identity))
    message = claim(broker, identity, kind="owned.ignored" if branch == "ignored" else "job.description_changed")
    _connection, bus, _prefix = broker
    original = bus.ack
    threads = []

    def fail_ack(*args):
        threads.append(get_ident())
        raise RuntimeError("Owned XACK transport failure")

    monkeypatch.setattr(bus, "ack", fail_ack)
    with pytest.raises(RuntimeError, match="Owned XACK transport failure"):
        await worker._handle_message(message)
    assert len(threads) == 1 and threads[0] != get_ident()
    assert pending_count(broker) == 1
    monkeypatch.setattr(bus, "ack", original)
    reclaimed = bus.consume_group(STREAM_JOB_LIFECYCLE, "owners", "reclaim", block_ms=10, reclaim_idle_ms=0)
    assert len(reclaimed) == 1
    await worker._handle_message(reclaimed[0])
    assert pending_count(broker) == 0
    assert len(worker.embedding_model.inputs) == int(branch in {"current", "changed"})
    with factory() as db:
        assert (db.get(JobEmbedding, identity) is not None) == (branch in {"current", "changed"})
        assert db.query(EventOutbox).filter(EventOutbox.event_type == "job.embedded").count() == int(branch in {"current", "changed"})


@pytest.mark.asyncio
@pytest.mark.parametrize("cancel", [False, True])
async def test_real_sql_lock_phase_drains_session_before_ack(database, broker, cancel):
    engine, factory, identity = database
    order = []

    class OwnedSession(Session):
        def __init__(self, *args, **kwargs):
            order.append(("create", get_ident()))
            super().__init__(*args, **kwargs)
            self.execute(text("SET statement_timeout='1500ms'"))

        def close(self):
            order.append(("close", get_ident()))
            return super().close()

    worker = worker_for(database, broker, factory=sessionmaker(bind=engine, class_=OwnedSession))
    message = claim(broker, identity)
    holder = factory()
    holder.query(Job).filter(Job.id == identity).with_for_update().one()
    task = asyncio.create_task(worker._handle_message(message))
    requested_cancel = False
    try:
        for _ in range(80):
            def observed():
                with engine.connect() as connection:
                    return connection.execute(text(
                        "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() "
                        "AND wait_event_type='Lock' AND cardinality(pg_blocking_pids(pid))>0"
                    )).first() is not None
            if await asyncio.to_thread(observed):
                break
            await asyncio.sleep(0.005)
        else:
            pytest.fail("Actual Job row-lock wait was not observed while async loop was available")
        assert order == [("create", order[0][1])] and order[0][1] != get_ident()
        if cancel:
            requested_cancel = True
            await cancel_twice(task)
    finally:
        holder.rollback()
        holder.close()
        await settle(task, cancel=requested_cancel)
    assert [entry[0] for entry in order] == ["create", "close"]
    assert order[0][1] == order[1][1] != get_ident()
    assert pending_count(broker) == int(cancel)
    with factory() as db:
        assert db.get(JobEmbedding, identity).document_text == "Build Python platforms"
    if cancel:
        _connection, bus, _prefix = broker
        reclaimed = bus.consume_group(STREAM_JOB_LIFECYCLE, "owners", "reclaim", block_ms=10, reclaim_idle_ms=0)
        await worker._handle_message(reclaimed[0])
        assert len(worker.embedding_model.inputs) == 1
        assert pending_count(broker) == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("cancel", [False, True])
async def test_encoding_holds_current_job_lock_and_edit_invalidates_old_projection(database, broker, cancel):
    engine, factory, identity = database
    entered, release, expired = Event(), Event(), Event()

    class BlockingModel(Model):
        def encode(self, document, *, normalize_embeddings):
            entered.set()
            if not release.wait(2):
                expired.set()
            return super().encode(document, normalize_embeddings=normalize_embeddings)

    model = BlockingModel()
    worker = worker_for(database, broker, model=model)
    message = claim(broker, identity)
    task = asyncio.create_task(worker._handle_message(message))
    edit = None
    requested_cancel = False

    def write():
        with factory() as db:
            JobRepository().upsert_source_job(db, {
                "source_site": "jobsdb", "source_job_id": "embedding-owner",
                "description": "Operate Kubernetes clusters",
            })

    try:
        assert await asyncio.to_thread(entered.wait, 3)
        assert not expired.is_set()
        edit = asyncio.create_task(asyncio.to_thread(write))
        for _ in range(80):
            def observed():
                with engine.connect() as connection:
                    return connection.execute(text(
                        "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() "
                        "AND wait_event_type='Lock' AND cardinality(pg_blocking_pids(pid))>0"
                    )).first() is not None
            if await asyncio.to_thread(observed):
                break
            await asyncio.sleep(0.005)
        else:
            pytest.fail("Source edit did not wait for actual in-flight encoding Job lock")
        if cancel:
            requested_cancel = True
            await cancel_twice(task)
    finally:
        release.set()
        await settle(task, cancel=requested_cancel)
        if edit is not None:
            await edit
    assert len(model.threads) == 1 and model.threads[0] != get_ident()
    with factory() as db:
        assert db.get(Job, identity).description == "Operate Kubernetes clusters"
        assert db.get(JobEmbedding, identity) is None
        worker.outbox_publisher.publish_pending_batch(db)
    assert pending_count(broker) == int(cancel)
    if cancel:
        _connection, bus, _prefix = broker
        reclaimed = bus.consume_group(STREAM_JOB_LIFECYCLE, "owners", "reclaim", block_ms=10, reclaim_idle_ms=0)
        await worker._handle_message(reclaimed[0])
    await worker.run_once()
    with factory() as db:
        assert db.get(JobEmbedding, identity).document_text == "Operate Kubernetes clusters"
        assert db.query(EventOutbox).filter(EventOutbox.event_type == "job.embedded").count() == 2
    assert model.inputs == ["Build Python platforms", "Operate Kubernetes clusters"]
    assert pending_count(broker) == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("failure", ["model", "publisher", "missing"])
async def test_errors_close_without_ack_and_reclaim_preserves_idempotence(database, broker, monkeypatch, failure):
    engine, factory, identity = database
    ownership = []

    class OwnedSession(Session):
        def __init__(self, *args, **kwargs):
            ownership.append(("create", get_ident()))
            super().__init__(*args, **kwargs)

        def rollback(self):
            ownership.append(("rollback", get_ident()))
            return super().rollback()

        def close(self):
            ownership.append(("close", get_ident()))
            return super().close()

    worker = worker_for(database, broker, factory=sessionmaker(bind=engine, class_=OwnedSession))
    message = claim(broker, uuid4() if failure == "missing" else identity)
    if failure == "model":
        original = worker.embedding_model.encode
        monkeypatch.setattr(worker.embedding_model, "encode", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("owned model failure")))
    if failure == "publisher":
        original = worker.outbox_publisher.publish_pending_batch
        monkeypatch.setattr(worker.outbox_publisher, "publish_pending_batch", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("owned publication failure")))
    with pytest.raises(ValueError if failure == "missing" else RuntimeError):
        await worker._handle_message(message)
    assert [entry[0] for entry in ownership] == ["create", "rollback", "close"]
    assert len({entry[1] for entry in ownership}) == 1 and ownership[0][1] != get_ident()
    assert pending_count(broker) == 1
    with factory() as db:
        assert (db.get(JobEmbedding, identity) is not None) == (failure == "publisher")
    if failure == "missing":
        return
    target = worker.embedding_model if failure == "model" else worker.outbox_publisher
    attribute = "encode" if failure == "model" else "publish_pending_batch"
    monkeypatch.setattr(target, attribute, original)
    _connection, bus, _prefix = broker
    reclaimed = bus.consume_group(STREAM_JOB_LIFECYCLE, "owners", "reclaim", block_ms=10, reclaim_idle_ms=0)
    await worker._handle_message(reclaimed[0])
    assert pending_count(broker) == 0 and len(worker.embedding_model.inputs) == 1
    with factory() as db:
        # Post-commit publisher failure retains a durable pending embedded event;
        # hash-current replay ACKs without duplicating it. Maintenance can publish it.
        result = worker.outbox_publisher.publish_pending_batch(db)
        assert result.failed_count == 0
        assert db.query(EventOutbox).filter(EventOutbox.event_type == "job.embedded").count() == 1
    connection, _bus, prefix = broker
    assert connection.xlen(prefix + STREAM_JOB_EMBEDDING) == 1


@pytest.mark.asyncio
@pytest.mark.parametrize("cancel", [False, True])
async def test_async_main_drains_model_and_group_construction(database, broker, monkeypatch, cancel):
    entered, release, expired, finished = Event(), Event(), Event(), Event()
    threads = []
    constructor = module.EmbeddingWorkerService
    initialization = []
    original_group = broker[1].ensure_group

    def model_factory():
        initialization.append(("model", get_ident()))
        return Model()

    def ensure_group(*args):
        initialization.append(("group", get_ident()))
        return original_group(*args)

    monkeypatch.setattr(module, "_build_default_embedding_model", model_factory)
    monkeypatch.setattr(broker[1], "ensure_group", ensure_group)

    def build():
        threads.append(get_ident())
        entered.set()
        if not release.wait(1):
            expired.set()
        worker = constructor(bus=broker[1], session_factory=database[1],
                             group_name="owners", consumer_name="owner")
        finished.set()
        return worker

    monkeypatch.setattr(module, "EmbeddingWorkerService", build)
    task = asyncio.create_task(module.main())
    try:
        assert await asyncio.to_thread(entered.wait, 2)
        assert not expired.is_set() and threads[0] != get_ident()
        if cancel:
            await cancel_twice(task)
    finally:
        release.set()
        # Main is infinite; cancel even when an earlier assertion fails.
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
    assert finished.is_set()
    assert [entry[0] for entry in initialization] == ["model", "group", "group"]
    assert all(entry[1] == threads[0] != get_ident() for entry in initialization)
    connection, _bus, prefix = broker
    for topic in (STREAM_JOB_LIFECYCLE, STREAM_JOB_INTELLIGENCE_PROJECTIONS):
        assert connection.xinfo_groups(prefix + topic)[0]["name"] == "owners"
