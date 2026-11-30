from __future__ import annotations

import os
import asyncio
import csv
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from io import StringIO
import json
from threading import Event
import time
from uuid import uuid4
from unittest.mock import Mock

from fastapi import FastAPI
from fastapi.testclient import TestClient
import httpx
import pytest
from sqlalchemy import create_engine, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import sessionmaker

from app.api import jobs as jobs_api, retrieval
from app.database import Base, get_db
from app.job_intelligence.foundation import Provenance
from app.job_intelligence.source_attributes import (
    EMPLOYMENT_TYPE_SEEDS,
    JobsDBSourceEvidenceAdapter,
)
from app.models import Company, Job
from app.models.event_outbox import EventOutbox
from app.models.job_embedding import JobEmbedding
from app.models.source_job_attributes import EmploymentType
from app.repositories.job_repository import JobRepository
from app.search.embedding_contract import EMBEDDING_DIMENSIONS
from app.services.embedding_document_builder import EmbeddingDocumentBuilder
from app.services.jobsdb_detail_repair_service import JobsDBDetailRepairService
from app.services.retrieval_client import RetrievalClient
from app.services.retrieval_service import RetrievalService
from app.messaging.outbox_publisher import OutboxPublisher
from app.messaging.redis_stream_bus import RedisStreamBus
from app.messaging.event_envelope import build_event_envelope
from app.messaging.topics import (
    STREAM_JOB_LIFECYCLE,
    STREAM_JOB_INTELLIGENCE_PROJECTIONS,
    STREAM_JOB_EMBEDDING,
    STREAM_JOB_INGEST,
)
from app.sources.contracts import build_jobsdb_listing_canonical_job
from app.sources.jobsdb.parsers import parse_search_response
from app.workers.run_embedding_worker import EmbeddingWorkerService
from app.workers.run_ingest_worker import IngestWorkerService
from e2e.manual_job_test_support import PrefixedRedis


@pytest.fixture()
def database():
    database_url = os.getenv("JOB_INTELLIGENCE_TEST_DATABASE_URL")
    if not database_url:
        pytest.skip("JOB_INTELLIGENCE_TEST_DATABASE_URL is not configured")
    if not (make_url(database_url).database or "").endswith("_test"):
        pytest.fail("Collected Job lifecycle tests require a dedicated *_test database")
    engine = create_engine(database_url)
    with engine.begin() as connection:
        connection.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        connection.execute(text("CREATE EXTENSION IF NOT EXISTS pg_trgm"))
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    with factory() as db:
        db.add_all(
            EmploymentType(code=code, label=label, sort_order=order)
            for code, label, order in EMPLOYMENT_TYPE_SEEDS
        )
        db.commit()
    try:
        yield factory
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


def _create(database, *, source_site="jobsdb", description="Build Python platforms"):
    with database() as db:
        company = Company(
            company_id=f"{source_site}-company",
            source_site=source_site,
            source_company_id="company",
            name="Collected Lifecycle Company",
        )
        db.add(company)
        db.flush()
        job, action = JobRepository().upsert_source_job(
            db,
            {
                "job_id": f"{source_site}-lifecycle",
                "source_site": source_site,
                "source_job_id": "lifecycle",
                "title": "Collected Platform Engineer",
                "description": description,
                "company_id": company.id,
            },
            auto_commit=False,
        )
        assert action == "created"
        db.commit()
        return job.id


@pytest.mark.parametrize("source_site", ["jobsdb", "ctgoodjobs", "offertoday"])
def test_direct_source_creation_durably_schedules_description_search(
    database, source_site
):
    identity = _create(database, source_site=source_site)
    with database() as db:
        job = db.get(Job, identity)
        event = (
            db.query(EventOutbox)
            .filter(EventOutbox.aggregate_id == str(identity))
            .one()
        )
        assert job.description == "Build Python platforms"
        assert event.event_type == "job.description_changed"
        assert event.payload == {"job_id": str(identity)}
        assert event.status == "pending"


