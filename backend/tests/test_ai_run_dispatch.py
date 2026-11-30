"""Real PostgreSQL run phase dispatch, serialized Session and sibling drainage."""

import asyncio
import os
from threading import Event, Lock, get_ident
from types import SimpleNamespace

from fastapi import FastAPI
import httpx
import pytest
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

from app.database import Base
from app.models import Company, Job
from app.models.app_runtime_settings import AppRuntimeSettings
from app.models.enrichment_run import EnrichmentRun, EnrichmentRunItem
from app.models.event_outbox import EventOutbox
from app.models.manual_job import ManualJobEvidence
from app.services.enrichment_run_service import EnrichmentRunService
from app.services.startup_recovery_service import StartupRecoveryService
from app.utils.async_work import run_sync_step
from app.workers.run_enrichment_worker import EnrichmentWorkerService


PHASES = ["claim", "preflight", "start", "finish", "final"]


@pytest.fixture
def database():
    database_url = os.getenv("JOB_INTELLIGENCE_TEST_DATABASE_URL")
    if not database_url:
        pytest.skip("JOB_INTELLIGENCE_TEST_DATABASE_URL is not configured")
    if not (make_url(database_url).database or "").endswith("_test"):
        pytest.fail("AI run dispatch requires a dedicated *_test database")
    engine = create_engine(database_url)
    assert not inspect(engine).get_table_names(), "Requires empty owned schema"
    with engine.begin() as db:
        db.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        db.execute(text("CREATE EXTENSION IF NOT EXISTS pg_trgm"))
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine)
    identities = []
    with factory() as db:
        company = Company(company_id="run-owner", source_site="manual", source_company_id="run-owner", name="Run Owner")
        db.add_all([company, AppRuntimeSettings(ai_enrichment_run_concurrency=2)])
        db.flush()
        for index in range(3):
            job = Job(job_id=f"run-owner-{index}", source_site="manual", source_job_id=f"run-owner-{index}",
                      title=f"Run Role {index}", description="Python platform", company_id=company.id)
            db.add(job)
            db.flush()
            identities.append(job.id)
            db.add(ManualJobEvidence(job_id=job.id, evidence_hash=str(index + 1) * 64,
                                    operator_authored_fields=["title", "description"]))
        run = EnrichmentRunService(db)._create_run("manual_filtered", [str(identity) for identity in identities])
        run_id = run.id
        db.commit()
    try:
        yield engine, factory, identities, run_id
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


class Successful:
    def __init__(self):
        self.calls = []

    async def enrich_job_id(self, identity):
        self.calls.append((identity, get_ident()))
        await asyncio.sleep(0)
        return {"status": "success", "job_id": str(identity)}


def matches(phase, statement, parameters):
    sql = statement.lower().lstrip()
    if phase == "claim":
        return sql.startswith("select") and "from enrichment_runs" in sql and "for update" in sql
    if phase == "preflight":
        return sql.startswith("select") and "from manual_job_evidence" in sql
    if phase in {"start", "finish"}:
        return sql.startswith("update enrichment_run_items ") and parameters.get("status") == ("running" if phase == "start" else "completed")
    return sql.startswith("update enrichment_runs ") and parameters.get("status") == "completed"


@pytest.mark.asyncio
@pytest.mark.parametrize("phase", PHASES)
async def test_actual_run_sql_leaves_loop_available(database, phase):
    engine, factory, identities, run_id = database
    entered, release, expired = Event(), Event(), Event()
    threads = []
    loop_thread = get_ident()
    provider = Successful()

    def hold(_connection, _cursor, statement, parameters, _context, _many):
        if not entered.is_set() and matches(phase, statement, parameters):
            threads.append(get_ident())
            entered.set()
            if not release.wait(0.8):
                expired.set()

    app = FastAPI()

    @app.get("/ping")
    async def ping():
        return {"thread": get_ident()}

    event.listen(engine, "before_cursor_execute", hold)
    with factory() as db:
        pending = asyncio.create_task(EnrichmentRunService(db).execute_run(run_id, provider))
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://owned") as client:
            try:
                assert await asyncio.to_thread(entered.wait, 2)
                assert (await client.get("/ping")).json() == {"thread": loop_thread}
                assert not expired.is_set(), "Run SQL blocked async loop until hold expiry"
                assert threads[0] != loop_thread and not pending.done()
            finally:
                release.set()
                await pending
                event.remove(engine, "before_cursor_execute", hold)
    assert {identity for identity, _thread in provider.calls} == set(identities)
    assert {thread for _identity, thread in provider.calls} == {loop_thread}
    with factory() as db:
        run = db.get(EnrichmentRun, run_id)
        assert (run.status, run.completed_items, run.pending_items, run.failed_items) == ("completed", 3, 0, 0)
        assert db.query(EventOutbox).filter_by(event_type="job.enriched").count() == 3


