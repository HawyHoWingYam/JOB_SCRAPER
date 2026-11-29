"""Real PostgreSQL/Redis input settlement and durable dead-letter regressions."""

import asyncio
from dataclasses import replace
from datetime import timedelta
import os
from threading import Event

import pytest
from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session, sessionmaker

from app.database import Base
from app.messaging.topics import STREAM_JOB_INGEST, STREAM_JOB_INGEST_DEAD_LETTER
from app.models import Company, Job
from app.models.crawl_job import CrawlJob, CrawlJobEvent
from app.models.crawl_job_listing import CrawlJobListing
from app.models.event_outbox import EventOutbox
from app.utils.time import utc_now
from tests.db_test_helpers import bootstrap_database
from tests import test_ingest_worker_io as owned

broker = owned.broker


@pytest.fixture
def database():
    database_url = os.getenv("JOB_INTELLIGENCE_TEST_DATABASE_URL")
    if not database_url:
        pytest.skip("JOB_INTELLIGENCE_TEST_DATABASE_URL is not configured")
    if not (make_url(database_url).database or "").endswith("_test"):
        pytest.fail("Ingest settlement tests require a dedicated *_test database")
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


def claim_value(broker, value):
    bus = broker[1]
    bus.publish(STREAM_JOB_INGEST, value)
    return bus.consume_group(STREAM_JOB_INGEST, "owners", "owner", block_ms=10)[0]


def assert_one_settlement(database, broker, *, valid=True, count=1):
    with database[1]() as db:
        metrics = db.get(CrawlJob, database[2]).metrics
        assert metrics["ingest_items_settled"] == count
        assert db.query(CrawlJobEvent).filter_by(crawl_job_id=database[2]).count() == count
        assert db.query(Job).count() == db.query(Company).count() == int(valid)
        assert db.query(EventOutbox).filter_by(event_type="ingest.message_settled").count() == count
        if not valid:
            assert metrics["ingest_dead_lettered"] == count
            assert db.query(EventOutbox).filter_by(event_type="ingest.message_dead_lettered").count() == count
    assert owned.pending_count(broker) == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("source", ["jobsdb", "ctgoodjobs", "offertoday"])
@pytest.mark.parametrize("valid", [False, True])
async def test_republished_event_settles_once_after_ack_loss(database, broker, monkeypatch, source, valid):
    worker = owned.worker_for(database, broker)
    value = owned.envelope(database, source=source, valid=valid)
    message = claim_value(broker, value)
    original = broker[1].ack

    def fail_ack(*args):
        raise RuntimeError("Owned ACK response unavailable")

    monkeypatch.setattr(broker[1], "ack", fail_ack)
    with pytest.raises(RuntimeError, match="Owned ACK response unavailable"):
        await worker._handle_message(message)
    assert owned.pending_count(broker) == 1
    monkeypatch.setattr(broker[1], "ack", original)
    await worker._handle_message(owned.reclaimed(broker))
    second = claim_value(broker, value)
    assert second.message_id != message.message_id
    await worker._handle_message(second)
    assert_one_settlement(database, broker, valid=valid)
    if not valid:
        assert broker[0].xlen(broker[2] + STREAM_JOB_INGEST_DEAD_LETTER) == 1


@pytest.mark.asyncio
@pytest.mark.parametrize("valid", [False, True])
async def test_applied_ack_with_lost_response_and_republished_input_settles_once(database, broker, monkeypatch, valid):
    worker = owned.worker_for(database, broker)
    value = owned.envelope(database, valid=valid)
    message = claim_value(broker, value)
    original = broker[1].ack

    def applied_ack(*args):
        original(*args)
        raise RuntimeError("Owned applied ACK response lost")

    monkeypatch.setattr(broker[1], "ack", applied_ack)
    with pytest.raises(RuntimeError, match="Owned applied ACK response lost"):
        await worker._handle_message(message)
    assert owned.pending_count(broker) == 0
    monkeypatch.setattr(broker[1], "ack", original)
    await worker._handle_message(claim_value(broker, value))
    assert_one_settlement(database, broker, valid=valid)
    if not valid:
        assert broker[0].xlen(broker[2] + STREAM_JOB_INGEST_DEAD_LETTER) == 1