def _seed_vector(database, identity):
    with database() as db:
        document = EmbeddingDocumentBuilder().build_for_job(db.get(Job, identity))
        db.add(
            JobEmbedding(
                job_id=identity,
                document_text=document.document_text,
                document_hash=document.document_hash,
                embedding_dimensions=EMBEDDING_DIMENSIONS,
                embedding=[1.0] + [0.0] * (EMBEDDING_DIMENSIONS - 1),
            )
        )
        db.query(EventOutbox).delete()
        db.commit()


def _repair_detail(**changes):
    return {
        "title": "Repaired Platform Engineer",
        "description_html": "<p>Operate Kubernetes clusters</p>",
        "source_attribute_evidence": JobsDBSourceEvidenceAdapter()
        .extract(
            {
                "workTypes": ["Contract"],
            },
            provenance=Provenance(
                method="test-repaired-detail",
                source_site="jobsdb",
                evidence_refs=(),
                captured_at=datetime(2026, 10, 7, tzinfo=UTC),
            ),
        )
        .to_payload(),
        **changes,
    }


def test_jobsdb_repaired_description_invalidates_old_vector_and_schedules_rebuild(
    database,
):
    identity = _create(database)
    _seed_vector(database, identity)
    with database() as db:
        JobsDBDetailRepairService(db).apply_parsed_detail(
            db.get(Job, identity), _repair_detail()
        )
        db.commit()
    with database() as db:
        assert db.get(Job, identity).description == "<p>Operate Kubernetes clusters</p>"
        assert db.get(JobEmbedding, identity) is None
        assert [
            row.event_type for row in db.query(EventOutbox).order_by(EventOutbox.id)
        ] == [
            "job.source_attributes_changed",
            "job.description_changed",
        ]


def _upsert(db, identity, changes, *, auto_commit=False, skip_existing=False):
    job = db.get(Job, identity)
    return JobRepository().upsert_source_job(
        db,
        {
            "source_site": job.source_site,
            "source_job_id": job.source_job_id,
            **changes,
        },
        auto_commit=auto_commit,
        skip_existing=skip_existing,
    )


@pytest.mark.parametrize("source_site", ["jobsdb", "ctgoodjobs", "offertoday"])
@pytest.mark.parametrize("auto_commit", [False, True])
def test_description_update_atomically_removes_old_search_and_enqueues_current_work(
    database,
    source_site,
    auto_commit,
):
    identity = _create(database, source_site=source_site)
    _seed_vector(database, identity)
    with database() as db:
        _, action = _upsert(
            db,
            identity,
            {"description": "Operate Kubernetes clusters"},
            auto_commit=auto_commit,
        )
        assert action == "updated"
        if not auto_commit:
            # Other readers see the old facts and vector until this write commits.
            with database() as reader:
                assert reader.get(Job, identity).description == "Build Python platforms"
                assert (
                    reader.get(JobEmbedding, identity).document_text
                    == "Build Python platforms"
                )
                assert reader.query(EventOutbox).count() == 0
            db.commit()
    with database() as db:
        assert db.get(Job, identity).description == "Operate Kubernetes clusters"
        assert db.get(JobEmbedding, identity) is None
        assert db.query(EventOutbox).one().event_type == "job.description_changed"


@pytest.mark.parametrize(
    "changes,skip_existing",
    [
        ({"description": "Build Python platforms"}, False),
        ({"description": "<p>Build Python platforms</p>"}, False),
        ({"title": "New title", "salary_min": 30000, "location": "Hong Kong"}, False),
        ({"description": "Skipped replacement"}, True),
    ],
)
def test_replay_equivalent_description_other_facts_and_skips_keep_current_vector(
    database,
    changes,
    skip_existing,
):
    identity = _create(database)
    _seed_vector(database, identity)
    with database() as db:
        old_updated_at = db.get(JobEmbedding, identity).updated_at
        _upsert(db, identity, changes, skip_existing=skip_existing)
        db.commit()
    with database() as db:
        vector = db.get(JobEmbedding, identity)
        assert vector.document_text == "Build Python platforms"
        assert vector.updated_at == old_updated_at
        assert db.query(EventOutbox).count() == 0


