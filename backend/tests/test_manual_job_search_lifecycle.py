from __future__ import annotations

import csv
import asyncio
from concurrent.futures import ThreadPoolExecutor
from threading import Event
import time
from io import StringIO
import os
from uuid import UUID, uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

from app.api import jobs as jobs_api
from app.database import Base, get_db
from app.job_intelligence.source_attributes import EMPLOYMENT_TYPE_SEEDS
from app.models import Job
from app.models.source_job_attributes import EmploymentType
from app.models.event_outbox import EventOutbox
from app.models.job_embedding import JobEmbedding
from app.repositories.job_embedding_repository import JobEmbeddingRepository
from app.services.embedding_document_builder import EmbeddingDocumentBuilder
from app.services.manual_job_intake import ManualJobIntake
from app.schemas.job import ManualJobCreateSchema
from app.search.embedding_contract import EMBEDDING_DIMENSIONS
from app.models.manual_job import ManualJobEvidence
from app.services.related_jobs_service import RelatedJobsService
from app.messaging.outbox_publisher import OutboxPublisher
from app.messaging.redis_stream_bus import RedisStreamBus
from app.messaging.topics import (
    STREAM_JOB_LIFECYCLE,
    STREAM_JOB_INTELLIGENCE_PROJECTIONS,
    STREAM_JOB_EMBEDDING,
)
from app.services.retrieval_service import RetrievalService
from app.schemas.job_search import JobSearchRequestSchema
from app.workers.run_embedding_worker import EmbeddingWorkerService


from e2e.manual_job_test_support import PrefixedRedis


class _EmbeddingModel:
    def encode(self, text, *, normalize_embeddings):
        return ([0.0, 1.0] if "Kubernetes" in text else [1.0, 0.0]) + [0.0] * (
            EMBEDDING_DIMENSIONS - 2
        )


@pytest.fixture()
def stream_bus():
    redis_url = os.getenv("MANUAL_JOB_TEST_REDIS_URL")
    if not redis_url:
        pytest.skip("MANUAL_JOB_TEST_REDIS_URL is not configured")
    import redis

    connection = redis.Redis.from_url(redis_url, decode_responses=True)
    prefix = f"manual-lifecycle-test:{uuid4()}:"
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
                )
            )
        )
        connection.close()


@pytest.fixture()
def database():
    database_url = os.getenv("JOB_INTELLIGENCE_TEST_DATABASE_URL")
    if not database_url:
        pytest.skip("JOB_INTELLIGENCE_TEST_DATABASE_URL is not configured")
    if not (make_url(database_url).database or "").endswith("_test"):
        pytest.fail("Manual Job lifecycle tests require a dedicated *_test database")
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


@pytest.fixture()
def client(database):
    app = FastAPI()
    app.include_router(jobs_api.router, prefix="/api")

    def session():
        with database() as db:
            yield db

    app.dependency_overrides[get_db] = session
    with TestClient(app) as http:
        yield http


def _command(**changes):
    return {
        "company": {"mode": "new", "name": "Manual Lifecycle Company"},
        "title": "Manual Platform Engineer",
        "description": "Build reliable Python platforms",
        "employment_type_codes": ["full_time"],
        **changes,
    }