@pytest.mark.asyncio
@pytest.mark.parametrize("source", ["jobsdb", "ctgoodjobs", "offertoday"])
async def test_old_committed_replay_cannot_restore_superseded_source_facts(database, broker, source):
    worker = owned.worker_for(database, broker)
    first = owned.envelope(database, source=source)
    second = owned.envelope(database, source=source, description="Operate Kubernetes clusters")
    await worker._handle_message(claim_value(broker, first))
    await worker._handle_message(claim_value(broker, second))
    await worker._handle_message(claim_value(broker, first))
    with database[1]() as db:
        assert db.query(Job).one().description == "Operate Kubernetes clusters"
        assert db.get(CrawlJob, database[2]).metrics["ingest_items_settled"] == 2
        assert db.query(EventOutbox).filter_by(event_type="job.ingested").count() == 2
        assert db.query(EventOutbox).filter_by(event_type="ingest.message_settled").count() == 2


@pytest.mark.asyncio
@pytest.mark.parametrize("valid", [False, True])
async def test_concurrent_same_input_waits_on_real_identity_lock(database, broker, monkeypatch, valid):
    worker = owned.worker_for(database, broker)
    value = owned.envelope(database, valid=valid)
    first, second = claim_value(broker, value), claim_value(broker, value)
    entered, release = Event(), Event()
    method = "_persist_event" if valid else "_record_ingest_failure"
    original = getattr(worker, method)
    calls = []

    def held(*args, **kwargs):
        calls.append(True)
        entered.set()
        assert release.wait(2), "Owned identity hold not released"
        return original(*args, **kwargs)

    monkeypatch.setattr(worker, method, held)
    tasks = [asyncio.create_task(worker._handle_message(first))]
    try:
        assert await asyncio.to_thread(entered.wait, 3)
        tasks.append(asyncio.create_task(worker._handle_message(second)))
        for _ in range(80):
            def observed():
                with database[0].connect() as db:
                    return db.execute(text("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() "
                                           "AND wait_event='advisory' AND cardinality(pg_blocking_pids(pid))>0")).first() is not None
            if await asyncio.to_thread(observed):
                break
            await asyncio.sleep(0.005)
        else:
            pytest.fail("Same input did not wait on actual PostgreSQL advisory identity lock")
    finally:
        release.set()
        results = await asyncio.gather(*tasks, return_exceptions=True)
    assert not any(isinstance(result, BaseException) for result in results)
    assert calls == [True]
    assert_one_settlement(database, broker, valid=valid)


@pytest.mark.asyncio
@pytest.mark.parametrize("valid", [False, True])
async def test_distinct_input_identities_with_same_payload_remain_distinct(database, broker, valid):
    worker = owned.worker_for(database, broker)
    for _ in range(2):
        await worker._handle_message(claim_value(broker, owned.envelope(database, valid=valid)))
    assert_one_settlement(database, broker, valid=valid, count=2)


@pytest.mark.asyncio
@pytest.mark.parametrize("field", ["description", "source_job_id"])
async def test_identity_payload_conflict_preserves_original_result(database, broker, field):
    worker = owned.worker_for(database, broker)
    value = owned.envelope(database)
    await worker._handle_message(claim_value(broker, value))
    payload = {**value.payload, "job": {**value.payload["job"], field: "Changed conflict value"}}
    conflicting = claim_value(broker, replace(value, payload=payload))
    with pytest.raises(RuntimeError, match="different.*payload"):
        await worker._handle_message(conflicting)
    assert owned.pending_count(broker) == 1
    with database[1]() as db:
        assert db.query(Job).one().description == "Build Python platforms"
        assert db.query(Job).count() == 1
        assert db.get(CrawlJob, database[2]).metrics["ingest_items_settled"] == 1