@pytest.mark.parametrize("writer", ["upsert", "repair"])
def test_description_write_rollback_retains_facts_vector_and_outbox(database, writer):
    identity = _create(database)
    _seed_vector(database, identity)
    with database() as db:
        if writer == "upsert":
            _upsert(db, identity, {"description": "Operate Kubernetes clusters"})
        else:
            JobsDBDetailRepairService(db).apply_parsed_detail(
                db.get(Job, identity), _repair_detail()
            )
        db.rollback()
    with database() as db:
        assert db.get(Job, identity).description == "Build Python platforms"
        assert db.get(JobEmbedding, identity).document_text == "Build Python platforms"
        assert db.query(EventOutbox).count() == 0


@pytest.mark.parametrize("writer", ["upsert", "repair"])
def test_stale_session_reloads_current_description_before_comparing(database, writer):
    identity = _create(database)
    with database() as stale:
        job = stale.get(Job, identity)
        stale.commit()  # Keep the old ORM object without holding a transaction.
        with database() as current:
            _upsert(current, identity, {"description": "Operate Kubernetes clusters"})
            current.commit()
        _seed_vector(database, identity)
        assert job.description == "Build Python platforms"
        if writer == "upsert":
            _upsert(stale, identity, {"description": "Build Python platforms"})
        else:
            JobsDBDetailRepairService(stale).apply_parsed_detail(
                job,
                _repair_detail(
                    description_html="Build Python platforms",
                ),
            )
        stale.commit()
    with database() as db:
        assert db.get(Job, identity).description == "Build Python platforms"
        assert db.get(JobEmbedding, identity) is None
        assert (
            db.query(EventOutbox)
            .filter(EventOutbox.event_type == "job.description_changed")
            .count()
            == 1
        )


@pytest.mark.parametrize("description", [None, "<p> &nbsp; </p>"])
def test_blank_source_creation_has_no_rebuild_event(database, description):
    identity = _create(database, description=description)
    with database() as db:
        assert db.get(JobEmbedding, identity) is None
        assert db.query(EventOutbox).count() == 0


def test_invalid_repair_evidence_cannot_mutate_job_even_if_caller_commits(database):
    identity = _create(database)
    _seed_vector(database, identity)
    with database() as db:
        with pytest.raises(ValueError, match="no Source Job Attribute evidence"):
            JobsDBDetailRepairService(db).apply_parsed_detail(
                db.get(Job, identity),
                _repair_detail(
                    source_attribute_evidence=None,
                ),
            )
        db.commit()
    with database() as db:
        assert db.get(Job, identity).description == "Build Python platforms"
        assert db.get(JobEmbedding, identity).document_text == "Build Python platforms"
        assert db.query(EventOutbox).count() == 0


@pytest.fixture()
def stream_bus():
    redis_url = os.getenv("MANUAL_JOB_TEST_REDIS_URL")
    if not redis_url:
        pytest.skip("MANUAL_JOB_TEST_REDIS_URL is not configured")
    import redis

    connection = redis.Redis.from_url(redis_url, decode_responses=True)
    prefix = f"collected-lifecycle-test:{uuid4()}:"
    try:
        yield RedisStreamBus(PrefixedRedis(connection, prefix))
    finally:
        connection.delete(
            *(
                prefix + topic
                for topic in (
                    STREAM_JOB_LIFECYCLE,
                    STREAM_JOB_INTELLIGENCE_PROJECTIONS,
                    STREAM_JOB_EMBEDDING,
                    STREAM_JOB_INGEST,
                )
            )
        )
        connection.close()


class _Model:
    def __init__(self):
        self.inputs = []

    def encode(self, text, *, normalize_embeddings):
        self.inputs.append(text)
        return [1.0] + [0.0] * (EMBEDDING_DIMENSIONS - 1)


def _worker(database, stream_bus, model=None):
    publisher = OutboxPublisher(stream_bus=stream_bus)
    worker = EmbeddingWorkerService(
        bus=stream_bus,
        outbox_publisher=publisher,
        session_factory=database,
        embedding_model=model or _Model(),
    )
    return publisher, worker


def _publish(database, publisher):
    with database() as db:
        result = publisher.publish_pending_batch(db)
        assert result.failed_count == 0
        return result.published_count