@pytest.mark.asyncio
@pytest.mark.parametrize("phase", PHASES)
async def test_cancelled_run_sql_drains_before_owner_close(database, phase):
    engine, factory, _identities, run_id = database
    entered, release, expired = Event(), Event(), Event()
    threads, order = [], []
    loop_thread = get_ident()
    provider = Successful()

    def hold(_connection, _cursor, statement, parameters, _context, _many):
        if not entered.is_set() and matches(phase, statement, parameters):
            threads.append(get_ident())
            entered.set()
            if not release.wait(2):
                expired.set()
            order.append("sql-released")

    db = factory()

    async def owned():
        try:
            await EnrichmentRunService(db).execute_run(run_id, provider)
        finally:
            order.append("owner-close")
            await run_sync_step(db.close)

    event.listen(engine, "before_cursor_execute", hold)
    pending = asyncio.create_task(owned())
    try:
        assert await asyncio.to_thread(entered.wait, 2)
        assert not expired.is_set() and threads[0] != loop_thread
        pending.cancel()
        await asyncio.sleep(0.02)
        pending.cancel()
        await asyncio.sleep(0.02)
        assert not pending.done() and "owner-close" not in order
    finally:
        release.set()
        try:
            await pending
        except asyncio.CancelledError:
            pass
        event.remove(engine, "before_cursor_execute", hold)
    assert pending.cancelled() and order.index("sql-released") < order.index("owner-close")
    with factory() as persisted:
        run = persisted.get(EnrichmentRun, run_id)
        if phase in {"claim", "preflight", "start"}:
            assert run.completed_items == 0
            assert persisted.query(EventOutbox).filter_by(event_type="job.enriched").count() == 0


@pytest.mark.asyncio
@pytest.mark.parametrize("failure", ["fatal", "cancel"])
async def test_all_siblings_finish_before_failure_or_owner_close(database, monkeypatch, failure):
    _engine, factory, _identities, run_id = database
    both, cleanup_release = asyncio.Event(), asyncio.Event()
    cleanup_entered = asyncio.Event()
    order, calls, tasks = [], [], []

    class Fatal(RuntimeError):
        abort_run = True

    class Provider:
        async def enrich_job_id(self, identity):
            calls.append(identity)
            tasks.append(asyncio.current_task())
            index = len(calls)
            if index == 2:
                both.set()
            try:
                await both.wait()
                if failure == "fatal" and index == 1:
                    raise Fatal("Owned fatal provider failure")
                await asyncio.Event().wait()
            finally:
                if index == 2:
                    cleanup_entered.set()
                    await cleanup_release.wait()
                    order.append("sibling-cleaned")

    db = factory()
    service = EnrichmentRunService(db)
    original = service.mark_run_failed

    def failed(*args, **kwargs):
        order.append("mark-failed")
        return original(*args, **kwargs)

    monkeypatch.setattr(service, "mark_run_failed", failed)

    async def owner():
        try:
            await service.execute_run(run_id, Provider())
        finally:
            order.append("owner-close")
            await run_sync_step(db.close)

    pending = asyncio.create_task(owner())
    try:
        await asyncio.wait_for(both.wait(), 2)
        if failure == "cancel":
            pending.cancel()
        await asyncio.wait_for(cleanup_entered.wait(), 1)
        await asyncio.sleep(0.02)
        if failure == "cancel":
            pending.cancel()
            await asyncio.sleep(0.02)
        assert not pending.done() and "mark-failed" not in order and "owner-close" not in order
    finally:
        cleanup_release.set()
        try:
            await pending
        except (Fatal, asyncio.CancelledError):
            pass
        # Old gather behavior leaves a sibling running; test cleanup owns it too.
        for task in tasks:
            if not task.done():
                task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
    assert order.index("sibling-cleaned") < order.index("owner-close")
    if failure == "fatal":
        assert order.index("sibling-cleaned") < order.index("mark-failed")
    else:
        assert pending.cancelled() and "mark-failed" not in order
        with factory() as db:
            assert StartupRecoveryService(db).recover_ai_runs_only() == 1
            assert db.get(EnrichmentRun, run_id).status == "failed"
            assert db.query(EventOutbox).filter_by(event_type="job.enriched").count() == 0


@pytest.mark.asyncio
async def test_parallel_providers_and_serial_run_sql(database):
    engine, factory, identities, run_id = database
    both, release = asyncio.Event(), asyncio.Event()
    calls, active, overlapped, sql_threads = [], [0], [], []
    lock = Lock()
    loop_thread = get_ident()

    class Provider:
        async def enrich_job_id(self, identity):
            calls.append(identity)
            if len(calls) == 2:
                both.set()
            await release.wait()
            return {"status": "success"}

    def before(_connection, _cursor, _statement, _parameters, _context, _many):
        with lock:
            active[0] += 1
            overlapped.append(active[0])
            sql_threads.append(get_ident())

    def after(*_args):
        with lock:
            active[0] -= 1

    with factory() as db:
        event.listen(engine, "before_cursor_execute", before)
        event.listen(engine, "after_cursor_execute", after)
        pending = asyncio.create_task(EnrichmentRunService(db).execute_run(run_id, Provider()))
        try:
            await asyncio.wait_for(both.wait(), 2)
            assert len(calls) == 2 and not pending.done()
        finally:
            release.set()
            await pending
            event.remove(engine, "before_cursor_execute", before)
            event.remove(engine, "after_cursor_execute", after)
    assert set(calls) == set(identities) and max(overlapped) == 1
    assert sql_threads and loop_thread not in sql_threads