@pytest.mark.asyncio
async def test_missing_event_identity_fails_before_business_writes(database, broker):
    worker = owned.worker_for(database, broker)
    # Redis decodes dataclasses without enforcing a nonblank event ID.
    message = claim_value(broker, replace(owned.envelope(database), event_id=""))
    with pytest.raises(ValueError, match="event_id"):
        await worker._handle_message(message)
    with database[1]() as db:
        assert db.query(Job).count() == db.query(Company).count() == 0
        assert db.get(CrawlJob, database[2]).metrics == {}
    assert owned.pending_count(broker) == 1


@pytest.mark.asyncio
async def test_source_service_namespaces_and_envelope_time_do_not_replace_identity(database, broker):
    worker = owned.worker_for(database, broker)
    value = owned.envelope(database)
    await worker._handle_message(claim_value(broker, value))
    await worker._handle_message(claim_value(broker, replace(value, occurred_at="2026-10-10T12:00:00Z")))
    await worker._handle_message(claim_value(broker, replace(value, source_service="another-publisher")))
    assert_one_settlement(database, broker, count=2)


@pytest.mark.asyncio
@pytest.mark.parametrize("valid", [False, True])
async def test_failed_final_commit_rolls_back_metrics_receipt_and_tentative_rows(database, broker, valid):
    class FailingSession(Session):
        pass

    failed = []

    def fail_commit(session):
        if not session.in_nested_transaction() and not failed:
            failed.append(True)
            raise RuntimeError("Owned final commit failure")

    event.listen(FailingSession, "before_commit", fail_commit)
    worker = owned.worker_for(database, broker, factory=sessionmaker(bind=database[0], class_=FailingSession))
    message = claim_value(broker, owned.envelope(database, valid=valid))
    with pytest.raises(RuntimeError, match="Owned final commit failure"):
        await worker._handle_message(message)
    with database[1]() as db:
        assert db.get(CrawlJob, database[2]).metrics == {}
        assert db.query(Job).count() == db.query(Company).count() == 0
        assert db.query(EventOutbox).count() == db.query(CrawlJobEvent).count() == 0
    await worker._handle_message(owned.reclaimed(broker))
    assert_one_settlement(database, broker, valid=valid)


@pytest.mark.asyncio
@pytest.mark.parametrize("applied_before_error", [False, True])
async def test_dead_letter_transport_retry_is_durable_without_recounting(database, broker, monkeypatch, applied_before_error):
    worker = owned.worker_for(database, broker)
    value = owned.envelope(database, valid=False)
    original = broker[1].publish

    def fail(topic, envelope):
        if topic == STREAM_JOB_INGEST_DEAD_LETTER:
            if applied_before_error:
                original(topic, envelope)
            raise RuntimeError("Owned dead-letter response unavailable")
        return original(topic, envelope)

    message = claim_value(broker, value)
    monkeypatch.setattr(broker[1], "publish", fail)
    await worker._handle_message(message)
    assert_one_settlement(database, broker, valid=False)
    with database[1]() as db:
        row = db.query(EventOutbox).filter_by(event_type="ingest.message_dead_lettered").one()
        assert row.status == "pending" and row.attempt_count == 1
        assert row.payload["original_event_id"] == value.event_id
        assert row.payload["original_message_id"] == message.message_id
    monkeypatch.setattr(broker[1], "publish", original)
    await worker._handle_message(claim_value(broker, value))
    with database[1]() as db:
        result = worker.outbox_publisher.publish_pending_batch(db, now=utc_now() + timedelta(minutes=10))
        assert result.failed_count == 0
        assert db.query(EventOutbox).filter_by(event_type="ingest.message_dead_lettered").one().status == "published"
    assert_one_settlement(database, broker, valid=False)
    # An applied XADD with a lost response can duplicate transport delivery.
    assert broker[0].xlen(broker[2] + STREAM_JOB_INGEST_DEAD_LETTER) == 1 + int(applied_before_error)