@pytest.mark.parametrize("source_site", ["jobsdb", "ctgoodjobs", "offertoday"])
def test_direct_source_write_rebuilds_and_old_queued_events_cannot_restore_blank_search(
    database,
    stream_bus,
    source_site,
):
    identity = _create(database, source_site=source_site)
    model = _Model()
    publisher, worker = _worker(database, stream_bus, model)
    assert _publish(database, publisher) == 1
    assert asyncio.run(worker.run_once()) == 1
    with database() as db:
        vector = db.get(JobEmbedding, identity)
        assert vector.document_text == "Build Python platforms"
        assert db.get(Job, identity).ai_enriched_at is None
        old_updated_at = vector.updated_at
        # Redelivery of the same durable event must not invoke the model twice.
        row = (
            db.query(EventOutbox)
            .filter(EventOutbox.event_type == "job.description_changed")
            .one()
        )
        assert publisher.publish_row(db, row=row)
    assert asyncio.run(worker.run_once()) == 1
    assert model.inputs == ["Build Python platforms"]
    with database() as db:
        assert db.get(JobEmbedding, identity).updated_at == old_updated_at
        _upsert(db, identity, {"description": "Operate Kubernetes clusters"})
        db.commit()
    _publish(database, publisher)
    assert asyncio.run(worker.run_once()) == 1
    with database() as db:
        assert (
            db.get(JobEmbedding, identity).document_text
            == "Operate Kubernetes clusters"
        )
        _upsert(db, identity, {"description": "Pending obsolete description"})
        db.commit()
    # The obsolete rebuild is published before the latest blank write.
    _publish(database, publisher)
    with database() as db:
        _upsert(db, identity, {"description": None})
        db.commit()
    assert asyncio.run(worker.run_once()) == 1
    assert model.inputs == ["Build Python platforms", "Operate Kubernetes clusters"]
    with database() as db:
        assert db.get(JobEmbedding, identity) is None
        assert (
            db.query(EventOutbox).filter(EventOutbox.status == "pending").count() == 0
        )


@pytest.mark.parametrize("writer", ["upsert", "repair"])
def test_source_writer_waits_for_old_encoding_then_invalidates_that_vector(
    database,
    stream_bus,
    writer,
):
    identity = _create(database)
    encoding, release = Event(), Event()

    class BlockingModel(_Model):
        def encode(self, text, *, normalize_embeddings):
            encoding.set()
            if not release.wait(10):
                raise RuntimeError("Test did not release embedding")
            return super().encode(text, normalize_embeddings=normalize_embeddings)

    publisher, worker = _worker(database, stream_bus, BlockingModel())
    _publish(database, publisher)

    def write():
        with database() as db:
            if writer == "upsert":
                _upsert(db, identity, {"description": "Operate Kubernetes clusters"})
            else:
                JobsDBDetailRepairService(db).apply_parsed_detail(
                    db.get(Job, identity), _repair_detail()
                )
            db.commit()

    with ThreadPoolExecutor(max_workers=2) as executor:
        embedding = executor.submit(lambda: asyncio.run(worker.run_once()))
        try:
            assert encoding.wait(5)
            edit = executor.submit(write)
            deadline = time.monotonic() + 3
            blocked = False
            while time.monotonic() < deadline:
                with database() as db:
                    blocked = bool(
                        db.execute(
                            text(
                                "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() "
                                "AND wait_event_type='Lock' AND cardinality(pg_blocking_pids(pid))>0"
                            )
                        ).first()
                    )
                if blocked:
                    break
                time.sleep(0.02)
            assert (
                blocked
            ), "Source writer did not wait for the in-flight Job projection"
        finally:
            release.set()
        assert embedding.result(timeout=5) == 1
        edit.result(timeout=5)
    with database() as db:
        assert "Operate Kubernetes clusters" in db.get(Job, identity).description
        assert db.get(JobEmbedding, identity) is None
    _publish(database, publisher)
    assert asyncio.run(worker.run_once()) >= 1
    with database() as db:
        assert (
            db.get(JobEmbedding, identity).document_text
            == "Operate Kubernetes clusters"
        )