def _create(client, command=None):
    response = client.post(
        "/api/jobs/manual",
        json=command or _command(),
        headers={"Idempotency-Key": "manual-create"},
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_manual_create_detail_and_edit_never_invent_an_original_source_url(client):
    created = _create(client)
    assert created["original_job_url"] is None
    assert client.get(f"/api/jobs/{created['id']}").json()["original_job_url"] is None
    updated = client.patch(
        f"/api/jobs/manual/{created['id']}",
        json=_command(
            company={"mode": "existing", "company_id": created["company_id"]}
        ),
        headers={"Idempotency-Key": "manual-update"},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["original_job_url"] is None


def test_manual_entry_can_be_filtered_counted_and_exported(client, database):
    created = _create(client)
    with database() as db:
        db.add(
            Job(
                job_id="collected-control",
                source_site="jobsdb",
                source_job_id="collected-control",
                title="Collected Control",
                description="Python platforms",
                company_id=UUID(created["company_id"]),
            )
        )
        db.commit()
    request = {
        "scope": {
            "layers": [
                {
                    "client_id": "manual-origin",
                    "structured_filters": {"source_site": "manual"},
                }
            ]
        }
    }
    search = client.post("/api/jobs/search", json=request)
    assert search.status_code == 200, search.text
    assert [job["id"] for job in search.json()["jobs"]] == [created["id"]]
    assert search.json()["layer_summaries"][0]["label"] == "Source: Manual Entry"
    sources = client.post("/api/jobs/search/facets", json=request).json()["sources"]
    assert next(option for option in sources if option["id"] == "manual")["count"] == 1
    assert (
        next(option for option in sources if option["id"] == "manual")["label"]
        == "Manual Entry"
    )
    legacy = client.get("/api/jobs/search", params={"source_site": "manual"})
    assert legacy.status_code == 200, legacy.text
    assert [job["id"] for job in legacy.json()["jobs"]] == [created["id"]]
    exported = client.post("/api/jobs/search/export", json=request)
    assert exported.status_code == 200, exported.text
    rows = list(csv.DictReader(StringIO(exported.content.decode("utf-8-sig"))))
    assert len(rows) == 1
    assert rows[0]["job_id"] == created["job_id"]
    assert rows[0]["original_job_url"] == ""


@pytest.mark.parametrize(
    ("source", "identity", "expected"),
    [
        ("jobsdb", "123", "https://hk.jobsdb.com/job/123"),
        ("ctgoodjobs", "ctgoodjobs:123", "https://jobs.ctgoodjobs.hk/job/123"),
        ("offertoday", "offertoday:123", "https://www.offertoday.com/hk/job/123"),
        ("manual", "manual:123", None),
    ],
)
def test_original_job_url_contract_is_shared_by_model_and_export(
    source, identity, expected
):
    job = Job(source_site=source, job_id=identity)
    assert job.original_job_url == expected
    assert jobs_api._build_original_job_url(job) == (expected or "")


def test_manual_description_edits_atomically_invalidate_vectors_and_queue_rebuilds(
    client, database
):
    created = _create(client)
    identity = UUID(created["id"])
    with database() as db:
        events = db.query(EventOutbox).all()
        assert [event.event_type for event in events] == ["job.manual_created"]
        assert events[0].aggregate_id == created["id"]
        document = EmbeddingDocumentBuilder().build_for_job(db.get(Job, identity))
        JobEmbeddingRepository().upsert_embedding(
            db,
            job_id=identity,
            document_text=document.document_text,
            document_hash=document.document_hash,
            embedding_dimensions=EMBEDDING_DIMENSIONS,
            embedding=[1.0] + [0.0] * (EMBEDDING_DIMENSIONS - 1),
        )
    assert _create(client)["id"] == created["id"]
    command = _command(
        company={"mode": "existing", "company_id": created["company_id"]},
        description="Operate Kubernetes clusters",
    )
    headers = {"Idempotency-Key": "edit-description"}
    assert (
        client.patch(
            f"/api/jobs/manual/{identity}", json=command, headers=headers
        ).status_code
        == 200
    )
    assert (
        client.patch(
            f"/api/jobs/manual/{identity}", json=command, headers=headers
        ).status_code
        == 200
    )
    with database() as db:
        assert db.get(JobEmbedding, identity) is None
        assert [
            row.event_type for row in db.query(EventOutbox).order_by(EventOutbox.id)
        ] == [
            "job.manual_created",
            "job.manual_updated",
        ]
    # Editing display metadata leaves the Description-only projection unchanged.
    assert (
        client.patch(
            f"/api/jobs/manual/{identity}",
            json={**command, "title": "Updated Title"},
            headers={"Idempotency-Key": "edit-title"},
        ).status_code
        == 200
    )
    with database() as db:
        assert db.query(EventOutbox).count() == 2


def test_projection_invalidation_and_event_roll_back_with_the_manual_edit(
    client, database
):
    created = _create(client)
    identity = UUID(created["id"])
    with database() as db:
        document = EmbeddingDocumentBuilder().build_for_job(db.get(Job, identity))
        JobEmbeddingRepository().upsert_embedding(
            db,
            job_id=identity,
            document_text=document.document_text,
            document_hash=document.document_hash,
            embedding_dimensions=EMBEDDING_DIMENSIONS,
            embedding=[1.0] + [0.0] * (EMBEDDING_DIMENSIONS - 1),
        )
        command = ManualJobCreateSchema.model_validate(
            _command(
                company={"mode": "existing", "company_id": created["company_id"]},
                description="Uncommitted replacement",
            )
        )
        ManualJobIntake(db).update(identity, command, idempotency_key="rollback-edit")
        db.rollback()
        assert db.get(Job, identity).description == "Build reliable Python platforms"
        assert (
            db.get(JobEmbedding, identity).document_text
            == "Build reliable Python platforms"
        )
        assert db.query(EventOutbox).count() == 1


def test_related_jobs_require_the_current_manual_evidence(client, database):
    created = _create(client)
    identity = UUID(created["id"])
    with database() as db:
        target = Job(
            job_id="related-target",
            source_site="jobsdb",
            source_job_id="related-target",
            title="Related Platform Job",
            company_id=UUID(created["company_id"]),
        )
        db.add(target)
        db.flush()
        evidence = db.get(ManualJobEvidence, identity)
        service = RelatedJobsService(db)
        service.replace_snapshot(
            source_job_id=identity,
            source_evidence_hash=evidence.evidence_hash,
            model_provenance={},
            selections=[
                {"job_id": str(target.id), "reason": "Similar platform work."},
            ],
        )
        db.commit()
        assert service.recommend_for_job(identity)["result_source"] == "ai_ranked"
    command = _command(
        company={"mode": "existing", "company_id": created["company_id"]}
    )
    # A new mutation receipt for identical facts must preserve the current snapshot.
    assert (
        client.patch(
            f"/api/jobs/manual/{identity}",
            json=command,
            headers={"Idempotency-Key": "same-evidence"},
        ).status_code
        == 200
    )
    with database() as db:
        assert (
            RelatedJobsService(db).recommend_for_job(identity)["result_source"]
            == "ai_ranked"
        )
    assert (
        client.patch(
            f"/api/jobs/manual/{identity}",
            json={**command, "title": "Different Role"},
            headers={"Idempotency-Key": "new-evidence"},
        ).status_code
        == 200
    )
    with database() as db:
        assert RelatedJobsService(db).recommend_for_job(identity) == {
            "result_source": "similarity",
            "recommendations": [],
        }


def test_manual_intake_outbox_worker_and_ranked_search_flow(
    client, database, stream_bus
):
    created = _create(client)
    identity = UUID(created["id"])
    model = _EmbeddingModel()
    publisher = OutboxPublisher(stream_bus=stream_bus)
    worker = EmbeddingWorkerService(
        bus=stream_bus,
        outbox_publisher=publisher,
        session_factory=database,
        embedding_model=model,
    )

    def publish_and_index():
        with database() as db:
            assert publisher.publish_pending_batch(db).failed_count == 0
        assert asyncio.run(worker.run_once()) >= 1

    def assert_ranked_results(expected):
        with database() as db:
            for mode in ("semantic", "hybrid"):
                request = JobSearchRequestSchema.model_validate(
                    {
                        "retrieval_mode": mode,
                        "scope": {
                            "layers": [
                                {
                                    "client_id": "manual-search",
                                    "text_expression": "Kubernetes",
                                    "structured_filters": {"source_site": "manual"},
                                }
                            ]
                        },
                    }
                )
                response = RetrievalService(db, query_embedding_model=model).search(
                    request
                )
                assert [job.id for job in response.jobs] == expected

    publish_and_index()
    with database() as db:
        vector = db.get(JobEmbedding, identity)
        assert vector.document_text == "Build reliable Python platforms"
        assert db.get(Job, identity).ai_enriched_at is None
        first_updated_at = vector.updated_at
        # Redis redelivery is harmless even with the exact original event ID.
        assert publisher.publish_row(
            db, row=db.query(EventOutbox).order_by(EventOutbox.id).first()
        )
    assert asyncio.run(worker.run_once()) == 1
    with database() as db:
        assert db.get(JobEmbedding, identity).updated_at == first_updated_at
    assert_ranked_results([identity])
    command = _command(
        company={"mode": "existing", "company_id": created["company_id"]},
        description="Operate Kubernetes clusters",
    )
    assert (
        client.patch(
            f"/api/jobs/manual/{identity}",
            json=command,
            headers={"Idempotency-Key": "worker-edit"},
        ).status_code
        == 200
    )
    assert_ranked_results([])
    publish_and_index()
    with database() as db:
        assert (
            db.get(JobEmbedding, identity).document_text
            == "Operate Kubernetes clusters"
        )
    assert_ranked_results([identity])
    # A pending non-empty update must read the latest blank description.
    assert (
        client.patch(
            f"/api/jobs/manual/{identity}",
            json={**command, "description": "Pending replacement"},
            headers={"Idempotency-Key": "worker-pending"},
        ).status_code
        == 200
    )
    assert (
        client.patch(
            f"/api/jobs/manual/{identity}",
            json={**command, "description": None},
            headers={"Idempotency-Key": "worker-clear"},
        ).status_code
        == 200
    )
    publish_and_index()
    with database() as db:
        assert db.get(JobEmbedding, identity) is None
    assert_ranked_results([])


def test_worker_reclaims_failed_manual_embedding_events(client, database, stream_bus):
    created = _create(client)
    identity = UUID(created["id"])

    class FailingOnceModel(_EmbeddingModel):
        failed = False

        def encode(self, text, *, normalize_embeddings):
            if not self.failed:
                self.failed = True
                raise RuntimeError("Transient embedding failure")
            return super().encode(text, normalize_embeddings=normalize_embeddings)

    publisher = OutboxPublisher(stream_bus=stream_bus)
    worker = EmbeddingWorkerService(
        bus=stream_bus,
        outbox_publisher=publisher,
        session_factory=database,
        embedding_model=FailingOnceModel(),
    )
    with database() as db:
        assert publisher.publish_pending_batch(db).published_count == 1
    with pytest.raises(RuntimeError, match="Transient embedding failure"):
        asyncio.run(worker.run_once())
    owned = stream_bus.redis
    key = owned.prefix + STREAM_JOB_LIFECYCLE
    pending = owned.client.xpending_range(key, worker.group_name, "-", "+", 10)
    assert len(pending) == 1
    with database() as db:
        assert db.get(JobEmbedding, identity) is None
    # Age only the test-owned message instead of waiting a minute.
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
        assert (
            db.get(JobEmbedding, identity).document_text
            == "Build reliable Python platforms"
        )
    assert owned.client.xpending(key, worker.group_name)["pending"] == 0


def test_in_flight_embedding_cannot_overwrite_a_later_manual_edit(
    client, database, stream_bus
):
    created = _create(client)
    identity = UUID(created["id"])
    encoding = Event()
    release = Event()

    class BlockingModel(_EmbeddingModel):
        def encode(self, text, *, normalize_embeddings):
            encoding.set()
            if not release.wait(10):
                raise RuntimeError("Test did not release embedding model")
            return super().encode(text, normalize_embeddings=normalize_embeddings)

    publisher = OutboxPublisher(stream_bus=stream_bus)
    worker = EmbeddingWorkerService(
        bus=stream_bus,
        outbox_publisher=publisher,
        session_factory=database,
        embedding_model=BlockingModel(),
    )
    with database() as db:
        publisher.publish_pending_batch(db)
    with ThreadPoolExecutor(max_workers=2) as executor:
        embedding = executor.submit(lambda: asyncio.run(worker.run_once()))
        try:
            assert encoding.wait(5)
            edit = executor.submit(
                lambda: client.patch(
                    f"/api/jobs/manual/{identity}",
                    json=_command(
                        company={
                            "mode": "existing",
                            "company_id": created["company_id"],
                        },
                        description="Operate Kubernetes clusters",
                    ),
                    headers={"Idempotency-Key": "concurrent-edit"},
                )
            )
            # Observe the actual database lock, not just a scheduling delay.
            deadline = time.monotonic() + 3
            blocked = False
            while time.monotonic() < deadline:
                with database() as db:
                    blocked = bool(
                        db.execute(
                            text(
                                "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() "
                                "AND wait_event_type = 'Lock' AND cardinality(pg_blocking_pids(pid)) > 0"
                            )
                        ).first()
                    )
                if blocked:
                    break
                time.sleep(0.02)
            assert blocked, "Manual edit did not wait for the in-flight Job projection"
        finally:
            release.set()
        assert embedding.result(timeout=5) == 1
        assert edit.result(timeout=5).status_code == 200
    with database() as db:
        assert db.get(Job, identity).description == "Operate Kubernetes clusters"
        assert db.get(JobEmbedding, identity) is None
        publisher.publish_pending_batch(db)
    assert asyncio.run(worker.run_once()) >= 1
    with database() as db:
        assert (
            db.get(JobEmbedding, identity).document_text
            == "Operate Kubernetes clusters"
        )