@pytest.mark.asyncio
@pytest.mark.parametrize("valid", [False, True])
async def test_inputs_without_crawl_still_replay_one_committed_outcome(database, broker, valid):
    worker = owned.worker_for(database, broker)
    value = owned.envelope(database, valid=valid)
    value = replace(value, aggregate_id="no-crawl", payload={"job": value.payload["job"]})
    await worker._handle_message(claim_value(broker, value))
    await worker._handle_message(claim_value(broker, value))
    with database[1]() as db:
        assert db.query(Job).count() == int(valid)
        assert db.query(EventOutbox).filter_by(event_type="ingest.message_settled").count() == 1
        assert db.query(CrawlJobEvent).count() == 0
    if not valid:
        assert broker[0].xlen(broker[2] + STREAM_JOB_INGEST_DEAD_LETTER) == 1


@pytest.mark.asyncio
async def test_replay_receipt_query_uses_existing_aggregate_identity_index(database, broker):
    worker = owned.worker_for(database, broker)
    value = owned.envelope(database)
    await worker._handle_message(claim_value(broker, value))
    with database[1]() as db:
        db.bulk_insert_mappings(EventOutbox, [{
            "topic": "unrelated", "aggregate_type": "job", "aggregate_id": f"unrelated-{index}",
            "event_type": "unrelated", "source_service": "owned", "payload": {}, "status": "published",
        } for index in range(5000)])
        db.commit()
        db.execute(text("ANALYZE event_outbox"))
        db.commit()
    queries = []

    def observe(_connection, _cursor, statement, parameters, _context, _many):
        if statement.startswith("SELECT event_outbox.") and "event_outbox.aggregate_id =" in statement:
            queries.append((statement, parameters))

    event.listen(database[0], "before_cursor_execute", observe)
    try:
        await worker._handle_message(claim_value(broker, value))
    finally:
        event.remove(database[0], "before_cursor_execute", observe)
    assert len(queries) == 1
    with database[0].connect() as db:
        statement, parameters = queries[0]
        plan = db.exec_driver_sql("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + statement, parameters).scalar_one()
    assert "ix_event_outbox_aggregate_id" in str(plan)
    assert_one_settlement(database, broker)


@pytest.mark.asyncio
@pytest.mark.parametrize("second_valid", [False, True])
async def test_replay_does_not_release_automatic_ai_before_next_input_settles(database, broker, second_valid):
    from app.services.ai_runtime_settings_service import AIRuntimeSettingsService
    from app.services.enrichment_run_service import EnrichmentRunService
    from tests.e2e.settings_readiness_smoke_api import seed_ready_profiles

    with database[1]() as db:
        seed_ready_profiles(AIRuntimeSettingsService(db))
        crawl = db.get(CrawlJob, database[2])
        crawl.status = "completed"
        crawl.metrics = {"items_emitted": 2}
        db.commit()
    worker = owned.worker_for(database, broker)
    first = owned.envelope(database)
    await worker._handle_message(claim_value(broker, first))
    await worker._handle_message(claim_value(broker, first))
    with database[1]() as db:
        service = EnrichmentRunService(db)
        service.append_job_to_crawl_auto_run(crawl_job_id=str(database[2]), job_id=str(db.query(Job).one().id))
        run = service.get_crawl_auto_run(str(database[2]))
        assert service.describe_pending_gate(run) == {
            "reason": "waiting_for_ingest_settle", "emitted_items": 2,
            "settled_items": 1, "crawl_job_status": "completed",
        }
        assert service.promote_next_ready_waiting_run() is None
        db.commit()
    second = owned.envelope(database, valid=second_valid)
    second = replace(second, payload={**second.payload, "job": {**second.payload["job"], "source_job_id": "second"}})
    await worker._handle_message(claim_value(broker, second))
    with database[1]() as db:
        service = EnrichmentRunService(db)
        if second_valid:
            job = db.query(Job).filter_by(source_job_id="second").one()
            service.append_job_to_crawl_auto_run(crawl_job_id=str(database[2]), job_id=str(job.id))
        run = service.get_crawl_auto_run(str(database[2]))
        assert service.describe_pending_gate(run) == {"reason": "queued_for_execution"}
        assert service.promote_next_ready_waiting_run().id == run.id
        assert run.total_items == 1 + int(second_valid)
        assert db.get(CrawlJob, database[2]).metrics["ingest_items_settled"] == 2
        db.commit()