def test_description_rebuild_failure_is_reclaimed_from_real_redis(database, stream_bus):
    identity = _create(database)

    class FailingOnceModel(_Model):
        failed = False

        def encode(self, text, *, normalize_embeddings):
            if not self.failed:
                self.failed = True
                raise RuntimeError("Transient description embedding failure")
            return super().encode(text, normalize_embeddings=normalize_embeddings)

    publisher, worker = _worker(database, stream_bus, FailingOnceModel())
    _publish(database, publisher)
    with pytest.raises(RuntimeError, match="Transient description embedding failure"):
        asyncio.run(worker.run_once())
    owned = stream_bus.redis
    key = owned.prefix + STREAM_JOB_LIFECYCLE
    pending = owned.client.xpending_range(key, worker.group_name, "-", "+", 10)
    assert len(pending) == 1
    with database() as db:
        assert db.get(JobEmbedding, identity) is None
    owned.client.xclaim(
        key,
        worker.group_name,
        worker.consumer_name,
        min_idle_time=0,
        message_ids=[pending[0]["message_id"]],
        idle=60_001,
    )
    assert asyncio.run(worker.run_once()) == 1
    with database() as db:
        assert db.get(JobEmbedding, identity).document_text == "Build Python platforms"
    assert owned.client.xpending(key, worker.group_name)["pending"] == 0


def test_normal_ingest_keeps_metadata_event_and_both_events_encode_only_once(
    database, stream_bus
):
    parsed = parse_search_response(
        {
            "data": [
                {
                    "id": "normal-ingest",
                    "title": "Ingest Platform Engineer",
                    "teaser": "Build Python platforms",
                    "companyName": "Ingest Lifecycle Company",
                    "advertiser": {
                        "id": "ingest-company",
                        "description": "Ingest Lifecycle Company",
                    },
                    "workTypes": ["Contract"],
                }
            ]
        }
    )["jobs"][0]
    canonical = build_jobsdb_listing_canonical_job(
        parsed,
        source_url="https://hk.jobsdb.com/job/normal-ingest",
    ).to_dict()
    model = _Model()
    publisher, embedding = _worker(database, stream_bus, model)
    ingest = IngestWorkerService(
        bus=stream_bus, outbox_publisher=publisher, session_factory=database
    )
    stream_bus.publish(
        STREAM_JOB_INGEST,
        build_event_envelope(
            event_type="crawl.item_emitted",
            aggregate_type="job",
            aggregate_id="normal-ingest",
            payload={"job": canonical},
            source_service="test-source",
        ),
    )
    assert asyncio.run(ingest.run_once()) == 1
    assert asyncio.run(embedding.run_once()) >= 2
    assert model.inputs == ["Build Python platforms"]
    with database() as db:
        job = db.query(Job).filter(Job.source_job_id == "normal-ingest").one()
        assert db.get(JobEmbedding, job.id).document_text == "Build Python platforms"
        event = (
            db.query(EventOutbox).filter(EventOutbox.event_type == "job.ingested").one()
        )
        assert event.payload["job_id"] == str(job.id)
        assert event.payload["source_site"] == "jobsdb"
        assert event.payload["action"] == "created"


@pytest.mark.parametrize("skip_existing", [False, True])
def test_owned_job_skip_releases_lock_before_return(database, skip_existing):
    identity = _create(database)
    _seed_vector(database, identity)
    with database() as db:
        vector_hash = db.get(JobEmbedding, identity).document_hash
        result, action = _upsert(
            db, identity,
            {"description": "Ignored replacement" if skip_existing else "Build Python platforms"},
            auto_commit=True, skip_existing=skip_existing,
        )
        assert result.id == identity and action == "skipped"
        assert result.description == "Build Python platforms"
        with database() as contender:
            contender.query(Job).filter(Job.id == identity).with_for_update(nowait=True, of=Job).one()
        assert db.get(JobEmbedding, identity).document_hash == vector_hash
        assert db.query(EventOutbox).count() == 0