@pytest.mark.asyncio
async def test_production_worker_cancel_drains_close_and_does_not_ack(database):
    _engine, factory, _identities, run_id = database
    entered, released, cleanup_started = asyncio.Event(), asyncio.Event(), asyncio.Event()
    order = []

    class Bus:
        def ensure_group(self, *_args):
            pass

        def ack(self, *_args):
            order.append("ack")

    class Publisher:
        def publish_pending_batch(self, *_args, **_kwargs):
            order.append("publish")

    class Provider:
        async def enrich_job_id(self, _identity):
            entered.set()
            try:
                await asyncio.Event().wait()
            finally:
                cleanup_started.set()
                await released.wait()
                order.append("provider-cleaned")

    class OwnedSession(factory.class_):
        def close(self):
            order.append("close")
            return super().close()

    worker = EnrichmentWorkerService(bus=Bus(), outbox_publisher=Publisher(),
                                    session_factory=sessionmaker(bind=factory.kw["bind"], class_=OwnedSession),
                                    enrichment_service=Provider())
    message = SimpleNamespace(event=SimpleNamespace(event_type="enrichment.run.requested", payload={"run_id": run_id}, aggregate_id=run_id), message_id="owned")
    pending = asyncio.create_task(worker._handle_lifecycle_message(message))
    try:
        await asyncio.wait_for(entered.wait(), 2)
        pending.cancel()
        await asyncio.wait_for(cleanup_started.wait(), 2)
        pending.cancel()
        await asyncio.sleep(0.02)
        assert not pending.done() and "close" not in order
    finally:
        released.set()
        try:
            await pending
        except asyncio.CancelledError:
            pass
    assert pending.cancelled() and order[-1] == "close"
    assert "publish" not in order and "ack" not in order
    assert order.index("provider-cleaned") < order.index("close")


@pytest.mark.asyncio
async def test_cooperative_stop_finishes_inflight_and_cancels_pending(database):
    _engine, factory, _identities, run_id = database
    both, release = asyncio.Event(), asyncio.Event()
    calls = []

    class Provider:
        async def enrich_job_id(self, identity):
            calls.append(identity)
            if len(calls) == 2:
                both.set()
            await release.wait()
            return {"status": "success"}

    def stop():
        with factory() as db:
            EnrichmentRunService(db).request_stop(run_id)
            db.commit()

    with factory() as db:
        pending = asyncio.create_task(EnrichmentRunService(db).execute_run(run_id, Provider()))
        try:
            await asyncio.wait_for(both.wait(), 2)
            await asyncio.to_thread(stop)
        finally:
            release.set()
            await pending
    with factory() as db:
        run = db.get(EnrichmentRun, run_id)
        assert (run.status, run.completed_items, run.cancelled_items, run.pending_items) == ("cancelled", 2, 1, 0)
        assert len(calls) == 2
        assert db.query(EventOutbox).filter_by(event_type="job.enriched").count() == 2


@pytest.mark.asyncio
async def test_failure_exclusion_and_failed_only_retry_keep_counts(database):
    _engine, factory, identities, run_id = database
    with factory() as db:
        db.delete(db.get(ManualJobEvidence, identities[2]))
        db.commit()

    class Provider:
        async def enrich_job_id(self, identity):
            return {"status": "error", "error": "Owned item failure", "error_code": "owned_failure"} if identity == identities[1] else {"status": "success"}

    with factory() as db:
        await EnrichmentRunService(db).execute_run(run_id, Provider())
    with factory() as db:
        run = db.get(EnrichmentRun, run_id)
        assert (run.status, run.completed_items, run.failed_items, run.excluded_items) == ("completed_with_failures", 1, 1, 1)
        retry = EnrichmentRunService(db).create_retry_run_from_failed_items(run_id)
        retry_id = retry.id
        assert retry.job_ids == [str(identities[1])]
        db.commit()
    with factory() as db:
        await EnrichmentRunService(db).execute_run(retry_id, Successful())
    with factory() as db:
        assert db.get(EnrichmentRun, retry_id).status == "completed"
        assert db.query(EventOutbox).filter_by(event_type="job.enriched").count() == 2
        assert db.query(EnrichmentRunItem).filter_by(run_id=run_id, status="failed").one().error_code == "owned_failure"