@pytest.mark.parametrize("auto_commit", [False, True])
def test_locked_job_read_timeout_obeys_transaction_owner(database, monkeypatch, auto_commit):
    identity = _create(database)
    _seed_vector(database, identity)
    with database() as holder, database() as db:
        holder.query(Job).filter(Job.id == identity).with_for_update(of=Job).one()
        db.execute(text("SET LOCAL statement_timeout = '100ms'"))
        rollback = Mock(wraps=db.rollback)
        monkeypatch.setattr(db, "rollback", rollback)
        with pytest.raises(DBAPIError) as failure:
            _upsert(db, identity, {}, auto_commit=auto_commit)
        assert failure.value.orig.pgcode == "57014"
        if auto_commit:
            rollback.assert_called_once()
            assert db.execute(text("SELECT 1")).scalar_one() == 1
        else:
            rollback.assert_not_called()
            with pytest.raises(DBAPIError) as aborted:
                db.execute(text("SELECT 1"))
            assert aborted.value.orig.pgcode == "25P02"
            db.rollback()
        holder.rollback()
    with database() as observer:
        assert observer.get(Job, identity).description == "Build Python platforms"
        assert observer.get(JobEmbedding, identity).document_text == "Build Python platforms"
        assert observer.query(EventOutbox).count() == 0


def test_minimal_blank_job_skip_releases_owned_lock(database):
    identity = _create(database, description="")
    with database() as db:
        result, action = _upsert(db, identity, {}, auto_commit=True)
        assert result.id == identity and action == "skipped"
        with database() as contender:
            contender.query(Job).filter(Job.id == identity).with_for_update(nowait=True, of=Job).one()
        assert db.get(JobEmbedding, identity) is None
        assert db.query(EventOutbox).count() == 0


@pytest.mark.parametrize("skip_existing", [False, True])
@pytest.mark.parametrize("settle", ["commit", "rollback"])
def test_caller_owned_job_skip_holds_lock_until_outer_settlement(
    database, skip_existing, settle,
):
    identity = _create(database)
    _seed_vector(database, identity)
    ready = Event()
    contender_pids = []

    def competing_write():
        with database() as writer:
            writer.execute(text("SET LOCAL statement_timeout = '5s'"))
            contender_pids.append(
                writer.execute(text("SELECT pg_backend_pid()")).scalar_one()
            )
            ready.set()
            writer.execute(
                text("UPDATE jobs SET title='Concurrent title' WHERE id=:identity"),
                {"identity": identity},
            )
            writer.commit()

    with database() as db, ThreadPoolExecutor(max_workers=1) as executor:
        result, action = _upsert(
            db, identity,
            {"description": "Ignored replacement" if skip_existing else "Build Python platforms"},
            skip_existing=skip_existing,
        )
        assert result.id == identity and action == "skipped"
        owner_pid = db.execute(text("SELECT pg_backend_pid()")).scalar_one()
        future = executor.submit(competing_write)
        try:
            assert ready.wait(3)
            blocking_observed = False
            deadline = time.monotonic() + 3
            with database() as probe:
                while time.monotonic() < deadline:
                    blockers = probe.execute(
                        text("SELECT pg_blocking_pids(:pid)"),
                        {"pid": contender_pids[0]},
                    ).scalar_one()
                    if owner_pid in blockers:
                        blocking_observed = True
                        break
                    if future.done():
                        break
                    time.sleep(0.01)
            assert blocking_observed, "Caller-owned Job skip must retain its lock"
            assert not future.done()
        finally:
            if settle == "commit":
                db.commit()
            else:
                db.rollback()
            future.result(timeout=6)
    with database() as observer:
        row = observer.get(Job, identity)
        assert row.title == "Concurrent title"
        assert row.description == "Build Python platforms"
        assert observer.get(JobEmbedding, identity).document_text == row.description
        assert observer.query(EventOutbox).count() == 0


def test_caller_owned_job_read_timeout_recovers_only_the_savepoint(database, monkeypatch):
    identity = _create(database)
    _seed_vector(database, identity)
    with database() as holder, database() as db:
        holder.query(Job).filter(Job.id == identity).with_for_update(of=Job).one()
        marker = Company(company_id="outer-marker", name="Outer transaction survives")
        db.add(marker)
        db.flush()
        marker_id = marker.id
        db.execute(text("SET LOCAL statement_timeout = '100ms'"))
        rollback = Mock(wraps=db.rollback)
        monkeypatch.setattr(db, "rollback", rollback)
        with pytest.raises(DBAPIError) as failure:
            with db.begin_nested():
                _upsert(db, identity, {}, auto_commit=False)
        assert failure.value.orig.pgcode == "57014"
        rollback.assert_not_called()
        assert db.execute(text("SELECT 1")).scalar_one() == 1
        assert db.get(Company, marker_id).name == "Outer transaction survives"
        db.commit()
        holder.rollback()
    with database() as observer:
        assert observer.get(Company, marker_id).name == "Outer transaction survives"
        assert observer.get(Job, identity).description == "Build Python platforms"
        assert observer.get(JobEmbedding, identity).document_text == "Build Python platforms"
        assert observer.query(EventOutbox).count() == 0


def _complete_table_snapshot(database):
    with database() as db:
        return {
            table.name: sorted(
                json.dumps(dict(row._mapping), default=str, sort_keys=True)
                for row in db.execute(select(table))
            )
            for table in Base.metadata.sorted_tables
        }


@pytest.mark.parametrize("source_site", ["jobsdb", "ctgoodjobs", "offertoday"])
@pytest.mark.parametrize("skip_existing", [False, True])
def test_owned_job_skip_preserves_public_detail_search_and_csv(
    database, monkeypatch, source_site, skip_existing,
):
    identity = _create(database, source_site=source_site)
    original_url = {
        "jobsdb": "https://hk.jobsdb.com/job/lifecycle",
        "ctgoodjobs": "https://jobs.ctgoodjobs.hk/job/lifecycle",
        "offertoday": "https://www.offertoday.com/hk/job/lifecycle",
    }[source_site]
    with database() as db:
        db.get(Job, identity).raw_data = {"canonical_job_url": original_url}
        db.commit()
    _seed_vector(database, identity)
    before = _complete_table_snapshot(database)
    with database() as db:
        result, action = _upsert(
            db, identity,
            {"description": "Ignored replacement" if skip_existing else "Build Python platforms"},
            auto_commit=True, skip_existing=skip_existing,
        )
        assert result.id == identity and action == "skipped"
        assert result.description == "Build Python platforms"
    assert _complete_table_snapshot(database) == before

    def owned_session():
        with database() as db:
            yield db

    class QueryModel:
        def encode(self, value, *, normalize_embeddings):
            assert value == "Python" and normalize_embeddings is True
            return [1.0] + [0.0] * (EMBEDDING_DIMENSIONS - 1)

    app = FastAPI()
    app.include_router(jobs_api.router, prefix="/api")
    app.include_router(retrieval.router, prefix="/api")
    app.dependency_overrides[get_db] = owned_session
    monkeypatch.setattr(
        RetrievalService, "_get_query_embedding_model", lambda _self: QueryModel(),
    )
    monkeypatch.setattr(
        jobs_api, "RetrievalClient", lambda **_kwargs: RetrievalClient(
            base_url="http://testserver", transport=httpx.ASGITransport(app=app),
        ),
    )
    with TestClient(app) as client:
        detail = client.get(f"/api/jobs/{identity}")
        assert detail.status_code == 200, detail.text
        assert detail.json()["id"] == str(identity)
        assert detail.json()["description"] == "Build Python platforms"
        assert detail.json()["original_job_url"] == original_url
        for mode in ["lexical", "semantic", "hybrid"]:
            payload = {
                "scope": {"layers": [{
                    "client_id": "settled-job", "text_expression": "Python",
                    "structured_filters": {"source_site": source_site},
                }]},
                "retrieval_mode": mode, "page": 1, "page_size": 20,
                "include_facets": False,
            }
            search = client.post("/api/jobs/search", json=payload)
            assert search.status_code == 200, search.text
            assert search.json()["total"] == 1
            assert search.json()["jobs"][0]["id"] == str(identity)
            assert search.json()["jobs"][0]["job_id"] == f"{source_site}-lifecycle"
            assert search.json()["jobs"][0]["description"] == "Build Python platforms"
            assert search.json()["jobs"][0]["company_name"] == "Collected Lifecycle Company"
            exported = client.post("/api/jobs/search/export", json=payload)
            assert exported.status_code == 200, exported.text
            rows = list(csv.DictReader(StringIO(exported.text)))
            assert len(rows) == 1
            assert rows[0]["job_id"] == f"{source_site}-lifecycle"
            assert rows[0]["description_text"] == "Build Python platforms"
            assert rows[0]["original_job_url"] == original_url
    assert _complete_table_snapshot(database) == before, "Public reads must leave every table unchanged"
